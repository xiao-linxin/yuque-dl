import { ArticleResponse } from './ArticleResponse'
import { KnowledgeBase } from './KnowledgeBaseResponse'
import { ProgressBar } from '../utils/ProgressBar'

export interface CACHelpSection {
  title?: string;
  body: string;
}

export interface ICliOptions {
  /** 目标目录 */
  distDir: string
  /** 是否忽略图片 */
  ignoreImg: boolean
  /** 是否忽略附件 */
  ignoreAttachments: boolean | string
  /** 私有知识库 token */
  token?: string
  /** 自定义token key(企业所有部署) */
  key?: string
  /** 公开密码访问的知识库/文档密码 */
  password?: string
  /** 是否忽略markdown中toc的生成 */
  toc: boolean
  /** 是否增量下载 */
  incremental: boolean
  /** 转化markdown视频链接为video标签 */
  convertMarkdownVideoLinks: boolean
  /** 是否禁用页脚 */
  hideFooter: boolean
  /** 只下载指定目录节点(TOC uuid)及其子文档 */
  catalogNode?: string
  /** 单个附件/音视频超过该大小(MB)时只标记不下载，0 或未传表示默认 20MB */
  maxAttachmentSize?: number | string
  /** 指定导出子目录（相对知识库根目录，可多级） */
  outputSubdir?: string
  /** 忽略图片/附件/音视频下载失败（保留远程链接并继续记录文档成功） */
  ignoreResourceErrors?: boolean
  /** 分片导出：i/N，按顶层节点子树大小均衡分配，仅导出第 i 片 */
  docShard?: string
}

export interface IServerCliOptions {
  host: boolean | string
  port: number
  force: boolean
  /** 强制以团队(多知识库)模式启动 */
  team?: boolean
  /** 团队模式下启用本地全文搜索(默认关闭) */
  search?: boolean
}

export interface ISearchIndexCliOptions {
  /** 仅索引指定知识库目录，逗号分隔 */
  books?: string
  /** 索引输出目录（相对于 root，默认 public/_search） */
  outDir?: string
}

export interface ISidebarItemDir {
  text: string,
  index?: number,
  collapsed: string
  items: ISidebarItem[]
}

export interface ISidebarItemLink {
  text: string
  index?: number,
  link: string,
}

export type ISidebarItem = ISidebarItemDir | ISidebarItemLink

// ---------------- index

export interface ArticleInfo {
  bookId: number,
  itemUrl: string,
  savePath: string,
  saveFilePath: string,
  uuid: string,
  articleTitle: string,
  articleUrl: string,
  host?: string,
  imageServiceDomains: string[]
}
export interface DownloadArticleParams {
  /** 文章信息 */
  articleInfo: ArticleInfo,
  /** 进度条实例 */
  progressBar: ProgressBar,
  /** cli options */
  options: ICliOptions,
  /** 单篇文档进度信息 */
  progressItem: IProgressItem,
  /** 第二次下载时前一次的单篇文档进度信息 */
  oldProgressItem?: IProgressItem
}

export interface DownloadArticleRes {
  needDownload: boolean,
  isUpdateDownload: boolean,
  isDownloadFinish: boolean
}

export interface IHandleMdDataOptions {
  articleUrl: string
  articleTitle: string
  toc: boolean
  articleUpdateTime: string
  convertMarkdownVideoLinks: boolean
  hideFooter: boolean
}


export interface IErrArticleInfo {
  articleUrl: string,
  errItem: IProgressItem,
  errMsg: string,
  err: any
}

export interface IUpdateDownloadItem {
  progressItem: IProgressItem,
  articleInfo: ArticleInfo
}

export interface IDownloadArticleListParams {
  articleUrlPrefix: string,
  total: number,
  uuidMap: Map<string, IProgressItem>,
  tocList: KnowledgeBase.Toc[],
  bookPath: string,
  bookId: number,
  progressBar: ProgressBar,
  host?: string
  options: ICliOptions,
  imageServiceDomains?: string[]
}

// ---------------- ProgressBar
export interface IProgressItem {
  path: string,
  toc: KnowledgeBase.Toc,
  pathIdList: string[],
  pathTitleList: string[],
  // 单篇文档下载不存rawPathTitleList
  rawPathTitleList?: string[],
  createAt?: string,
  contentUpdatedAt?: string,
  publishedAt?: string,
  firstPublishedAt?: string
}
export type IProgress = IProgressItem[]


// ---------------- Summary
export interface IGenSummaryFile {
  bookPath: string,
  bookName?: string,
  bookDesc?: string,
  uuidMap: Map<string, IProgressItem>
}
export interface SummaryItem {
  id: string,
  children?: SummaryItem[],
  type: 'link' | 'title',
  text: string,
  level: number,
  link?: string
}


// ---------------- parseSheet

export interface SheetItemData {
  [key: string]: {
    [key: string]: {
      v: string
    }
  }
}

export interface SheetItem {
  name: string,
  rowCount: number,
  selections: {
    row: number,
    col: number,
    rowCount: number,
    colCount: number,
    activeCol: number,
    activeRow: number
  },
  rows: any,
  columns: any,
  filter: any,
  index: 0,
  colCount: 26,
  mergeCells: any,
  id: string,
  data: SheetItemData,
  vStore: any
}

// ---------------- api
export interface IKnowledgeBaseInfo {
  bookId?: number
  bookSlug?: string
  tocList?: KnowledgeBase.Toc[],
  bookName?: string,
  bookDesc?: string,
  host?: string,
  imageServiceDomains?: string[]
}
export interface IDocInfo {
  docId?: number
  docSlug?: string
  docTitle?: string
  bookId?: number
  bookSlug?: string
  bookName?: string
  host?: string
  imageServiceDomains?: string[]
}
export interface IReqHeader {
  [key: string]: string
}
export interface GetHeaderParams {
  /** token key */
  key?:string,
  /** token value */
  token?: string
  /** public password */
  password?: string
}
export type TGetKnowledgeBaseInfo = (url: string, headerParams: GetHeaderParams) => Promise<IKnowledgeBaseInfo>
export type TGetDocInfoFromUrl = (url: string, headerParams: GetHeaderParams) => Promise<IDocInfo>

export interface GetMdDataParams {
  articleUrl: string,
  bookId: number,
  host?: string
  token?: string,
  key?: string
}
export interface IGetDocsMdDataRes {
  apiUrl: string,
  httpStatus: number,
  response?: ArticleResponse.RootObject
}
export type TGetMdData = (params: GetMdDataParams, isMd?: boolean) => Promise<IGetDocsMdDataRes>

export * from './ArticleResponse'
export * from './KnowledgeBaseResponse'
