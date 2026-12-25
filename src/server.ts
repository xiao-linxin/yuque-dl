import { mkdir, writeFile, readFile, readdir, access, copyFile, rm } from 'node:fs/promises'
import { dirname, join, resolve, sep, basename } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createServer } from 'vitepress'

import type { IServerCliOptions, ISidebarItem } from './types'
import { existsSync } from 'node:fs'

let restartPromise: Promise<void> | undefined

// 服务端生成侧边栏时需要忽略的目录/文件
const IGNORED_ENTRIES = new Set([
  '.vitepress',
  '.git',
  'node_modules',
  'img',
  'attachments',
  'index.md',
  'progress.json',
  'large-attachments.jsonl',
])
// yuque-dl 导出项名称格式为 <标题>_<16位uuid>
const UUID_SUFFIX_RE = /_[A-Za-z0-9_-]{16}$/
// 团队模式下单个知识库的完整侧边栏序列化大小上限，超过后侧边栏仅保留知识库与分组入口
const TEAM_BOOK_SIDEBAR_LIMIT = 120 * 1024
// 生成的 .vitepress/config.mjs 版本标记，旧配置会自动重新生成
const SERVER_CONFIG_VERSION = 'yuque-dl-server-config-v6'
const SEARCH_THEME_MARKER = 'yuque-dl-search-theme'
const SEARCH_INDEX_DIR = '_search'
const CATALOG_DIR = '_catalog'

interface ICatalogNode {
  title: string
  link?: string
  children?: ICatalogNode[]
}

interface ICatalogBookEntry {
  name: string
  title: string
  link: string
  docCount: number
  catalog: string
}

interface ICatalogManifest {
  version: number
  mode: 'team' | 'single'
  rootName: string
  rootTitle: string
  books: ICatalogBookEntry[]
}

export async function runServer(root: string, options: IServerCliOptions) {
  const rootPath = resolve(root)
  if (!await fileExists(rootPath)) {
    throw new Error('server root not found')
  }
  const vitepressPath = join(rootPath, '/.vitepress')
  const configPath = join(vitepressPath, '/config.mjs')
  const hasSearchIndex = await fileExists(join(rootPath, 'public', SEARCH_INDEX_DIR, 'manifest.json'))
  const configSignature = getConfigSignature(hasSearchIndex)
  // 不存在.vitepress、配置版本/搜索模式变化 或者 强制重新生成.vitepress时
  if (
    !existsSync(vitepressPath) ||
    options.force ||
    !await isCurrentServerConfig(configPath, configSignature)
  ) {
    await createVitePressConfig(rootPath, options, hasSearchIndex)
  }
  await setupSearchTheme(rootPath, true)
  const createDevServer = async () => {
    const server = await createServer(root, {
      host: options.host,
      port: options.port
    }, async () => {
      if (!restartPromise) {
        restartPromise = (async () => {
          await server.close()
          await createDevServer()
        })().finally(() => {
          restartPromise = undefined
        })
      }

      return restartPromise
    })
    await server.listen()
    server.printUrls()
    // bindShortcuts(server, createDevServer)
  }

  await createDevServer().catch((err) => {
    console.error(err)
    process.exit(1)
  })
}

function getConfigSignature(hasSearchIndex: boolean) {
  return `${SERVER_CONFIG_VERSION}${hasSearchIndex ? '-custom-search' : ''}`
}

async function createVitePressConfig(root: string, options: IServerCliOptions, hasSearchIndex: boolean) {
  const bookName = root.split(sep).filter(Boolean).at(-1) || 'yuque-dl'
  const vitepressPath = join(root, '/.vitepress')
  await mkdir(vitepressPath, {recursive: true})
  const __dirname = dirname(fileURLToPath(import.meta.url))
  // 相对于 package_dir + dist/es/xxxx.js
  const serverLibPath = join(__dirname, '../../server-lib/bundle.js')
  const vitePressServerLib = join(vitepressPath, 'bundle.mjs')
  await copyFile(serverLibPath, vitePressServerLib)
  const vitePressConfig = join(vitepressPath, 'config.mjs')
  const title = await getTitleFromFile(join(root, 'index.md')) || bookName
  const teamMode = Boolean(options.team) || await isTeamRoot(root)
  await resetCatalogDir(root)
  let sidebar: ISidebarItem[] | Record<string, ISidebarItem[]>
  let enableSearch = true
  if (teamMode) {
    sidebar = await createTeamSidebar(root, title)
    enableSearch = Boolean(options.search)
  } else {
    sidebar = await createSidebarMulti(root)
    // 根据summry排序 vitepress侧边栏
    const summaryList = await readSummaryLines(join(root, 'index.md'))
    setSidebarIndex(summaryList, sidebar)
    sortSidebar(sidebar)
    await writeSingleCatalog(root, title, sidebar)
  }
  // 存在自定义静态搜索索引时，关闭 VitePress 内置 local search，由自定义搜索弹窗接管
  if (hasSearchIndex) {
    enableSearch = false
  }
  const configSignature = getConfigSignature(hasSearchIndex)
  const searchConfig = enableSearch
    ? `      search: {\n        provider: 'local'\n      },\n`
    : ''

  const config = `
  // ${configSignature}
  import {fixHtmlTags} from './bundle.mjs'
  export default {
    title: ${JSON.stringify(title)},
    srcExclude: ${JSON.stringify(['**/img/**', '**/attachments/**', '**/public/**'])},
    themeConfig: {
${searchConfig}      sidebar: ${JSON.stringify(sidebar)}
    },
    vite: {
      optimizeDeps: {
        include: []
      },
      server: {
        watch: {
          ignored: ['**/public/_search/**', '**/public/_catalog/**', '**/img/**', '**/attachments/**']
        }
      }
    },
    markdown: {
      html: true,
      breaks: true,
      config(md) {
        // 包装原始 render 方法，捕获解析异常
        const originalRender = md.render.bind(md);
        md.render = (src, env) => {
          try {
                        // 隐藏 yuque-dl --toc 生成的顶部目录块，由右侧语雀风格大纲替代
            src = src.replace(/^(# [^\\n]+\\r?\\n\\r?\\n)(?:- \\[[^\\]]+\\]\\(#[^)]+\\)\\r?\\n)+\\r?\\n---\\r?\\n+/, '$1')
            let newMd = fixHtmlTags(originalRender(src, env))
            // 过滤畸形链接，避免 VitePress 死链检查中 new URL 抛 Invalid URL 导致整页 500
            if (env && Array.isArray(env.links)) {
              env.links = env.links.filter((link) => {
                try {
                  new URL(link, 'http://a.com')
                  return true
                } catch {
                  return false
                }
              })
            }
            newMd = newMd.replace('<html><head></head><body>', '')
            newMd = newMd.replace('</body></html>', '')
            return newMd
          } catch (error) {
            console.error("Markdown/HTML parsing error:", error);
            return src
          }
        }
      }
    }
  }
  `
  await writeFile(vitePressConfig, config)
}

async function isCurrentServerConfig(configPath: string, signature: string) {
  if (!await fileExists(configPath)) return false
  const content = await readFile(configPath, 'utf8')
  return content.includes(`// ${signature}`)
}

// 有搜索索引时把自定义搜索主题复制到 .vitepress/theme；没有时清理此前生成的主题
async function setupSearchTheme(root: string, enabled: boolean) {
  const themeDir = join(root, '.vitepress', 'theme')
  const entryPath = join(themeDir, 'index.js')
  if (!enabled) {
    if (await fileExists(entryPath)) {
      const entry = await readFile(entryPath, 'utf8')
      if (entry.includes(SEARCH_THEME_MARKER)) {
        await rm(themeDir, { recursive: true, force: true })
      }
    }
    return
  }
  const __dirname = dirname(fileURLToPath(import.meta.url))
  const sourceDir = join(__dirname, '../../search-theme')
  await mkdir(themeDir, { recursive: true })
  const files = await readdir(sourceDir, { withFileTypes: true })
  for (const file of files) {
    if (!file.isFile()) continue
    await copyFile(join(sourceDir, file.name), join(themeDir, file.name))
  }
}

async function fileExists(filename: string) {
  try {
    await access(filename)
    return true
  } catch (err) {
    if (err.code === 'ENOENT') {
      return false
    } else {
      throw err
    }
  }
}

async function readSummaryLines(filePath: string): Promise<string[]> {
  if (!await fileExists(filePath)) return []
  const summaryStr = await readFile(filePath, 'utf8')
  return summaryStr.split(/\r?\n/)
}

// 判断根目录是否为“团队模式”：根目录无 progress.json，且根索引是团队汇总索引（或由 --team 强制指定）
async function isTeamRoot(root: string): Promise<boolean> {
  if (await fileExists(join(root, 'progress.json'))) return false
  const summaryList = await readSummaryLines(join(root, 'index.md'))
  if (summaryList.length === 0) return false
  const isTeamSummary = summaryList.some(line =>
    line.includes('语雀团队空间') || /^##\s+知识库\s*$/.test(line.trim())
  )
  if (!isTeamSummary) return false
  const entries = await readdir(root, { withFileTypes: true })
  for (const entry of entries) {
    if (!entry.isDirectory() || isIgnoredEntry(entry.name)) continue
    if (await fileExists(join(root, entry.name, 'index.md'))) return true
  }
  return false
}

function isIgnoredEntry(name: string) {
  return IGNORED_ENTRIES.has(name) || name.startsWith('.')
}

// 仅移除末尾的 _<uuid>，保留标题中本身包含的下划线
function stripPathUUID(itemName: string) {
  return itemName.replace(UUID_SUFFIX_RE, '')
}

function toDirLink(segments: string[]) {
  return '/' + segments.map(segment => encodeURIComponent(segment)).join('/') + '/'
}

function toDocLink(segments: string[]) {
  const dirs = segments.slice(0, -1).map(segment => encodeURIComponent(segment))
  const fileName = segments[segments.length - 1].replace(/\.(md|MD)$/, '')
  return '/' + [...dirs, `${encodeURIComponent(fileName)}.html`].join('/')
}

async function resetCatalogDir(root: string) {
  const catalogDir = join(root, 'public', CATALOG_DIR)
  await rm(catalogDir, { recursive: true, force: true })
  await mkdir(catalogDir, { recursive: true })
}

function sidebarItemsToCatalog(items: ISidebarItem[]): ICatalogNode[] {
  return items.map((item) => {
    const node: ICatalogNode = { title: item.text }
    if ('link' in item && item.link) node.link = item.link
    if ('items' in item && item.items?.length) {
      node.children = sidebarItemsToCatalog(item.items)
    }
    return node
  })
}

async function writeCatalogBook(
  root: string,
  fileName: string,
  book: { name: string; title: string; link: string; tree: ICatalogNode[] }
) {
  await writeFile(
    join(root, 'public', CATALOG_DIR, fileName),
    JSON.stringify(book),
    'utf8'
  )
}

async function writeCatalogManifest(root: string, manifest: ICatalogManifest) {
  await writeFile(
    join(root, 'public', CATALOG_DIR, 'manifest.json'),
    JSON.stringify(manifest, null, 2),
    'utf8'
  )
}

async function parseBookDocCounts(root: string): Promise<Map<string, number>> {
  const counts = new Map<string, number>()
  const summaryList = await readSummaryLines(join(root, 'index.md'))
  for (const line of summaryList) {
    const match = line.match(/^\s*-\s*\[[^\]]+\]\(([^)]+)\/index\.md\)(?:\s*[—-]\s*(\d+)\s*篇文档)?/)
    if (!match || !match[2]) continue
    let dir = match[1].trim()
    try {
      dir = decodeURIComponent(dir)
    } catch {
      // ignore decode error
    }
    counts.set(dir, Number(match[2]))
  }
  return counts
}

async function writeSingleCatalog(root: string, title: string, sidebar: ISidebarItem[]) {
  const bookName = basename(root)
  const link = '/'
  const tree = sidebarItemsToCatalog(sidebar)
  await writeCatalogBook(root, '0.json', { name: bookName, title, link, tree })
  await writeCatalogManifest(root, {
    version: 1,
    mode: 'single',
    rootName: title,
    rootTitle: title,
    books: [{ name: bookName, title, link, docCount: 0, catalog: `/${CATALOG_DIR}/0.json` }],
  })
}

// 团队模式：侧边栏按路径前缀切分为多个知识库侧边栏，根路径展示知识库列表
async function createTeamSidebar(root: string, rootTitle: string): Promise<Record<string, ISidebarItem[]>> {
  const multiSidebar: Record<string, ISidebarItem[]> = {}
  const entries = await readdir(root, { withFileTypes: true })
  const teamSummary = await readSummaryLines(join(root, 'index.md'))
  const counts = await parseBookDocCounts(root)
  const catalogBooks: ICatalogBookEntry[] = []
  let catalogIndex = 0
  const teamSidebar: ISidebarItem[] = []
  for (const entry of entries) {
    if (!entry.isDirectory() || isIgnoredEntry(entry.name)) continue
    const bookDir = entry.name
    const bookRoot = join(root, bookDir)
    if (!await fileExists(join(bookRoot, 'index.md'))) continue
    const bookTitle = await getTitleFromFile(join(bookRoot, 'index.md')) || stripPathUUID(bookDir)
    const bookLink = toDirLink([bookDir])
    const bookSummary = await readSummaryLines(join(bookRoot, 'index.md'))

    let bookSidebar: ISidebarItem[] = [
      { text: bookTitle, link: bookLink },
      ...await createSideBarItems(root, [bookDir])
    ]
    setSidebarIndex(bookSummary, bookSidebar)
    sortSidebar(bookSidebar)

    // 完整目录写入 _catalog 供自定义左侧栏按知识库懒加载
    const catalogFile = `${catalogIndex}.json`
    await writeCatalogBook(root, catalogFile, {
      name: bookDir,
      title: bookTitle,
      link: bookLink,
      tree: sidebarItemsToCatalog(bookSidebar.slice(1)),
    })
    catalogBooks.push({
      name: bookDir,
      title: bookTitle,
      link: bookLink,
      docCount: counts.get(bookDir) || 0,
      catalog: `/${CATALOG_DIR}/${catalogFile}`,
    })
    catalogIndex++

    if (JSON.stringify(bookSidebar).length > TEAM_BOOK_SIDEBAR_LIMIT) {
      // 大型知识库：VitePress 侧边栏只保留知识库与分组入口，具体文档通过自定义左侧栏懒加载目录展示
      bookSidebar = [
        { text: bookTitle, link: bookLink },
        ...await createSideBarItems(root, [bookDir], true)
      ]
      setSidebarIndex(bookSummary, bookSidebar)
      sortSidebar(bookSidebar)
    }
    multiSidebar[`/${bookDir}/`] = bookSidebar
    teamSidebar.push({ text: bookTitle, link: bookLink })
  }
  setSidebarIndex(teamSummary, teamSidebar)
  sortSidebar(teamSidebar)
  multiSidebar['/'] = teamSidebar
  const linkOrder = new Map<string, number>()
  teamSidebar.forEach((item, idx) => {
    if ('link' in item && item.link) linkOrder.set(item.link, idx)
  })
  catalogBooks.sort((a, b) => (linkOrder.get(a.link) ?? 0) - (linkOrder.get(b.link) ?? 0))
  await writeCatalogManifest(root, {
    version: 1,
    mode: 'team',
    rootName: basename(root),
    rootTitle,
    books: catalogBooks,
  })
  return multiSidebar
}

async function createSidebarMulti (path: string): Promise<ISidebarItem[]> {
  const data = [] as ISidebarItem[]
  const entries = await readdir(path, { withFileTypes: true })
  for (const entry of entries) {
    const n = entry.name
    if (isIgnoredEntry(n)) continue
    if (entry.isDirectory()) {
      const isHasIndex = await fileExists(join(path, n, 'index.md'))
      const items = await createSideBarItems(path, [n])
      if (!isHasIndex && items.length === 0) continue
      const item: any = {
        text: stripPathUUID(n),
        collapsed: true,
        items
      }
      if (isHasIndex) item.link = toDirLink([n])
      data.push(item)
    } else {
      if (!/\.(md|MD)$/.test(n) || /^-.*\.(md|MD)$/.test(n)) continue
      data.push({
        text: stripPathUUID(n.replace(/\.(md|MD)$/, '')),
        link: toDocLink([n])
      })
    }
  }
  return data
}

function setSidebarIndex(summaryList: string[], sidebar: ISidebarItem[]) {
  sidebar.map(item => {
    if ('items' in item) {
      setSidebarIndex(summaryList, item.items)
    }
    const itemIndex = summaryList.findIndex(str => {
      return str.includes(`[${item.text}]`) || str.includes(`# ${item.text}`)
    })
    item.index = itemIndex
  })
}

function sortSidebar(sidebar: ISidebarItem[]) {
  if (sidebar.length <= 1) return
  sidebar.forEach((item) => {
    if ('items' in item && item.items) {
      sortSidebar(item.items)
    }
  })
  // 索引中出现的条目按索引顺序排前，未出现的保持原有目录顺序排在后面
  const getRank = (item: ISidebarItem) => {
    return typeof item.index === 'number' && item.index >= 0
      ? item.index
      : Number.MAX_SAFE_INTEGER
  }
  sidebar.sort((item, nexItem) => getRank(item) - getRank(nexItem))
}

// 尝试从一个md文件中读取标题，读取到第一个 ‘# 标题内容’ 的时候返回这一行
export async function getTitleFromFile (realFileName: string): Promise<string | undefined> {
  const isExist = await fileExists(realFileName)
  if (!isExist) {
    return undefined
  }
  const fileExtension = realFileName.substring(
    realFileName.lastIndexOf('.') + 1
  )
  if (fileExtension !== 'md' && fileExtension !== 'MD') {
    return undefined
  }
  // read contents of the file
  const data = await readFile(realFileName, { encoding: 'utf-8' })
  // split the contents by new line
  const lines = data.split(/\r?\n/)
  // return title
  for (const line of lines) {
    if (line.startsWith('# ')) {
      return line.substring(2)
    }
  }
  return undefined
}

// segments 为相对 root 的路径片段(含当前目录)，groupsOnly 时只保留含 index.md 的分组入口
function sortItemsBySummary(summaryList: string[], items: ISidebarItem[]) {
  if (items.length <= 1) return
  const rank = new Map<ISidebarItem, number>()
  items.forEach((item) => {
    const idx = summaryList.findIndex(str =>
      str.includes(`[${item.text}]`) || str.includes(`# ${item.text}`)
    )
    rank.set(item, idx >= 0 ? idx : Number.MAX_SAFE_INTEGER)
  })
  items.sort((a, b) => (rank.get(a) ?? 0) - (rank.get(b) ?? 0))
}

async function createSideBarItems (
  root: string,
  segments: string[],
  groupsOnly = false
): Promise<ISidebarItem[]> {
  const dirPath = join(root, ...segments)
  const node = await readdir(dirPath, { withFileTypes: true })
  const result: ISidebarItem[] = []
  for (const entry of node) {
    const fname = entry.name
    if (isIgnoredEntry(fname)) continue
    const curPath = join(dirPath, fname)
    if (entry.isDirectory()) {
      const childSegments = [...segments, fname]
      const items = await createSideBarItems(root, childSegments, groupsOnly)
      const isHasIndex = await fileExists(join(curPath, 'index.md'))
      if (items.length === 0 && !isHasIndex) continue
      const sidebarItem: any = {
        text: stripPathUUID(fname),
        items
      }
      // vitePress sidebar option collapsed
      sidebarItem.collapsed = true
      if (isHasIndex) {
        sidebarItem.link = toDirLink(childSegments)
      }
      result.push(sidebarItem)
    } else {
      if (groupsOnly) continue
      // is filed
      if (
        fname === 'index.md' ||
        fname === 'index.MD' ||
        /^-.*\.(md|MD)$/.test(fname) ||
        !/\.(md|MD)$/.test(fname)
      ) {
        continue
      }
      const fileName = fname.replace(/\.(md|MD)$/, '')
      const item = {
        text: stripPathUUID(fileName),
        link: toDocLink([...segments, fname])
      }
      result.push(item)
    }
  }
  // 目录内按该目录 index.md 的顺序排序，使侧边栏顺序与语雀目录一致
  const dirSummary = await readSummaryLines(join(dirPath, 'index.md'))
  if (dirSummary.length) {
    sortItemsBySummary(dirSummary, result)
  }
  return result
}
