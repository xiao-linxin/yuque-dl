
import { readFileSync } from 'node:fs'
import { cac, Command } from 'cac'
import semver from 'semver'

import { downloadDocsFromUrls, downloadBooksFromUrls, downloadUserBooks, main } from './index'
import { logger } from './utils'
import { runServer } from './server'
import { runSearchIndex } from './searchIndex'

import type { CACHelpSection, ICliOptions, ISearchIndexCliOptions, IServerCliOptions } from './types'

const cli = cac('yuque-dl')

// 不能直接使用 import {version} from '../package.json'
// 否则declaration 生成的d.ts 会多一层src目录
const { version, engines } = JSON.parse(
  readFileSync(new URL('../../package.json', import.meta.url)).toString(),
)

function checkVersion() {
  const version = engines.node
  if (!semver.satisfies(process.version, version)) {
    logger.error(`✕ nodejs 版本需 ${version}, 当前版本为 ${process.version}`)
    process.exit(1)
  }
}

// 检查node版本
checkVersion()


function addCommonOption(cliCommand: Command): Command {
  return cliCommand.option('-d, --distDir <dir>', '下载的目录{CUSTOM_NEW_LINE(eg: -d download)}', {
    default: 'download',
  })
  .option('-i, --ignoreImg', '忽略图片不下载', {
    default: false
  })
  .option('--ignoreAttachments [fileExtension]','忽略附件, 可选带上忽略的附件文件后缀(多种后缀逗号分割){CUSTOM_NEW_LINE(eg: --ignoreAttachments mp4,pdf // 忽略后缀名mp4,pdf的附件)}{CUSTOM_NEW_LINE(eg: --ignoreAttachments // 忽略所有附件)}', {
    default: false
  })
  .option('-k, --key <key>', '语雀的cookie key， 默认是 "_yuque_session"， 在某些企业版本中 key 不一样')
  .option('-t, --token <token>', '语雀的cookie key 对应的值')
  .option('-p, --password <password>', '公开密码访问的知识库/文档密码')
  .option('--toc', '是否输出文档toc目录', {
    default: false
  })
  .option('--incremental', '开启增量下载[初次下载加不加该参数没区别]', {
    default: false
  })
  .option('--convertMarkdownVideoLinks', '转化markdown视频链接为video标签', {
    default: false
  })
  .option('--hideFooter', '是否禁用页脚显示[更新时间、原文地址...]', {
    default: false
  })
  .option('--catalog-node <uuid>', '只下载指定目录节点(TOC uuid)及其子文档；也支持直接传带 catalog_node 参数的URL')
  .option('--maxAttachmentSize <mb>', '单个附件/音视频超过该大小(MB)时只标记不下载，0 表示不限制', {
    default: 20
  })
  .option('--outputSubdir <subdir>', '指定导出子目录(相对于知识库根目录，可含/多级目录)，用于分片导出并保持目录层级')
  .option('--ignoreResourceErrors', '忽略图片/附件/音视频下载失败，保留远程链接并继续记录文档成功', {
    default: false
  })
  .option('--docShard <i/N>', '分片导出：按顶层节点子树均衡切分为 N 片，仅导出第 i 片（从 0 开始）')
}

const mainCommand = cli.command('<url>', '语雀知识库url')
addCommonOption(mainCommand)
  .action(async (url: string, options: ICliOptions & { docs?: string[] }) => {
    try {
      await main(url, options)
      process.exit(0)
    } catch (err) {
      logger.error(err.message || 'unknown exception')
      process.exit(1)
    }
  })

// 子命令 doc 下载指定文档
const docCommand = cli.command('doc <...urls>', '下载单个或多个文档(必须指定-t参数)')
addCommonOption(docCommand)
  .action(async (urls: string[], options: ICliOptions) => {
    try {
      await downloadDocsFromUrls(urls, options)
      process.exit(0)
    } catch (err) {
      logger.error(err.message || 'unknown exception')
      process.exit(1)
    }
  })

// 子命令 batch 批量下载多个知识库
const batchCommand = cli.command('batch <...urls>', '批量下载多个知识库')
addCommonOption(batchCommand)
  .action(async (urls: string[], options: ICliOptions) => {
    try {
      await downloadBooksFromUrls(urls, options)
      process.exit(0)
    } catch (err) {
      logger.error(err.message || 'unknown exception')
      process.exit(1)
    }
  })

// 子命令 user 下载当前账号的所有知识库
const userCommand = cli.command('user', '下载当前账号的所有知识库')
addCommonOption(userCommand)
  .action(async (options: ICliOptions) => {
    try {
      await downloadUserBooks(options)
      process.exit(0)
    } catch (err) {
      logger.error(err.message || 'unknown exception')
      process.exit(1)
    }
  })


cli
  .command('server <serverPath>', '启动web服务')
  .option('-p, --port <port>', ' --port 1234', {
    default: 5173,
  })
  .option('--host [host]', ' --host 0.0.0.0 或 --host', {
    default: 'localhost',
  })
  .option('--force', '强制重新生成.vitepress', {
    default: false,
  })
  .option('--team', '以团队(多知识库)模式启动，根目录下包含多个知识库子目录；根目录含团队索引时也会自动识别', {
    default: false,
  })
  .option('--search', '团队模式下启用本地全文搜索(数据量大，默认关闭)', {
    default: false,
  })
  .action(async (serverPath: string, options: IServerCliOptions) => {
    try {
      await runServer(serverPath, options)
    } catch (err) {
      logger.error(err.message || 'unknown exception')
      process.exit(1)
    }
  })

cli
  .command('search-index <root>', '为导出的知识库/团队目录构建静态搜索索引(Pagefind)')
  .option('--books <books>', '仅索引指定知识库目录，逗号分隔(如 信息安全,研发项目)')
  .option('--outDir <dir>', '索引输出目录(相对于 root，默认 public/_search)')
  .action(async (root: string, options: ISearchIndexCliOptions) => {
    try {
      await runSearchIndex(root, options)
    } catch (err) {
      logger.error(err.message || 'unknown exception')
      process.exit(1)
    }
  })

cli.help((sections: CACHelpSection[])=>{
  const optionsItem = sections.find(item => item.title === 'Options')
  if (optionsItem) {
    // 替换中文
    let optionBody = optionsItem?.body || ''
    optionBody = optionBody.replace(
      /^(\s*-h, --help\s*)(.*)$/gm,
      (_, group1) => `${group1}显示帮助信息`
    )
    optionBody = optionBody.replace(
      /^(\s*-v, --version\s*)(.*)$/gm,
      (_, group1) => `${group1}显示当前版本`
    )
    optionBody = optionBody.replace(/\(default:/gm, () => '(默认值:')

    // 自定义新行
    // {CUSTOM_NEW_LINE(context)}
    const newLineSpaceWidth = optionBody.match(/^(\s*-h, --help\s*)/gm)?.[0].length || 0
    optionBody = optionBody.replace(
      /\{CUSTOM_NEW_LINE\((.*?)\)\}/g,
      (_, group1) =>'\n'+`${''.padStart(newLineSpaceWidth, ' ')} └─ ${group1}`
    )

    optionsItem.body = optionBody
  }
})
cli.version(version)

try {
  cli.parse()
} catch (err) {
  logger.error(err.message || 'unknown exception')
  process.exit(1)
}
