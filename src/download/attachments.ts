import { stdout, env } from 'node:process'
import { mkdirSync } from 'node:fs'
import path from 'node:path'
import ora from 'ora'
import axios from 'axios'

import { genCommonOptions } from '../api'
import { downloadFile } from './common'
import { recordLargeAttachment, formatFileSize, isLargeAttachment } from '../utils/largeAttachment'
import type { Attachments } from '../types/Attachments'

const mdUrlReg = /\[(.*?)\]\((.*?)\)/g
const AttachmentsReg = /\[(.*?)\]\((.*?\.yuque\.com\/attachments.*?)\)/

/** 从文档原始 HTML 的 file 卡片中解析附件 URL -> 字节大小 */
export function parseHtmlAttachmentSizes(htmlData?: string): Map<string, number> {
  const sizeMap = new Map<string, number>()
  if (!htmlData) return sizeMap
  const cardReg = /<card\b[^>]*>/g
  let match: RegExpExecArray | null
  while ((match = cardReg.exec(htmlData)) !== null) {
    const tag = match[0]
    if (!/name="file"/.test(tag)) continue
    const valMatch = /value="data:([^"]+)"/.exec(tag)
    if (!valMatch) continue
    try {
      const raw = valMatch[1].replace(/&amp;/g, '&')
      const data = JSON.parse(decodeURIComponent(raw))
      if (data?.src && typeof data.size === 'number') {
        sizeMap.set(String(data.src), data.size)
      }
    } catch {
      // ignore malformed card
    }
  }
  return sizeMap
}

/** 没有卡片元数据时，用 Range: bytes=0-0 探测远端文件大小（不下载正文） */
async function probeRemoteFileSize(url: string, token?: string, key?: string): Promise<number | undefined> {
  try {
    const config: any = genCommonOptions({ token, key })
    config.headers = { ...(config.headers || {}), Range: 'bytes=0-0' }
    config.responseType = 'stream'
    config.timeout = 15000
    config.validateStatus = (status: number) => status >= 200 && status < 400
    const res: any = await axios.get(url, config)
    try {
      res.data?.destroy?.()
    } catch {
      // ignore
    }
    const contentRange = res.headers?.['content-range'] || res.headers?.['Content-Range']
    if (typeof contentRange === 'string') {
      const m = /\/(\d+)\s*$/.exec(contentRange)
      if (m) return Number(m[1])
    }
    const contentLength = res.headers?.['content-length']
    if (contentLength && Number(contentLength) > 1) return Number(contentLength)
  } catch {
    // ignore
  }
  return undefined
}

export async function downloadAttachments(params: Attachments.IDownloadAttachments) {
  const {
    mdData,
    htmlData,
    savePath,
    attachmentsDir,
    articleTitle,
    docPath,
    docUrl,
    token,
    key,
    ignoreAttachments
  } = params

  const attachmentsList = (mdData.match(mdUrlReg) || []).filter(item => AttachmentsReg.test(item))
  // 无附件
  if (attachmentsList.length === 0) {
    return {
      mdData
    }
  }

  const attachmentsDirPath = path.resolve(savePath, attachmentsDir)
  let attachmentsDataList = attachmentsList
    .map(item => parseAttachments(item, attachmentsDirPath))
    .filter(item => item !== false) as Attachments.IAttachmentsItem[]

  // 指定忽略附件后缀名
  if (typeof ignoreAttachments === 'string') {
    const ingoreExtList = ignoreAttachments.split(',')
    attachmentsDataList = attachmentsDataList.filter((item) => {
      const extIndex = item.url.lastIndexOf('.')
      if (extIndex === -1) return true
      const currentExt = item.url.slice(extIndex+1)
      return !ingoreExtList.find(ext => ext === currentExt)
    })
  }

  // 过滤掉忽略的附件后缀后 无附件
  if (attachmentsDataList.length === 0) {
    return {
      mdData
    }
  }

  const sizeMap = parseHtmlAttachmentSizes(htmlData)
  const skippedList: Attachments.IAttachmentsItem[] = []
  const downloadList: Attachments.IAttachmentsItem[] = []
  for (const item of attachmentsDataList) {
    let size = sizeMap.get(item.url)
    if (size === undefined) {
      size = await probeRemoteFileSize(item.url, token, key)
    }
    item.size = size
    if (isLargeAttachment(size)) {
      skippedList.push(item)
    } else {
      downloadList.push(item)
    }
  }

  let resMdData = mdData
  // 大附件只标记，不下载
  for (const item of skippedList) {
    const sizeText = formatFileSize(item.size as number)
    const replaceData = `[附件: ${item.fileName}（大文件 ${sizeText}，暂未下载）](${item.url})`
    resMdData = resMdData.replace(item.rawMd, replaceData)
    recordLargeAttachment({
      kind: 'attachment',
      docPath,
      docTitle: articleTitle,
      docUrl,
      fileName: item.fileName,
      size: item.size,
      sizeText,
      url: item.url
    })
  }

  if (downloadList.length === 0) {
    return {
      mdData: resMdData
    }
  }

  const spinner = ora({
    text: `下载 "${articleTitle}" 的附件中...`,
    stream: stdout
  })

  if (env.NODE_ENV !== 'test') {
    spinner.start()
  }

  // 创建文件夹
  mkdirSync(attachmentsDirPath, { recursive: true })
  const promiseList = downloadList.map((item) => {
    return downloadFile({
      fileUrl: item.url,
      savePath: item.currentFilePath,
      token,
      key,
      fileName: item.fileName
    })
  })
  const downloadFileInfo = await Promise.all(promiseList).finally(spinnerStop)

  downloadFileInfo.forEach(info => {
    const replaceInfo = downloadList.find(item => item.url === info.fileUrl)
    if (replaceInfo) {
      const replaceData = `[附件: ${replaceInfo.fileName}](${attachmentsDir}/${replaceInfo.fileName})`
      resMdData = resMdData.replace(replaceInfo.rawMd, replaceData)
    }
  })

  function spinnerStop() {
    if (spinner) spinner.stop()
  }
  return {
    mdData: resMdData
  }
}

function parseAttachments(mdData: string, attachmentsDirPath: string): Attachments.IAttachmentsItem | false {
  const [, rawFileName, url] = AttachmentsReg.exec(mdData) || []
  if (!url) return false
  const rawName = rawFileName || url.split('/').at(-1) || ''
  const fileName = rawName.replace(/[\\/:*?"<>|]/g, '_')
  if (!fileName) return false
  const currentFilePath = path.join(attachmentsDirPath, fileName)
  return {
    fileName,
    url,
    rawMd: mdData,
    currentFilePath
  }
}
