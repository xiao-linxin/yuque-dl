import { appendFileSync, mkdirSync } from 'node:fs'
import path from 'node:path'

let manifestPath = ''
let limitBytes = 0

/** 初始化大附件追踪器（每个导出根目录会生成自己的 large-attachments.jsonl） */
export function initLargeAttachmentTracker(bookPath: string, maxAttachmentSizeMB?: number | string) {
  const mb = Number(maxAttachmentSizeMB)
  limitBytes = Number.isFinite(mb) && mb > 0 ? mb * 1024 * 1024 : 0
  manifestPath = path.join(bookPath, 'large-attachments.jsonl')
}

export function getLargeAttachmentLimitBytes() {
  return limitBytes
}

export function isLargeAttachment(sizeBytes?: number | null): boolean {
  return limitBytes > 0 && typeof sizeBytes === 'number' && Number.isFinite(sizeBytes) && sizeBytes > limitBytes
}

export function formatFileSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return '未知'
  if (bytes >= 1024 * 1024) return `${(bytes / 1024 / 1024).toFixed(2)} MB`
  if (bytes >= 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${bytes} B`
}

export interface ILargeAttachmentRecord {
  kind: 'attachment' | 'video' | 'audio'
  docPath?: string
  docTitle?: string
  docUrl?: string
  fileName: string
  size?: number
  sizeText?: string
  url: string
  limitMB?: number
}

export function recordLargeAttachment(record: ILargeAttachmentRecord) {
  if (!manifestPath) return
  try {
    mkdirSync(path.dirname(manifestPath), { recursive: true })
    const data = {
      time: new Date().toISOString(),
      limitMB: limitBytes > 0 ? Number((limitBytes / 1024 / 1024).toFixed(2)) : 0,
      ...record
    }
    appendFileSync(manifestPath, JSON.stringify(data) + '\n', 'utf8')
  } catch {
    // 忽略清单写入错误，避免影响导出主流程
  }
}
