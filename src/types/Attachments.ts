export declare namespace Attachments {
  interface IDownloadAttachments {
    mdData: string
    htmlData?: string
    savePath: string
    attachmentsDir: string
    articleTitle: string
    docPath?: string
    docUrl?: string
    token?: string
    key?: string
    ignoreAttachments?: boolean | string
  }

  interface IAttachmentsItem {
    fileName: string
    url: string
    rawMd: string
    currentFilePath: string
    size?: number
  }

}
