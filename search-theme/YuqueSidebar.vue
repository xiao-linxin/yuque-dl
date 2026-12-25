<script setup>
import { ref, computed, watch, onMounted, onBeforeUnmount, nextTick } from 'vue'
import { useRoute, useData } from 'vitepress'

const route = useRoute()
const { site } = useData()

const manifest = ref(null)
const manifestError = ref(false)
const catalog = ref(null)
const catalogLoading = ref(false)
const expanded = ref(new Set())
const bookMenuOpen = ref(false)
const catalogRef = ref(null)

const catalogCache = new Map()
let manifestPromise = null
let catalogSeq = 0

const icons = {
  book: '<svg viewBox="0 0 24 24" width="18" height="18" fill="none"><path d="M5.5 4.2A2.2 2.2 0 0 1 7.7 2H19v17.2H7.7a2.2 2.2 0 0 0-2.2 2.2z" fill="#1677ff"/><path d="M5.5 4.2v17.2A2.2 2.2 0 0 1 7.7 19.2H19" stroke="#1677ff" stroke-width="1.5" stroke-linecap="round"/><path d="M8.4 6.2h7.2" stroke="#fff" stroke-width="1.4" stroke-linecap="round"/></svg>',
  team: '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="8" r="3.4"></circle><path d="M4.8 20a7.2 7.2 0 0 1 14.4 0"></path></svg>',
  search: '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="11" cy="11" r="6.5"></circle><path d="m19.5 19.5-4-4"></path></svg>',
  plus: '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M12 5v14M5 12h14"></path></svg>',
  home: '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="m3 10 9-7 9 7"></path><path d="M5 9v11h14V9"></path><path d="M10 20v-5h4v5"></path></svg>',
  toc: '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"><path d="M4 6h10M4 12h10M4 18h10"></path><path d="M18 6v0M18 12v0M18 18v0" stroke-width="2.4"></path></svg>',
  more: '<svg viewBox="0 0 24 24" width="16" height="16" fill="currentColor"><circle cx="5" cy="12" r="1.7"></circle><circle cx="12" cy="12" r="1.7"></circle><circle cx="19" cy="12" r="1.7"></circle></svg>',
  chevron: '<svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m6 9 6 6 6-6"></path></svg>',
  chevronDown: '<svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m6 9 6 6 6-6"></path></svg>',
}

function safeDecode(value) {
  try {
    return decodeURIComponent(String(value ?? ''))
  } catch {
    return String(value ?? '')
  }
}

function normalizePath(raw) {
  let p = safeDecode(raw || '/')
  p = p.replace(/[?#].*$/, '')
  if (!p.startsWith('/')) p = '/' + p
  p = p.replace(/\/index\.(?:html|md)$/i, '/')
  p = p.replace(/\.html$/i, '')
  if (p.length > 1) p = p.replace(/\/+$/, '')
  return p || '/'
}

const basePrefix = computed(() => (site.value.base || '/').replace(/\/+$/, ''))

const currentPath = computed(() => {
  let p = safeDecode(String(route.path || '/'))
  const base = basePrefix.value
  if (base && p.startsWith(base)) p = p.slice(base.length) || '/'
  return normalizePath(p)
})

function siteUrl(path) {
  if (!path) return '/'
  if (/^https?:\/\//i.test(path)) return path
  const base = basePrefix.value
  return path.startsWith('/') ? `${base}${path}` : `${base}/${path}`
}

function toHref(path) {
  return siteUrl(path)
}

const currentBook = computed(() => {
  const data = manifest.value
  if (!data || !data.books?.length) return null
  if (data.mode === 'team' && currentPath.value === '/') return null
  const path = currentPath.value
  let matched = null
  let matchedLen = -1
  for (const book of data.books) {
    const bookPath = normalizePath(book.link)
    const isMatch = bookPath === '/' || path === bookPath || path.startsWith(bookPath + '/')
    if (isMatch && bookPath.length > matchedLen) {
      matched = book
      matchedLen = bookPath.length
    }
  }
  return matched
})

const isHome = computed(() => currentPath.value === '/')

async function loadManifest() {
  if (manifest.value) return
  if (!manifestPromise) {
    manifestPromise = fetch(siteUrl('/_catalog/manifest.json'))
      .then(res => {
        if (!res.ok) throw new Error(`HTTP ${res.status}`)
        return res.json()
      })
      .then(data => {
        manifest.value = data
      })
      .catch(() => {
        manifestError.value = true
        manifestPromise = null
      })
  }
  return manifestPromise
}

function findActiveAncestors(nodes, activePath, parentKey, ancestors) {
  if (!nodes?.length) return false
  for (let idx = 0; idx < nodes.length; idx++) {
    const node = nodes[idx]
    const key = parentKey ? `${parentKey}.${idx}` : String(idx)
    if (node.link && normalizePath(node.link) === activePath) {
      return true
    }
    if (node.children?.length) {
      if (findActiveAncestors(node.children, activePath, key, ancestors)) {
        ancestors.push(key)
        return true
      }
    }
  }
  return false
}

function syncExpanded(preserve = false) {
  const tree = catalog.value?.tree
  if (!tree) return
  const ancestors = []
  findActiveAncestors(tree, currentPath.value, '', ancestors)
  const next = preserve ? new Set(expanded.value) : new Set()
  for (const key of ancestors) next.add(key)
  expanded.value = next
  nextTick(() => {
    catalogRef.value?.querySelector('.yq-tree-row.active')?.scrollIntoView({ block: 'nearest' })
  })
}

const visibleRows = computed(() => {
  const rows = []
  const tree = catalog.value?.tree || []
  const activePath = currentPath.value
  const walk = (nodes, depth, parentKey) => {
    nodes.forEach((node, idx) => {
      const key = parentKey ? `${parentKey}.${idx}` : String(idx)
      const hasChildren = !!(node.children && node.children.length)
      const isExpanded = expanded.value.has(key)
      const nodePath = node.link ? normalizePath(node.link) : ''
      const isActive = !!nodePath && nodePath === activePath
      rows.push({ key, depth, node, hasChildren, isExpanded, isActive })
      if (hasChildren && isExpanded) {
        walk(node.children, depth + 1, key)
      }
    })
  }
  walk(tree, 0, '')
  return rows
})

function toggleNode(row) {
  if (!row.hasChildren) return
  const next = new Set(expanded.value)
  if (next.has(row.key)) {
    next.delete(row.key)
  } else {
    next.add(row.key)
  }
  expanded.value = next
}

function toggleBookMenu() {
  bookMenuOpen.value = !bookMenuOpen.value
}

function closeBookMenu() {
  bookMenuOpen.value = false
}

function openSearch() {
  bookMenuOpen.value = false
  window.dispatchEvent(new Event('ydl-open-search'))
}

watch(currentBook, async (book) => {
  const seq = ++catalogSeq
  expanded.value = new Set()
  bookMenuOpen.value = false
  if (!book) {
    catalog.value = null
    catalogLoading.value = false
    return
  }
  if (catalogCache.has(book.catalog)) {
    catalog.value = catalogCache.get(book.catalog)
    catalogLoading.value = false
    syncExpanded()
    return
  }
  catalog.value = null
  catalogLoading.value = true
  try {
    const res = await fetch(siteUrl(book.catalog))
    if (!res.ok) throw new Error(`HTTP ${res.status}`)
    const data = await res.json()
    catalogCache.set(book.catalog, data)
    if (seq !== catalogSeq) return
    catalog.value = data
    syncExpanded()
  } catch {
    if (seq === catalogSeq) catalog.value = null
  } finally {
    if (seq === catalogSeq) catalogLoading.value = false
  }
}, { immediate: true })

watch(currentPath, () => {
  bookMenuOpen.value = false
  if (currentBook.value && catalog.value) {
    syncExpanded(true)
  }
})

onMounted(async () => {
  document.addEventListener('click', closeBookMenu)
  await loadManifest()
})

onBeforeUnmount(() => {
  document.removeEventListener('click', closeBookMenu)
})
</script>

<template>
  <div class="yq-sidebar">
    <div class="yq-side-head">
      <div class="yq-book-row">
        <button
          v-if="currentBook && (manifest?.books?.length || 0) > 1"
          class="yq-book-btn"
          type="button"
          @click.stop="toggleBookMenu"
        >
          <span class="yq-book-icon" v-html="icons.book"></span>
          <span class="yq-book-title">{{ currentBook.title }}</span>
          <span class="yq-book-chevron" v-html="icons.chevronDown"></span>
        </button>
        <a
          v-else-if="currentBook"
          class="yq-book-btn"
          :href="toHref(currentBook.link)"
        >
          <span class="yq-book-icon" v-html="icons.book"></span>
          <span class="yq-book-title">{{ currentBook.title }}</span>
        </a>
        <button
          v-else
          class="yq-book-btn"
          type="button"
          @click.stop="toggleBookMenu"
        >
          <span class="yq-book-icon yq-team-icon" v-html="icons.team"></span>
          <span class="yq-book-title">{{ manifest?.rootTitle || manifest?.rootName || '知识库' }}</span>
          <span class="yq-book-chevron" v-html="icons.chevronDown"></span>
        </button>
        <button
          v-if="(manifest?.books?.length || 0) > 1"
          class="yq-icon-btn"
          type="button"
          title="切换知识库"
          @click.stop="toggleBookMenu"
          v-html="icons.more"
        ></button>
      </div>

      <div v-if="bookMenuOpen" class="yq-book-menu" @click.stop>
        <a
          class="yq-book-menu-item"
          :href="toHref('/')"
          @click="closeBookMenu"
        >
          <span class="yq-book-menu-icon yq-book-menu-team" v-html="icons.team"></span>
          <span class="yq-book-menu-name">知识库总览</span>
        </a>
        <a
          v-for="book in manifest?.books || []"
          :key="book.name"
          class="yq-book-menu-item"
          :class="{ active: currentBook && book.name === currentBook.name }"
          :href="toHref(book.link)"
          @click="closeBookMenu"
        >
          <span class="yq-book-menu-icon" v-html="icons.book"></span>
          <span class="yq-book-menu-name">{{ book.title }}</span>
          <span v-if="book.docCount" class="yq-book-menu-count">{{ book.docCount }} 篇</span>
        </a>
      </div>

      <div class="yq-search-row">
        <button class="yq-search-box" type="button" @click="openSearch">
          <span class="yq-search-icon" v-html="icons.search"></span>
          <span class="yq-search-text">搜索</span>
          <span class="yq-search-kbd">Ctrl + J</span>
        </button>
        <a
          class="yq-plus-btn"
          :href="toHref('/')"
          title="返回知识库总览"
          v-html="icons.plus"
        ></a>
      </div>
    </div>

    <div class="yq-side-nav">
      <a
        class="yq-nav-row"
        :class="{ active: isHome }"
        :href="toHref('/')"
      >
        <span class="yq-nav-icon" v-html="icons.home"></span>
        <span>首页</span>
      </a>
      <a
        class="yq-nav-row"
        :class="{ active: !!currentBook }"
        :href="toHref(currentBook?.link || '/')"
      >
        <span class="yq-nav-icon" v-html="icons.toc"></span>
        <span>目录</span>
      </a>
    </div>

    <div ref="catalogRef" class="yq-catalog">
      <template v-if="currentBook">
        <div v-if="catalogLoading" class="yq-catalog-empty">加载目录…</div>
        <div v-else-if="!visibleRows.length" class="yq-catalog-empty">暂无目录</div>
        <template v-else>
          <div
            v-for="row in visibleRows"
            :key="row.key"
            class="yq-tree-row"
            :class="{ active: row.isActive }"
            :style="{ paddingLeft: `${8 + row.depth * 24}px` }"
          >
            <button
              v-if="row.hasChildren"
              class="yq-tree-toggle"
              :class="{ collapsed: !row.isExpanded }"
              type="button"
              :aria-label="row.isExpanded ? '折叠' : '展开'"
              @click.stop="toggleNode(row)"
              v-html="icons.chevron"
            ></button>
            <span v-else class="yq-tree-toggle-placeholder"></span>
            <a
              v-if="row.node.link"
              class="yq-tree-link"
              :class="{ selected: row.isActive }"
              :href="toHref(row.node.link)"
              :title="row.node.title"
            >{{ row.node.title }}</a>
            <button
              v-else
              class="yq-tree-link yq-tree-link-btn"
              :class="{ selected: row.isActive }"
              type="button"
              :title="row.node.title"
              @click="toggleNode(row)"
            >{{ row.node.title }}</button>
          </div>
        </template>
      </template>
      <template v-else>
        <div class="yq-catalog-title">知识库</div>
        <a
          v-for="book in manifest?.books || []"
          :key="book.name"
          class="yq-book-item"
          :href="toHref(book.link)"
          :title="book.title"
        >
          <span class="yq-book-item-icon" v-html="icons.book"></span>
          <span class="yq-book-item-title">{{ book.title }}</span>
          <span v-if="book.docCount" class="yq-book-item-count">{{ book.docCount }}</span>
        </a>
        <div v-if="manifestError" class="yq-catalog-empty">目录数据未生成，请重启服务</div>
      </template>
    </div>
  </div>
</template>

<style scoped>
.yq-sidebar {
  display: flex;
  flex-direction: column;
  height: 100%;
  min-height: 0;
  background: var(--yq-bg);
  color: var(--yq-text);
  font-family: "Chinese Quote", -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", "Helvetica Neue", Helvetica, Arial, sans-serif;
}
.yq-side-head {
  position: relative;
  flex: none;
  margin: 0 10px;
  padding: 8px 0 12px;
  border-bottom: 1px solid var(--yq-border);
}
.yq-book-row {
  display: flex;
  align-items: center;
  height: 36px;
}
.yq-book-btn {
  display: flex;
  flex: 1;
  align-items: center;
  min-width: 0;
  height: 36px;
  padding: 0 10px 0 0;
  border: none;
  border-radius: 6px;
  background: transparent;
  color: var(--yq-text);
  font-family: inherit;
  font-size: 16px;
  font-weight: 700;
  line-height: 22px;
  text-align: left;
  text-decoration: none;
  cursor: pointer;
}
.yq-book-icon {
  display: inline-flex;
  flex: none;
  align-items: center;
  justify-content: center;
  width: 20px;
  height: 20px;
  margin: 0 10px 0 4px;
  color: var(--yq-text-body);
}
.yq-team-icon {
  color: var(--yq-text-body);
}
.yq-book-title {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.yq-book-chevron {
  display: inline-flex;
  flex: none;
  align-items: center;
  margin-left: 4px;
  color: var(--yq-text-caption);
}
.yq-icon-btn {
  display: inline-flex;
  flex: none;
  align-items: center;
  justify-content: center;
  width: 28px;
  height: 28px;
  padding: 0;
  border: none;
  border-radius: 6px;
  background: transparent;
  color: var(--yq-text-body);
  cursor: pointer;
}
.yq-icon-btn:hover {
  background: var(--yq-hover);
}
.yq-book-menu {
  position: absolute;
  top: 40px;
  left: 0;
  z-index: 40;
  width: 240px;
  max-height: 340px;
  overflow-y: auto;
  padding: 6px;
  border: 1px solid var(--yq-border-strong);
  border-radius: 8px;
  background: var(--yq-bg);
  box-shadow: 0 8px 24px rgba(0, 0, 0, 0.14);
}
.yq-book-menu-item {
  display: flex;
  align-items: center;
  gap: 8px;
  height: 34px;
  padding: 0 8px;
  border-radius: 6px;
  color: var(--yq-text);
  font-size: 14px;
  text-decoration: none;
}
.yq-book-menu-item:hover,
.yq-book-menu-item.active {
  background: var(--yq-hover);
}
.yq-book-menu-item.active {
  font-weight: 600;
}
.yq-book-menu-icon {
  display: inline-flex;
  flex: none;
  align-items: center;
}
.yq-book-menu-team {
  color: var(--yq-text-body);
}
.yq-book-menu-name {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.yq-book-menu-count {
  flex: none;
  color: var(--yq-text-caption);
  font-size: 12px;
}
.yq-search-row {
  display: flex;
  align-items: center;
  margin-top: 10px;
}
.yq-search-box {
  display: flex;
  flex: 1;
  align-items: center;
  gap: 6px;
  min-width: 0;
  height: 32px;
  padding: 5px 8px;
  border: none;
  border-radius: 8px;
  background: var(--yq-search-bg);
  color: var(--yq-text-caption);
  font-family: inherit;
  font-size: 14px;
  line-height: 22px;
  text-align: left;
  cursor: pointer;
}
.yq-search-box:hover {
  background: var(--yq-hover);
}
.yq-search-icon {
  display: inline-flex;
  flex: none;
  align-items: center;
}
.yq-search-text {
  flex: 1;
}
.yq-search-kbd {
  flex: none;
  color: var(--yq-text-caption);
  font-size: 12px;
  opacity: 0.9;
}
.yq-plus-btn {
  display: inline-flex;
  flex: none;
  align-items: center;
  justify-content: center;
  width: 32px;
  height: 32px;
  margin-left: 12px;
  border: 1px solid var(--yq-border-strong);
  border-radius: 8px;
  color: var(--yq-text-body);
  text-decoration: none;
}
.yq-plus-btn:hover {
  background: var(--yq-hover);
}
.yq-side-nav {
  flex: none;
  padding: 0 8px;
  margin-top: 10px;
}
.yq-nav-row {
  display: flex;
  align-items: center;
  gap: 10px;
  height: 32px;
  padding: 5px 8px;
  border-radius: 6px;
  color: var(--yq-text);
  font-size: 14px;
  line-height: 22px;
  text-decoration: none;
}
.yq-nav-row:hover {
  background: var(--yq-hover);
}
.yq-nav-row.active {
  font-weight: 600;
}
.yq-nav-icon {
  display: inline-flex;
  flex: none;
  align-items: center;
  color: var(--yq-text-body);
}
.yq-catalog {
  flex: 1;
  min-height: 0;
  overflow-x: hidden;
  overflow-y: auto;
  padding: 4px 10px 24px;
  scrollbar-width: thin;
  scrollbar-color: var(--yq-border-strong) transparent;
}
.yq-catalog::-webkit-scrollbar {
  width: 6px;
}
.yq-catalog::-webkit-scrollbar-thumb {
  border-radius: 3px;
  background: var(--yq-border-strong);
}
.yq-catalog-title {
  padding: 8px 8px 4px;
  color: var(--yq-text-caption);
  font-size: 12px;
}
.yq-catalog-empty {
  padding: 20px 8px;
  color: var(--yq-text-caption);
  font-size: 13px;
  text-align: center;
}
.yq-tree-row {
  display: flex;
  align-items: center;
  height: 34px;
  margin: 1px 0;
  padding-right: 6px;
  border-radius: 6px;
}
.yq-tree-row:hover {
  background: var(--yq-hover);
}
.yq-tree-row.active {
  background: var(--yq-selected);
}
.yq-tree-toggle {
  display: inline-flex;
  flex: none;
  align-items: center;
  justify-content: center;
  width: 24px;
  height: 24px;
  margin-right: 4px;
  padding: 0;
  border: none;
  border-radius: 6px;
  background: transparent;
  color: var(--yq-text-body);
  cursor: pointer;
  transition: transform 0.2s;
}
.yq-tree-toggle:hover {
  background: var(--yq-border-strong);
}
.yq-tree-toggle.collapsed {
  transform: rotate(-90deg);
}
.yq-tree-toggle-placeholder {
  flex: none;
  width: 24px;
  height: 24px;
  margin-right: 4px;
}
.yq-tree-link {
  display: block;
  flex: 1;
  min-width: 0;
  height: 34px;
  padding: 0;
  overflow: hidden;
  border: none;
  background: transparent;
  color: var(--yq-text);
  font-family: "Chinese Quote", "Segoe UI", "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", "Helvetica Neue", Helvetica, Arial, sans-serif;
  font-size: 14px;
  font-weight: 400;
  line-height: 34px;
  text-align: left;
  text-decoration: none;
  text-overflow: ellipsis;
  white-space: nowrap;
  cursor: pointer;
}
.yq-tree-link.selected {
  font-weight: 700;
}
.yq-tree-link-btn {
  cursor: pointer;
}
.yq-book-item {
  display: flex;
  align-items: center;
  gap: 8px;
  height: 34px;
  margin: 1px 0;
  padding: 0 8px;
  border-radius: 6px;
  color: var(--yq-text);
  font-size: 14px;
  text-decoration: none;
}
.yq-book-item:hover {
  background: var(--yq-hover);
}
.yq-book-item-icon {
  display: inline-flex;
  flex: none;
  align-items: center;
}
.yq-book-item-title {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.yq-book-item-count {
  flex: none;
  color: var(--yq-text-caption);
  font-size: 12px;
}
</style>
