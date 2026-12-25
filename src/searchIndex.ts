import { mkdir, readFile, readdir, rm, stat, writeFile } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import { basename, join, relative, resolve } from 'node:path'
import * as pagefind from 'pagefind'

import type { ISearchIndexCliOptions } from './types'

const IGNORED_DIRS = new Set([
  '.vitepress',
  '.git',
  'node_modules',
  'img',
  'attachments',
  'public',
])
const UUID_SUFFIX_RE = /_[A-Za-z0-9_-]{16}$/
const MAX_CONTENT_CHARS = 300000
const MAX_TEXT_STORE_CHARS = 50000
const SEARCH_DIR_NAME = '_search'
const CJK_CHAR_RE = /[\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff]/
const WORD_CHAR_RE = /[A-Za-z0-9_]/

interface IProgressMeta {
  title?: string
  updatedAt?: string
}

interface IBookNavItem {
  name: string
  title: string
  link: string
  docCount: number
  indexed: boolean
}

interface IRecentItem {
  title: string
  link: string
  book: string
  updated: string
}

interface IIndexStats {
  docCount: number
  skipped: number
  recent: Array<IRecentItem & { timestamp: number }>
  recentByBook: Map<string, Array<IRecentItem & { timestamp: number }>>
}

export async function runSearchIndex(rootArg: string, options: ISearchIndexCliOptions) {
  const root = resolve(rootArg)
  if (!existsSync(root)) {
    throw new Error(`search-index root not found: ${root}`)
  }
  const rootName = basename(root)
  const wantedBooks = parseBooksOption(options.books)
  const teamMode = await detectTeamMode(root, wantedBooks.length > 0)
  const allBooks = teamMode ? await listBookDirs(root) : []
  let indexedBooks: string[] = []
  if (teamMode) {
    indexedBooks = wantedBooks.length > 0 ? wantedBooks : allBooks
    for (const book of indexedBooks) {
      if (!allBooks.includes(book)) {
        throw new Error(`未找到知识库目录: ${book}`)
      }
    }
  }
  const outDir = options.outDir
    ? resolve(root, options.outDir)
    : join(root, 'public', SEARCH_DIR_NAME)
  const pagefindDir = join(outDir, 'pagefind')
  const textDir = join(outDir, 'text')

  console.log(`[search-index] root: ${root}`)
  console.log(`[search-index] mode: ${teamMode ? 'team' : 'single'}, books: ${teamMode ? indexedBooks.join(', ') : rootName}`)

  // 收集 progress.json 中的标题与更新时间等元数据
  const progressMeta = new Map<string, IProgressMeta>()
  const metaRoots = teamMode ? indexedBooks.map(book => join(root, book)) : [root]
  for (const metaRoot of metaRoots) {
    await collectProgressMeta(root, metaRoot, progressMeta)
  }
  console.log(`[search-index] progress metadata: ${progressMeta.size}`)

  // 清理旧索引并准备 Pagefind
  await rm(outDir, { recursive: true, force: true })
  await mkdir(pagefindDir, { recursive: true })
  await mkdir(textDir, { recursive: true })

  // 使用 en 分词器 + 自建中文 bigram 分词，避免浏览器 Intl.Segmenter 对领域词切分不一致
  const { index, errors } = await pagefind.createIndex({
    forceLanguage: 'en',
    verbose: false,
  })
  if (!index) {
    throw new Error(`无法创建 Pagefind 索引: ${JSON.stringify(errors || [])}`)
  }
  const stats: IIndexStats = { docCount: 0, skipped: 0, recent: [], recentByBook: new Map() }

  try {
    if (teamMode) {
      for (const book of indexedBooks) {
        const bookDir = join(root, book)
        const bookTitle = await readTitle(join(bookDir, 'index.md')) || stripUUID(book)
        await walkAndIndex(root, bookDir, [book], {
          index,
          teamMode,
          bookName: book,
          bookTitle,
          progressMeta,
          stats,
          textDir,
          onProgress: (count) => {
            if (count % 500 === 0) {
              console.log(`[search-index] ${book}: ${count} docs indexed...`)
            }
          },
        })
        console.log(`[search-index] ${book}: done (${stats.docCount} total)`)
      }
    } else {
      const bookTitle = await readTitle(join(root, 'index.md')) || rootName
      await walkAndIndex(root, root, [], {
        index,
        teamMode,
        bookName: rootName,
        bookTitle,
        progressMeta,
        stats,
        textDir,
        onProgress: (count) => {
          if (count % 500 === 0) {
            console.log(`[search-index] ${count} docs indexed...`)
          }
        },
      })
    }

    const writeResult = await index.writeFiles({ outputPath: pagefindDir })
    if (writeResult.errors && writeResult.errors.length) {
      console.error('[search-index] pagefind write errors:', writeResult.errors)
      throw new Error('Pagefind 写入索引失败')
    }
  } finally {
    await pagefind.close().catch(() => undefined)
  }

  const books = await buildBooksNav(root, rootName, teamMode, allBooks, indexedBooks)
  const recent = stats.recent
    .sort((a, b) => b.timestamp - a.timestamp)
    .slice(0, 8)
    .map(({ timestamp, ...rest }) => rest)
  const recentByBook: Record<string, IRecentItem[]> = {}
  for (const [bookName, list] of stats.recentByBook.entries()) {
    recentByBook[bookName] = list
      .sort((a, b) => b.timestamp - a.timestamp)
      .slice(0, 10)
      .map(({ timestamp, ...rest }) => rest)
  }
  const builtAt = new Date().toISOString()
  const quickNav = {
    version: 1,
    builtAt,
    mode: teamMode ? 'team' : 'single',
    rootName,
    docCount: stats.docCount,
    indexedBooks: teamMode ? indexedBooks : [rootName],
    books,
    recent,
    recentByBook,
  }
  const manifest = {
    version: 1,
    builtAt,
    mode: quickNav.mode,
    rootName,
    docCount: stats.docCount,
    skipped: stats.skipped,
    indexedBooks: quickNav.indexedBooks,
    pagefindPath: `/${SEARCH_DIR_NAME}/pagefind/`,
    quickNavPath: `/${SEARCH_DIR_NAME}/quick-nav.json`,
    textPath: `/${SEARCH_DIR_NAME}/text/`,
  }
  await writeFile(join(outDir, 'quick-nav.json'), JSON.stringify(quickNav, null, 2), 'utf8')
  await writeFile(join(outDir, 'manifest.json'), JSON.stringify(manifest, null, 2), 'utf8')
  console.log(`[search-index] done: ${stats.docCount} docs, ${stats.skipped} skipped, output: ${outDir}`)
}

function parseBooksOption(books?: string): string[] {
  if (!books) return []
  return books
    .split(',')
    .map(item => item.trim())
    .filter(Boolean)
}

async function detectTeamMode(root: string, forceTeam: boolean): Promise<boolean> {
  if (forceTeam) return true
  if (await exists(join(root, 'progress.json'))) return false
  const indexPath = join(root, 'index.md')
  if (!await exists(indexPath)) return false
  const content = await readFile(indexPath, 'utf8')
  const isTeamSummary = content.includes('语雀团队空间') || /^##\s+知识库\s*$/m.test(content)
  if (!isTeamSummary) return false
  const entries = await readdir(root, { withFileTypes: true })
  for (const entry of entries) {
    if (!entry.isDirectory() || isIgnoredDir(entry.name)) continue
    if (await exists(join(root, entry.name, 'index.md'))) return true
  }
  return false
}

async function listBookDirs(root: string): Promise<string[]> {
  const entries = await readdir(root, { withFileTypes: true })
  const dirs: string[] = []
  for (const entry of entries) {
    if (!entry.isDirectory() || isIgnoredDir(entry.name)) continue
    if (await exists(join(root, entry.name, 'index.md'))) {
      dirs.push(entry.name)
    }
  }
  return dirs
}

async function buildBooksNav(
  root: string,
  rootName: string,
  teamMode: boolean,
  allBooks: string[],
  indexedBooks: string[]
): Promise<IBookNavItem[]> {
  if (!teamMode) {
    const title = await readTitle(join(root, 'index.md')) || rootName
    const docCount = await countDocs(root)
    return [{
      name: rootName,
      title,
      link: '/',
      docCount,
      indexed: true,
    }]
  }
  const order: string[] = []
  const counts = new Map<string, number>()
  const titles = new Map<string, string>()
  const summaryPath = join(root, 'index.md')
  if (await exists(summaryPath)) {
    const summary = await readFile(summaryPath, 'utf8')
    for (const line of summary.split(/\r?\n/)) {
      const match = line.match(/^\s*-\s*\[([^\]]+)\]\(([^)]+)\/index\.md\)(?:\s*[—-]\s*(\d+)\s*篇文档)?/)
      if (!match) continue
      const title = match[1].trim()
      let dir = match[2].trim()
      try {
        dir = decodeURIComponent(dir)
      } catch {
        // ignore decode error
      }
      if (!allBooks.includes(dir)) continue
      order.push(dir)
      titles.set(dir, title)
      if (match[3]) counts.set(dir, Number(match[3]))
    }
  }
  const sortedBooks = [
    ...order,
    ...allBooks.filter(book => !order.includes(book)),
  ]
  const result: IBookNavItem[] = []
  for (const book of sortedBooks) {
    const title = titles.get(book) || await readTitle(join(root, book, 'index.md')) || stripUUID(book)
    let docCount = counts.get(book)
    if (docCount === undefined) {
      docCount = await countDocs(join(root, book))
    }
    result.push({
      name: book,
      title,
      link: `/${encodeURIComponent(book)}/`,
      docCount,
      indexed: indexedBooks.includes(book),
    })
  }
  return result
}

async function countDocs(dir: string): Promise<number> {
  let count = 0
  const entries = await readdir(dir, { withFileTypes: true })
  for (const entry of entries) {
    if (entry.isDirectory()) {
      if (isIgnoredDir(entry.name)) continue
      count += await countDocs(join(dir, entry.name))
    } else if (isIndexableDoc(entry.name)) {
      count++
    }
  }
  return count
}

async function collectProgressMeta(root: string, dir: string, meta: Map<string, IProgressMeta>) {
  const entries = await readdir(dir, { withFileTypes: true })
  for (const entry of entries) {
    const fullPath = join(dir, entry.name)
    if (entry.isDirectory()) {
      if (isIgnoredDir(entry.name)) continue
      await collectProgressMeta(root, fullPath, meta)
    } else if (entry.name === 'progress.json') {
      try {
        const raw = JSON.parse(await readFile(fullPath, 'utf8'))
        const records = Array.isArray(raw) ? raw : Object.values(raw || {})
        for (const record of records as any[]) {
          if (!record || typeof record.path !== 'string') continue
          const docPath = resolve(dir, record.path)
          const key = toPosix(relative(root, docPath))
          const title = record.toc?.title
            || record.rawPathTitleList?.at?.(-1)
            || record.pathTitleList?.at?.(-1)
          const updatedAt = record.contentUpdatedAt || record.publishedAt || record.createAt
          meta.set(key, {
            title: typeof title === 'string' ? title : undefined,
            updatedAt: typeof updatedAt === 'string' ? updatedAt : undefined,
          })
        }
      } catch (err) {
        console.warn(`[search-index] failed to parse progress.json: ${fullPath}`)
      }
    }
  }
}

interface IWalkOptions {
  index: any
  teamMode: boolean
  bookName: string
  bookTitle: string
  progressMeta: Map<string, IProgressMeta>
  stats: IIndexStats
  textDir: string
  onProgress: (count: number) => void
}
async function walkAndIndex(root: string, dir: string, segmentsFromRoot: string[], options: IWalkOptions) {
  const entries = await readdir(dir, { withFileTypes: true })
  for (const entry of entries) {
    if (entry.isDirectory()) {
      if (isIgnoredDir(entry.name)) continue
      await walkAndIndex(root, join(dir, entry.name), [...segmentsFromRoot, entry.name], options)
    } else if (isIndexableDoc(entry.name)) {
      await indexOneDoc(root, dir, entry.name, segmentsFromRoot, options)
    }
  }
}

async function indexOneDoc(
  root: string,
  dir: string,
  fileName: string,
  segmentsFromRoot: string[],
  options: IWalkOptions
) {
  const { index, teamMode, bookName, bookTitle, progressMeta, stats, textDir } = options
  const fullPath = join(dir, fileName)
  try {
    const raw = await readFile(fullPath, 'utf8')
    const relSegments = [...segmentsFromRoot, fileName]
    const key = toPosix(relative(root, fullPath))
    const meta = progressMeta.get(key)
    const h1 = extractH1(raw)
    const title = cleanInline(h1 || meta?.title || stripUUID(fileName.replace(/\.md$/i, '')))
    const fileStat = await stat(fullPath)
    const updatedDate = parseDate(meta?.updatedAt) || fileStat.mtime
    const updatedTimestamp = updatedDate.getTime()
    const updated = formatDate(updatedDate)
    const plain = markdownToPlainText(raw)
    let bodyPlain = plain
    // 去掉与标题重复的开头 H1，避免摘要重复显示标题
    if (bodyPlain.startsWith(title)) {
      bodyPlain = bodyPlain.slice(title.length).trimStart()
    }
    const storedText = (bodyPlain || title).slice(0, MAX_TEXT_STORE_CHARS)
    const tokenizedTitle = tokenizeForIndex(title).join(' ')
    const tokenizedBody = tokenizeForIndex(bodyPlain).join(' ')
    let content = `${tokenizedTitle} ${tokenizedBody}`.trim()
    if (content.length > MAX_CONTENT_CHARS) {
      content = content.slice(0, MAX_CONTENT_CHARS)
    }
    if (!content) content = tokenizedTitle
    const url = buildDocUrl(relSegments)
    const groupDirs = teamMode ? relSegments.slice(1, -1) : relSegments.slice(0, -1)
    const group = groupDirs.map(stripUUID).join(' / ')
    const docId = String(stats.docCount)

    const addResult = await index.addCustomRecord({
      url,
      content,
      language: 'en',
      meta: {
        title,
        book: bookTitle,
        bookDir: bookName,
        group,
        updated,
        docId,
      },
      filters: {
        book: [bookName],
      },
      sort: {
        updated: String(updatedTimestamp),
      },
    })
    if (addResult?.errors?.length) {
      console.warn(`[search-index] add record failed: ${key}`, addResult.errors)
      stats.skipped++
      return
    }
    await writeFile(join(textDir, `${docId}.txt`), storedText, 'utf8')
    stats.docCount++
    options.onProgress(stats.docCount)
    const recentItem = { title, link: url, book: bookTitle, updated, timestamp: updatedTimestamp }
    pushRecentList(stats.recent, recentItem, 50)
    let bookRecent = stats.recentByBook.get(bookName)
    if (!bookRecent) {
      bookRecent = []
      stats.recentByBook.set(bookName, bookRecent)
    }
    pushRecentList(bookRecent, recentItem, 12)
  } catch (err) {
    console.warn(`[search-index] skipped ${toPosix(relative(root, fullPath))}:`, err?.message || err)
    stats.skipped++
  }
}

function isIgnoredDir(name: string) {
  return IGNORED_DIRS.has(name) || name.startsWith('.')
}

function pushRecentList(
  list: Array<IRecentItem & { timestamp: number }>,
  item: IRecentItem & { timestamp: number },
  limit: number
) {
  if (list.length < limit) {
    list.push(item)
    return
  }
  let minIndex = 0
  for (let i = 1; i < list.length; i++) {
    if (list[i].timestamp < list[minIndex].timestamp) minIndex = i
  }
  if (item.timestamp > list[minIndex].timestamp) {
    list[minIndex] = item
  }
}

// 中文按相邻二元切词(bigram)，英文/数字按词切分；索引与查询端使用同一套规则
function tokenizeForIndex(text: string): string[] {
  const tokens: string[] = []
  let i = 0
  while (i < text.length) {
    const ch = text[i]
    if (CJK_CHAR_RE.test(ch)) {
      let j = i + 1
      while (j < text.length && CJK_CHAR_RE.test(text[j])) j++
      const run = text.slice(i, j)
      if (run.length === 1) {
        tokens.push(run)
      } else {
        for (let k = 0; k < run.length - 1; k++) {
          tokens.push(run.slice(k, k + 2))
        }
      }
      i = j
    } else if (WORD_CHAR_RE.test(ch)) {
      let j = i + 1
      while (j < text.length && WORD_CHAR_RE.test(text[j])) j++
      tokens.push(text.slice(i, j).toLowerCase())
      i = j
    } else {
      i++
    }
  }
  return tokens
}

function isIndexableDoc(fileName: string) {
  return /\.md$/i.test(fileName) &&
    fileName.toLowerCase() !== 'index.md' &&
    !/^-.*\.(md|MD)$/.test(fileName)
}

function toPosix(p: string) {
  return p.replace(/\\/g, '/')
}

async function exists(path: string) {
  try {
    await stat(path)
    return true
  } catch {
    return false
  }
}

function stripUUID(name: string) {
  return name.replace(UUID_SUFFIX_RE, '')
}

function buildDocUrl(segments: string[]) {
  const dirs = segments.slice(0, -1).map(segment => encodeURIComponent(segment))
  const fileName = segments[segments.length - 1].replace(/\.md$/i, '')
  return '/' + [...dirs, `${encodeURIComponent(fileName)}.html`].join('/')
}

async function readTitle(filePath: string): Promise<string | undefined> {
  try {
    const raw = await readFile(filePath, 'utf8')
    return extractH1(raw)
  } catch {
    return undefined
  }
}

function extractH1(raw: string): string | undefined {
  const lines = raw.replace(/^\uFEFF/, '').split(/\r?\n/)
  for (const line of lines) {
    const match = line.match(/^\s*#\s+(.+?)\s*#*\s*$/)
    if (match) {
      return cleanInline(match[1])
    }
  }
  return undefined
}

function cleanInline(text: string) {
  return text
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/[*_`~]/g, '')
    .replace(/<[^>]+>/g, '')
    .trim()
}

function markdownToPlainText(md: string): string {
  let s = md.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n')
  // YAML frontmatter
  if (s.startsWith('---\n')) {
    const end = s.indexOf('\n---', 4)
    if (end !== -1) {
      s = s.slice(end + 4)
    }
  }
  s = s.replace(/<!--[\s\S]*?-->/g, ' ')
  s = s.replace(/<(script|style)[^>]*>[\s\S]*?<\/\1>/gi, ' ')
  // 代码块保留内容，去掉围栏标记
  s = s.replace(/^```[^\n]*$/gm, ' ')
  s = s.replace(/^~~~[^\n]*$/gm, ' ')
  // 图片不参与搜索
  s = s.replace(/!\[([^\]]*)\]\([^)]*\)/g, ' ')
  // 链接保留文字
  s = s.replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
  // 自动链接、HTML 标签
  s = s.replace(/<https?:\/\/[^>]+>/gi, ' ')
  s = s.replace(/<[^>]+>/g, ' ')
  // 表格分隔行
  s = s.replace(/^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)+\|?\s*$/gm, ' ')
  // Markdown 语法标记
  s = s.replace(/^\s{0,3}#{1,6}\s+/gm, '')
  s = s.replace(/^\s{0,3}>\s?/gm, '')
  s = s.replace(/^\s{0,3}[-*+]\s+/gm, '')
  s = s.replace(/^\s{0,3}\d+[.)]\s+/gm, '')
  s = s.replace(/^\s*([-*_]\s*){3,}$/gm, ' ')
  s = s.replace(/&nbsp;/g, ' ')
  s = s.replace(/&amp;/g, '&')
  s = s.replace(/&lt;/g, '<')
  s = s.replace(/&gt;/g, '>')
  s = s.replace(/&quot;/g, '"')
  s = s.replace(/&#39;/g, "'")
  s = s.replace(/[*_~`]{1,3}/g, '')
  s = s.replace(/\|/g, ' ')
  // 裸 URL 不参与搜索
  s = s.replace(/https?:\/\/[^\s)]+/gi, ' ')
  return s
    .replace(/[ \t]+/g, ' ')
    .replace(/\n\s*\n+/g, '\n')
    .trim()
}

function parseDate(value?: string): Date | undefined {
  if (!value) return undefined
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return undefined
  return date
}

function formatDate(date: Date) {
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`
}
