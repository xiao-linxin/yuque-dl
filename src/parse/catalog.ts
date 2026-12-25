import type { KnowledgeBase } from '../types'

export interface CatalogFilterResult {
  tocList: KnowledgeBase.Toc[]
  root?: KnowledgeBase.Toc
  droppedRoot: boolean
}

/** 从知识库 URL 的查询参数中提取 catalog_node */
export function extractCatalogNodeFromUrl(url: string): string {
  try {
    return new URL(url).searchParams.get('catalog_node') || ''
  } catch {
    return ''
  }
}

/**
 * 过滤出指定目录节点及其所有后代节点。
 * 若指定节点本身是 TITLE 目录分组，则从结果中移除该根节点（由调用方将它映射为输出子目录），
 * 避免输出目录里再重复套一层同名目录。
 */
export function filterTocByCatalogNode(tocList: KnowledgeBase.Toc[], nodeId: string): CatalogFilterResult {
  const nodeMap = new Map(tocList.map(item => [item.uuid, item]))
  const root = nodeMap.get(nodeId)
  if (!root) {
    return { tocList: [], root: undefined, droppedRoot: false }
  }

  const included = new Set<string>([nodeId])
  let changed = true
  while (changed) {
    changed = false
    for (const item of tocList) {
      if (!included.has(item.uuid) && item.parent_uuid && included.has(item.parent_uuid)) {
        included.add(item.uuid)
        changed = true
      }
    }
  }

  const subtree = tocList.filter(item => included.has(item.uuid))
  const isTitleRoot = root.type.toLocaleLowerCase() === 'title'
  if (isTitleRoot) {
    return {
      tocList: subtree.filter(item => item.uuid !== nodeId),
      root,
      droppedRoot: true
    }
  }
  return {
    tocList: subtree,
    root,
    droppedRoot: false
  }
}


/** 将顶层 TOC 项按子树大小均衡分配到 N 个分片，返回第 idx 个分片的 TOC 子集（保留原始顺序与完整子树） */
export function filterTocByShard(tocList: KnowledgeBase.Toc[], spec: string): KnowledgeBase.Toc[] {
  const m = /^(\d+)\/(\d+)$/.exec(spec || '')
  if (!m) throw new Error(`无效的 --docShard 参数: ${spec}（应为 i/N，如 0/10）`)
  const idx = Number(m[1])
  const n = Number(m[2])
  if (n <= 0 || idx < 0 || idx >= n) throw new Error(`无效的 --docShard 参数: ${spec}`)
  const byUuid = new Map(tocList.map(it => [it.uuid, it]))
  const children = new Map<string, string[]>()
  for (const it of tocList) {
    if (it.parent_uuid && byUuid.has(it.parent_uuid)) {
      const arr = children.get(it.parent_uuid) || []
      arr.push(it.uuid)
      children.set(it.parent_uuid, arr)
    }
  }
  const topItems = tocList.filter(it => !it.parent_uuid || !byUuid.has(it.parent_uuid))
  const sizeCache = new Map<string, number>()
  const countSubtree = (uuid: string): number => {
    if (sizeCache.has(uuid)) return sizeCache.get(uuid)!
    let c = 1
    for (const ch of children.get(uuid) || []) c += countSubtree(ch)
    sizeCache.set(uuid, c)
    return c
  }
  const sorted = topItems.map(it => ({ uuid: it.uuid, size: countSubtree(it.uuid) })).sort((a, b) => b.size - a.size)
  const loads = new Array<number>(n).fill(0)
  const shardOfTop = new Map<string, number>()
  for (const item of sorted) {
    let k = 0
    for (let j = 1; j < n; j++) if (loads[j] < loads[k]) k = j
    shardOfTop.set(item.uuid, k)
    loads[k] += item.size
  }
  const kept = new Set<string>()
  for (const it of tocList) {
    let cur: KnowledgeBase.Toc | undefined = it
    let guard = 0
    while (cur && cur.parent_uuid && byUuid.has(cur.parent_uuid) && guard++ < 1000) {
      cur = byUuid.get(cur.parent_uuid)
    }
    if (cur && shardOfTop.get(cur.uuid) === idx) kept.add(it.uuid)
  }
  return tocList.filter(it => kept.has(it.uuid))
}
