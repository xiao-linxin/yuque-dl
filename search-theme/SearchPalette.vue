<script setup>
import { ref, computed, watch, onMounted, onBeforeUnmount, nextTick } from 'vue'
import { useData, useRouter, useRoute, withBase } from 'vitepress'

const { site } = useData()
const router = useRouter()
const route = useRoute()

const isOpen = ref(false)
const query = ref('')
const scope = ref('')
const scopeTouched = ref(false)
const scopeOpen = ref(false)
const loading = ref(false)
const results = ref([])
const totalCount = ref(0)
const searchHint = ref('')
const activeIndex = ref(0)
const quickNav = ref(null)
const quickNavError = ref('')
const searchAvailable = ref(false)
const inputRef = ref(null)
const bodyRef = ref(null)

let quickNavPromise = null
let pagefindPromise = null
let debounceTimer = null
let searchSeq = 0

const CJK_CHAR_RE = /[\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff]/
const WORD_CHAR_RE = /[A-Za-z0-9_]/

const books = computed(() => quickNav.value?.books || [])
const recent = computed(() => quickNav.value?.recent || [])
const indexedBooks = computed(() => books.value.filter(book => book.indexed))
const rootTitle = computed(() => quickNav.value?.rootName || site.value.title || '搜索')
const scopeBook = computed(() => scope.value ? books.value.find(item => item.name === scope.value) || null : null)
const scopeBookTitle = computed(() => scopeBook.value?.title || scope.value)
const scopedRecent = computed(() => {
  if (!scope.value) return []
  return quickNav.value?.recentByBook?.[scope.value] || []
})
const scopeTitle = computed(() => {
  if (!scope.value) return rootTitle.value
  const book = scopeBook.value
  return book ? `${rootTitle.value} / ${book.title}` : rootTitle.value
})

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
const currentPageBook = computed(() => {
  if (!quickNav.value || quickNav.value.mode === 'single') return null
  const path = currentPath.value
  let matched = null
  let matchedLen = -1
  for (const book of books.value) {
    if (!book.link || book.link === '/') continue
    const bookPath = normalizePath(book.link)
    if ((path === bookPath || path.startsWith(bookPath + '/')) && bookPath.length > matchedLen) {
      matched = book
      matchedLen = bookPath.length
    }
  }
  return matched
})

const isCommandMode = computed(() => query.value.trimStart().startsWith('>'))
const noResultMessage = computed(() => {
  const raw = query.value.trim()
  if (!raw) return ''
  if (scope.value && scopeBook.value && !scopeBook.value.indexed) {
    return `「${scopeBook.value.title}」尚未构建搜索索引`
  }
  if (raw.length === 1 && CJK_CHAR_RE.test(raw)) {
    return '单个汉字暂不支持全文检索，请输入至少两个汉字'
  }
  return `未找到与 “${raw}” 相关的文档`
})

const icons = {
  search: '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="11" cy="11" r="7"></circle><path d="m20 20-3.5-3.5"></path></svg>',
  book: '<svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M4 5.5A2.5 2.5 0 0 1 6.5 3H20v15H6.5A2.5 2.5 0 0 0 4 20.5z"></path><path d="M4 5.5v15A2.5 2.5 0 0 1 6.5 18H20"></path><path d="M8 7h8"></path></svg>',
  team: '<svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="8" r="3.2"></circle><path d="M5 20a7 7 0 0 1 14 0"></path></svg>',
  doc: '<svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M6 3h8l4 4v14H6z"></path><path d="M14 3v4h4"></path><path d="M9 12h6M9 16h6"></path></svg>',
  home: '<svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="m3 10 9-7 9 7"></path><path d="M5 9v11h14V9"></path></svg>',
  theme: '<svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z"></path></svg>',
  link: '<svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M10 13a5 5 0 0 0 7.07 0l2.12-2.12a5 5 0 0 0-7.07-7.07L11 4.93"></path><path d="M14 11a5 5 0 0 0-7.07 0L4.81 13.12a5 5 0 0 0 7.07 7.07L13 19.07"></path></svg>',
}

const commands = [
  {
    id: 'home',
    title: '返回团队首页',
    keywords: 'home 首页 团队 知识库总览',
    icon: icons.home,
    run: () => openLink('/'),
  },
  {
    id: 'theme',
    title: '切换深色 / 浅色主题',
    keywords: 'theme dark light 主题 暗黑 深浅色',
    icon: icons.theme,
    run: () => toggleTheme(),
  },
  {
    id: 'copy',
    title: '复制当前页面链接',
    keywords: 'copy link 复制 链接 url',
    icon: icons.link,
    run: () => copyCurrentLink(),
  },
]

const filteredCommands = computed(() => {
  const raw = query.value.replace(/^>/, '').trim().toLowerCase()
  if (!raw) return commands
  const terms = raw.split(/\s+/).filter(Boolean)
  return commands.filter(cmd => {
    const haystack = `${cmd.title} ${cmd.keywords}`.toLowerCase()
    return terms.every(term => haystack.includes(term))
  })
})

const selectable = computed(() => {
  if (isCommandMode.value) {
    return filteredCommands.value.map(cmd => ({ type: 'command', cmd }))
  }
  if (!query.value.trim()) {
    const items = []
    if (scope.value) {
      items.push({ type: 'page', link: scopeBook.value?.link || '/' })
      items.push({ type: 'page', link: '/' })
      for (const doc of scopedRecent.value) {
        items.push({ type: 'recent', doc })
      }
      return items
    }
    items.push({ type: 'page', link: '/' })
    for (const book of books.value) {
      items.push({ type: 'book', book })
    }
    for (const doc of recent.value) {
      items.push({ type: 'recent', doc })
    }
    return items
  }
  return results.value.map(doc => ({ type: 'result', doc }))
})

const searchFooter = computed(() => {
  if (quickNavError.value) return quickNavError.value
  if (!quickNav.value) return '静态全文搜索'
  const indexed = quickNav.value.indexedBooks?.length || 0
  return `已索引 ${indexed} 个知识库 · ${quickNav.value.docCount || 0} 篇文档`
})

function assetUrl(path) {
  const base = (site.value.base || '/').replace(/\/+$/, '')
  return `${base}/_search/${path}`
}

function toHref(url) {
  if (!url) return '/'
  if (/^https?:\/\//i.test(url)) return url
  return withBase(url)
}

function openLink(url, event) {
  if (!url) return
  const href = toHref(url)
  const newWindow = event && (event.ctrlKey || event.metaKey || event.shiftKey)
  closePalette()
  if (/^https?:\/\//i.test(url) || newWindow) {
    window.open(href, '_blank', 'noopener,noreferrer')
    return
  }
  router.go(href)
}

function toggleTheme() {
  const isDark = document.documentElement.classList.contains('dark')
  const next = isDark ? 'light' : 'dark'
  document.documentElement.classList.toggle('dark', next === 'dark')
  try {
    localStorage.setItem('vitepress-theme-appearance', next)
  } catch {
    // ignore storage errors
  }
}

function copyCurrentLink() {
  try {
    navigator.clipboard?.writeText(location.href)
  } catch {
    // ignore clipboard errors
  }
}

function runCommand(cmd) {
  closePalette()
  cmd.run()
}

function applyDefaultScope() {
  const book = currentPageBook.value
  scope.value = book ? book.name : ''
  scopeTouched.value = false
}

function openPalette() {
  if (isOpen.value || !searchAvailable.value) return
  isOpen.value = true
  scopeOpen.value = false
  const navPromise = loadQuickNav()
  applyDefaultScope()
  if (navPromise && typeof navPromise.then === 'function') {
    navPromise.then(() => {
      if (isOpen.value && !scopeTouched.value) {
        applyDefaultScope()
      }
    })
  }
  nextTick(() => {
    inputRef.value?.focus()
  })
  if (query.value.trim()) {
    scheduleSearch(query.value)
  }
}

function closePalette() {
  isOpen.value = false
  scopeOpen.value = false
  scope.value = ''
  scopeTouched.value = false
  clearTimeout(debounceTimer)
  searchSeq++
  loading.value = false
  query.value = ''
  results.value = []
  totalCount.value = 0
  searchHint.value = ''
  activeIndex.value = 0
}

function loadQuickNav() {
  if (quickNav.value || quickNavPromise) return quickNavPromise
  quickNavPromise = fetch(assetUrl('quick-nav.json'))
    .then(res => {
      if (!res.ok) throw new Error(`HTTP ${res.status}`)
      return res.json()
    })
    .then(data => {
      quickNav.value = data
      quickNavError.value = ''
    })
    .catch(() => {
      quickNavError.value = '未找到搜索索引，请先运行 yuque-dl search-index'
      quickNavPromise = null
    })
  return quickNavPromise
}

function loadPagefind() {
  if (!pagefindPromise) {
    // 通过原生 import 加载 public 下的 Pagefind 模块，避免被 Vite 改写为 ?import 请求
    const nativeImport = new Function('url', 'return import(url)')
    const html = document.documentElement
    const prevLang = html?.lang
    pagefindPromise = (async () => {
      try {
        // 索引使用 en 分词器 + 自建中文 bigram；临时切到 en 避免浏览器按 zh 再分词
        if (html && /^zh/i.test(prevLang || '')) {
          html.lang = 'en-US'
        }
        return await nativeImport(assetUrl('pagefind/pagefind.js'))
      } finally {
        if (html && prevLang) {
          html.lang = prevLang
        }
      }
    })().catch(err => {
      pagefindPromise = null
      throw err
    })
  }
  return pagefindPromise
}

function scheduleSearch(value) {
  clearTimeout(debounceTimer)
  searchSeq++
  const trimmed = String(value || '').trim()
  if (!trimmed || trimmed.startsWith('>')) {
    loading.value = false
    results.value = []
    totalCount.value = 0
    searchHint.value = ''
    return
  }
  loading.value = true
  debounceTimer = setTimeout(() => {
    runSearch(trimmed)
  }, 160)
}

// 与索引端一致的切词规则：中文相邻二元(bigram)，英文/数字按词
function scanQuery(raw) {
  const exact = []
  const relaxed = []
  let i = 0
  while (i < raw.length) {
    const ch = raw[i]
    if (CJK_CHAR_RE.test(ch)) {
      let j = i + 1
      while (j < raw.length && CJK_CHAR_RE.test(raw[j])) j++
      const run = raw.slice(i, j)
      if (run.length === 1) {
        exact.push(run)
        relaxed.push(run)
      } else {
        for (let k = 0; k < run.length - 1; k++) {
          exact.push(run.slice(k, k + 2))
        }
        for (let k = 0; k + 1 < run.length; k += 2) {
          relaxed.push(run.slice(k, k + 2))
        }
      }
      i = j
    } else if (WORD_CHAR_RE.test(ch)) {
      let j = i + 1
      while (j < raw.length && WORD_CHAR_RE.test(raw[j])) j++
      const word = raw.slice(i, j).toLowerCase()
      exact.push(word)
      relaxed.push(word)
      i = j
    } else {
      i++
    }
  }
  return {
    exact: [...new Set(exact)],
    relaxed: [...new Set(relaxed)],
  }
}

async function runSearch(trimmed) {
  const seq = ++searchSeq
  loading.value = true
  searchHint.value = ''
  try {
    const pagefind = await loadPagefind()
    const options = scope.value ? { filters: { book: scope.value } } : undefined
    const plan = scanQuery(trimmed)
    const exactQuery = plan.exact.join(' ')
    if (!exactQuery) {
      if (seq === searchSeq) {
        results.value = []
        totalCount.value = 0
        loading.value = false
      }
      return
    }
    let search = await pagefind.search(exactQuery, options)
    let usedRelaxed = false
    if ((!search.results || search.results.length === 0) && plan.relaxed.length) {
      const relaxedQuery = plan.relaxed.join(' ')
      if (relaxedQuery && relaxedQuery !== exactQuery) {
        const relaxedSearch = await pagefind.search(relaxedQuery, options)
        if (relaxedSearch.results?.length) {
          search = relaxedSearch
          usedRelaxed = true
        }
      }
    }
    if (seq !== searchSeq) return
    const total = search.results?.length || 0
    const top = (search.results || []).slice(0, 20)
    const rawResults = await Promise.all(top.map(item => item.data()))
    if (seq !== searchSeq) return
    const highlightTerms = usedRelaxed
      ? plan.relaxed
      : trimmed.split(/\s+/).filter(Boolean)
    const mapped = await Promise.all(rawResults.map(async (data) => {
      const url = data.raw_url || data.url
      const item = {
        url,
        title: data.meta?.title || url,
        book: data.meta?.book || '',
        group: data.meta?.group || '',
        updated: data.meta?.updated || '',
        docId: data.meta?.docId || '',
        excerptHtml: '',
      }
      let text = ''
      if (item.docId) {
        try {
          const res = await fetch(assetUrl(`text/${item.docId}.txt`))
          if (res.ok) text = await res.text()
        } catch {
          // ignore text fetch error
        }
      }
      item.excerptHtml = text
        ? buildSnippetHtml(text, highlightTerms)
        : sanitizeExcerptHtml(data.excerpt || '')
      return item
    }))
    if (seq !== searchSeq) return
    mapped.sort((a, b) => titleScore(b.title, trimmed) - titleScore(a.title, trimmed))
    results.value = mapped
    totalCount.value = total
    searchHint.value = usedRelaxed ? '已按关键词拆分匹配' : ''
  } catch (err) {
    if (seq === searchSeq) {
      results.value = []
      totalCount.value = 0
      searchHint.value = ''
      quickNavError.value = '搜索索引加载失败，请确认已构建索引'
    }
    console.error('[yuque-dl-search]', err)
  } finally {
    if (seq === searchSeq) {
      loading.value = false
    }
  }
}

function buildSnippetHtml(text, terms) {
  const clean = String(text || '').replace(/\s+/g, ' ').trim()
  if (!clean) return ''
  const lower = clean.toLowerCase()
  const normalizedTerms = [...new Set((terms || []).map(t => String(t).toLowerCase()).filter(Boolean))]
    .sort((a, b) => b.length - a.length)
  let pos = -1
  for (const term of normalizedTerms) {
    const idx = lower.indexOf(term)
    if (idx !== -1 && (pos === -1 || idx < pos)) pos = idx
  }
  let start = 0
  let end = Math.min(clean.length, 180)
  if (pos !== -1) {
    start = Math.max(0, pos - 60)
    end = Math.min(clean.length, pos + 180)
  }
  let snippet = clean.slice(start, end)
  if (start > 0) snippet = '…' + snippet
  if (end < clean.length) snippet += '…'
  return highlightTermsHtml(snippet, normalizedTerms)
}

function titleScore(title, q) {
  const t = String(title || '').toLowerCase()
  const ql = String(q || '').toLowerCase()
  if (!ql) return 0
  if (t === ql) return 100
  if (t.startsWith(ql)) return 80
  if (t.includes(ql)) return 60
  let score = 0
  for (const term of ql.split(/\s+/).filter(Boolean)) {
    if (term && t.includes(term)) score += 20
  }
  return score
}

function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}

function escapeRegExp(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

function getQueryTerms(value) {
  const raw = String(value || '').replace(/^>/, '').trim()
  if (!raw) return []
  const terms = new Set(raw.split(/\s+/).filter(Boolean))
  return [...terms].sort((a, b) => b.length - a.length)
}

function highlightText(text, value) {
  return highlightTermsHtml(text, getQueryTerms(value))
}

function highlightTermsHtml(text, terms) {
  const safe = escapeHtml(text)
  const list = [...new Set((terms || []).map(t => String(t)).filter(Boolean))]
    .sort((a, b) => b.length - a.length)
  if (!list.length) return safe
  const pattern = list.map(term => escapeRegExp(escapeHtml(term))).join('|')
  if (!pattern) return safe
  const re = new RegExp(`(${pattern})`, 'gi')
  return safe.replace(re, '<em class="ydl-hl">$1</em>')
}

function sanitizeExcerptHtml(html) {
  if (typeof DOMParser === 'undefined') {
    return highlightText(String(html || '').replace(/<[^>]+>/g, ''), query.value)
  }
  const doc = new DOMParser().parseFromString(`<div>${html}</div>`, 'text/html')
  const root = doc.body.firstElementChild
  if (!root) return ''
  const walk = (node) => {
    let out = ''
    for (const child of node.childNodes) {
      if (child.nodeType === 3) {
        out += escapeHtml(child.textContent || '')
      } else if (child.nodeType === 1) {
        const tag = child.tagName.toLowerCase()
        const inner = walk(child)
        out += tag === 'mark' ? `<mark>${inner}</mark>` : inner
      }
    }
    return out
  }
  return walk(root)
}

function selectScope(name) {
  scope.value = name
  scopeTouched.value = true
  scopeOpen.value = false
  nextTick(() => {
    inputRef.value?.focus()
  })
  if (query.value.trim() && !isCommandMode.value) {
    scheduleSearch(query.value)
  }
}

function toggleScope() {
  scopeOpen.value = !scopeOpen.value
}

function onRootCrumbClick() {
  if (scope.value) {
    selectScope('')
  } else {
    toggleScope()
  }
}

function moveActive(delta) {
  const total = selectable.value.length
  if (!total) return
  activeIndex.value = (activeIndex.value + delta + total) % total
}

function activateActive(event) {
  const item = selectable.value[activeIndex.value]
  if (!item) return
  if (item.type === 'command') {
    runCommand(item.cmd)
  } else if (item.type === 'page') {
    openLink(item.link, event)
  } else if (item.type === 'book') {
    openLink(item.book.link, event)
  } else if (item.type === 'recent') {
    openLink(item.doc.link, event)
  } else if (item.type === 'result') {
    openLink(item.doc.url, event)
  }
}

function onInputKeydown(event) {
  if (event.isComposing) return
  if (event.key === 'Backspace' && query.value === '' && scope.value) {
    event.preventDefault()
    scope.value = ''
    scopeTouched.value = true
    scopeOpen.value = false
    return
  }
  if (event.key === 'ArrowDown') {
    event.preventDefault()
    moveActive(1)
  } else if (event.key === 'ArrowUp') {
    event.preventDefault()
    moveActive(-1)
  } else if (event.key === 'Enter') {
    event.preventDefault()
    activateActive(event)
  } else if (event.key === 'Escape') {
    event.preventDefault()
    if (scopeOpen.value) {
      scopeOpen.value = false
    } else {
      closePalette()
    }
  }
}

function onGlobalKeydown(event) {
  const key = event.key?.toLowerCase()
  if ((event.metaKey || event.ctrlKey) && (key === 'j' || key === 'k')) {
    event.preventDefault()
    if (isOpen.value) {
      closePalette()
    } else {
      openPalette()
    }
    return
  }
  if (event.key === 'Escape' && isOpen.value) {
    event.preventDefault()
    closePalette()
    return
  }
  if (event.key === '/' && !isOpen.value) {
    const target = event.target
    const tag = target?.tagName?.toLowerCase()
    if (tag === 'input' || tag === 'textarea' || target?.isContentEditable) return
    event.preventDefault()
    openPalette()
  }
}
watch([query, scope], ([value]) => {
  activeIndex.value = 0
  if (isCommandMode.value) {
    loading.value = false
    results.value = []
    totalCount.value = 0
    clearTimeout(debounceTimer)
    return
  }
  scheduleSearch(value)
})

watch(activeIndex, () => {
  nextTick(() => {
    bodyRef.value?.querySelector('.active')?.scrollIntoView({ block: 'nearest' })
  })
})

function onOpenSearchEvent() {
  openPalette()
}

onMounted(async () => {
  window.addEventListener('keydown', onGlobalKeydown)
  window.addEventListener('ydl-open-search', onOpenSearchEvent)
  try {
    const res = await fetch(assetUrl('manifest.json'))
    if (res.ok) searchAvailable.value = true
  } catch {
    // no search index built yet
  }
})

onBeforeUnmount(() => {
  window.removeEventListener('keydown', onGlobalKeydown)
  window.removeEventListener('ydl-open-search', onOpenSearchEvent)
  clearTimeout(debounceTimer)
})
</script>

<template>
  <button v-if="searchAvailable" class="ydl-search-trigger" type="button" aria-label="搜索文档 (Ctrl+J)" @click="openPalette">
    <span class="ydl-search-trigger-icon" v-html="icons.search"></span>
    <span class="ydl-search-trigger-text">搜索</span>
    <kbd class="ydl-kbd">Ctrl J</kbd>
  </button>

  <Teleport to="body">
    <Transition name="ydl-fade">
      <div v-if="isOpen" class="ydl-search-overlay" @mousedown.self="closePalette">
        <div class="ydl-search-modal" role="dialog" aria-modal="true" aria-label="站内搜索">
          <div class="ydl-search-head">
            <span class="ydl-search-head-icon" v-html="icons.search"></span>
            <div class="ydl-scope-wrap">
              <div class="ydl-breadcrumb">
                <button class="ydl-crumb-btn" type="button" title="切换搜索范围" @click.stop="onRootCrumbClick">
                  {{ rootTitle }}
                </button>
                <span class="ydl-crumb-sep">/</span>
                <template v-if="scope">
                  <button class="ydl-crumb-btn" type="button" title="切换知识库" @click.stop="toggleScope">
                    {{ scopeBookTitle }}
                  </button>
                  <span class="ydl-crumb-sep">/</span>
                </template>
              </div>
              <div v-if="scopeOpen" class="ydl-scope-menu" @mousedown.stop>
                <button
                  class="ydl-scope-item"
                  :class="{ active: scope === '' }"
                  type="button"
                  @click="selectScope('')"
                >
                  <span>{{ rootTitle }}（团队）</span>
                  <span class="ydl-scope-item-extra">全部知识库</span>
                </button>
                <button
                  v-for="book in indexedBooks"
                  :key="book.name"
                  class="ydl-scope-item"
                  :class="{ active: scope === book.name }"
                  type="button"
                  @click="selectScope(book.name)"
                >
                  <span>{{ book.title }}</span>
                  <span class="ydl-scope-item-extra">{{ book.docCount }} 篇</span>
                </button>
                <div v-if="!indexedBooks.length" class="ydl-scope-empty">暂无已索引知识库</div>
              </div>
            </div>
            <input
              ref="inputRef"
              v-model="query"
              class="ydl-search-input"
              type="text"
              placeholder="搜索内容，或输入 > 唤醒更多"
              autocomplete="off"
              spellcheck="false"
              @keydown="onInputKeydown"
              @focus="scopeOpen = false"
            />
            <span v-if="loading" class="ydl-spinner" aria-hidden="true"></span>
            <button class="ydl-head-hint" type="button" title="切换搜索范围" @click.stop="toggleScope">↑↓ 切换内容</button>
          </div>

          <div ref="bodyRef" class="ydl-search-body">
            <template v-if="isCommandMode">
              <div class="ydl-section-title">命令</div>
              <button
                v-for="(cmd, idx) in filteredCommands"
                :key="cmd.id"
                class="ydl-row"
                :class="{ active: activeIndex === idx }"
                type="button"
                @mousemove="activeIndex = idx"
                @click="runCommand(cmd)"
              >
                <span class="ydl-row-icon" v-html="cmd.icon"></span>
                <span class="ydl-row-title">{{ cmd.title }}</span>
              </button>
              <div v-if="!filteredCommands.length" class="ydl-empty">没有匹配的命令</div>
            </template>

            <template v-else-if="!query.trim()">
              <template v-if="scope">
                <div class="ydl-section-title">页面</div>
                <a
                  class="ydl-row"
                  :class="{ active: activeIndex === 0 }"
                  :href="toHref(scopeBook?.link || '/')"
                  @mousemove="activeIndex = 0"
                  @click.prevent="openLink(scopeBook?.link || '/', $event)"
                >
                  <span class="ydl-row-icon" v-html="icons.home"></span>
                  <span class="ydl-row-title">知识库首页</span>
                  <span class="ydl-row-extra">{{ scopeBookTitle }}</span>
                </a>
                <a
                  class="ydl-row"
                  :class="{ active: activeIndex === 1 }"
                  :href="toHref('/')"
                  @mousemove="activeIndex = 1"
                  @click.prevent="openLink('/', $event)"
                >
                  <span class="ydl-row-icon" v-html="icons.team"></span>
                  <span class="ydl-row-title">{{ rootTitle }}</span>
                  <span class="ydl-row-extra">团队首页</span>
                </a>

                <template v-if="scopedRecent.length">
                  <div class="ydl-section-title">文档</div>
                  <a
                    v-for="(doc, idx) in scopedRecent"
                    :key="doc.link"
                    class="ydl-row ydl-row-recent"
                    :class="{ active: activeIndex === 2 + idx }"
                    :href="toHref(doc.link)"
                    @mousemove="activeIndex = 2 + idx"
                    @click.prevent="openLink(doc.link, $event)"
                  >
                    <span class="ydl-row-icon" v-html="icons.doc"></span>
                    <span class="ydl-row-title">{{ doc.title }}</span>
                    <span class="ydl-row-extra">{{ doc.updated }}</span>
                  </a>
                </template>
                <div v-else class="ydl-empty">
                  {{ scopeBook && !scopeBook.indexed ? '该知识库尚未构建搜索索引' : '暂无最近文档' }}
                </div>
              </template>

              <template v-else>
                <div class="ydl-section-title">页面</div>
                <a
                  class="ydl-row"
                  :class="{ active: activeIndex === 0 }"
                  :href="toHref('/')"
                  @mousemove="activeIndex = 0"
                  @click.prevent="openLink('/', $event)"
                >
                  <span class="ydl-row-icon" v-html="icons.home"></span>
                  <span class="ydl-row-title">知识库总览</span>
                  <span class="ydl-row-extra">{{ rootTitle }}</span>
                </a>

                <div class="ydl-section-title">知识库</div>
                <a
                  v-for="(book, idx) in books"
                  :key="book.name"
                  class="ydl-row"
                  :class="{ active: activeIndex === 1 + idx }"
                  :href="toHref(book.link)"
                  @mousemove="activeIndex = 1 + idx"
                  @click.prevent="openLink(book.link, $event)"
                >
                  <span class="ydl-row-icon" v-html="icons.book"></span>
                  <span class="ydl-row-title">{{ book.title }}</span>
                  <span class="ydl-row-extra" :class="{ muted: !book.indexed }">
                    {{ book.indexed ? `${book.docCount} 篇` : '未建索引' }}
                  </span>
                </a>

                <template v-if="recent.length">
                  <div class="ydl-section-title">最近更新</div>
                  <a
                    v-for="(doc, idx) in recent"
                    :key="doc.link"
                    class="ydl-row ydl-row-recent"
                    :class="{ active: activeIndex === 1 + books.length + idx }"
                    :href="toHref(doc.link)"
                    @mousemove="activeIndex = 1 + books.length + idx"
                    @click.prevent="openLink(doc.link, $event)"
                  >
                    <span class="ydl-row-icon" v-html="icons.doc"></span>
                    <span class="ydl-row-title">{{ doc.title }}</span>
                    <span class="ydl-row-extra">{{ doc.book }} · {{ doc.updated }}</span>
                  </a>
                </template>
              </template>
            </template>

            <template v-else>
              <div class="ydl-result-summary">
                <template v-if="loading">正在搜索 “{{ query.trim() }}”…</template>
                <template v-else>
                  在 {{ scopeTitle }} 搜索 “{{ query.trim() }}”，找到 {{ totalCount }} 条结果
                  <span v-if="searchHint">（{{ searchHint }}）</span>
                </template>
              </div>
              <template v-if="results.length">
                <a
                  v-for="(item, idx) in results"
                  :key="item.url"
                  class="ydl-result"
                  :class="{ active: activeIndex === idx }"
                  :href="toHref(item.url)"
                  @mousemove="activeIndex = idx"
                  @click.prevent="openLink(item.url, $event)"
                >
                  <div class="ydl-result-title">
                    <span class="ydl-result-icon" v-html="icons.doc"></span>
                    <span class="ydl-result-title-text" v-html="highlightText(item.title, query)"></span>
                  </div>
                  <div class="ydl-result-excerpt" v-html="item.excerptHtml"></div>
                  <div class="ydl-result-meta">
                    <span>{{ item.book }}</span>
                    <span v-if="item.group"> · {{ item.group }}</span>
                    <span v-if="item.updated"> · {{ item.updated }}</span>
                  </div>
                </a>
              </template>
              <div v-else-if="!loading" class="ydl-empty">{{ noResultMessage }}</div>
            </template>
          </div>

          <div class="ydl-search-foot">
            <span><kbd class="ydl-kbd">↑</kbd><kbd class="ydl-kbd">↓</kbd> 选择</span>
            <span><kbd class="ydl-kbd">↵</kbd> 跳转</span>
            <span><kbd class="ydl-kbd">Esc</kbd> 关闭</span>
            <span class="ydl-foot-right">{{ searchFooter }}</span>
          </div>
        </div>
      </div>
    </Transition>
  </Teleport>
</template>

<style scoped>
.ydl-search-trigger {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  height: 32px;
  margin-left: 12px;
  padding: 0 10px;
  border: 1px solid var(--vp-c-divider);
  border-radius: 8px;
  background: var(--vp-c-bg-soft);
  color: var(--vp-c-text-2);
  font-size: 13px;
  line-height: 1;
  cursor: pointer;
  transition: border-color 0.2s, color 0.2s, background-color 0.2s;
}
.ydl-search-trigger:hover {
  border-color: var(--vp-c-brand-1);
  color: var(--vp-c-text-1);
}
.ydl-search-trigger-icon {
  display: inline-flex;
  align-items: center;
}
.ydl-kbd {
  display: inline-block;
  min-width: 18px;
  padding: 1px 5px;
  border: 1px solid var(--vp-c-divider);
  border-radius: 4px;
  background: var(--vp-c-bg);
  color: var(--vp-c-text-3);
  font-family: var(--vp-font-family-mono);
  font-size: 11px;
  line-height: 1.4;
  text-align: center;
}
.ydl-search-overlay {
  position: fixed;
  inset: 0;
  z-index: 2000;
  display: flex;
  align-items: flex-start;
  justify-content: center;
  padding: 11vh 16px 24px;
  background: rgba(0, 0, 0, 0.38);
  backdrop-filter: blur(2px);
}
.ydl-search-modal {
  display: flex;
  flex-direction: column;
  width: min(720px, 100%);
  max-height: 76vh;
  overflow: hidden;
  border: 1px solid var(--vp-c-divider);
  border-radius: 12px;
  background: var(--vp-c-bg);
  color: var(--vp-c-text-1);
  box-shadow: 0 16px 48px rgba(0, 0, 0, 0.24);
}
.ydl-search-head {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 12px 14px;
  border-bottom: 1px solid var(--vp-c-divider);
}
.ydl-search-head-icon {
  display: inline-flex;
  flex: none;
  align-items: center;
  color: var(--vp-c-text-3);
}
.ydl-scope-wrap {
  position: relative;
  flex: none;
}
.ydl-breadcrumb {
  display: flex;
  align-items: center;
  min-width: 0;
}
.ydl-crumb-btn {
  max-width: 180px;
  padding: 4px 4px;
  overflow: hidden;
  border: none;
  border-radius: 5px;
  background: transparent;
  color: var(--vp-c-text-2);
  font-size: 14px;
  line-height: 22px;
  text-overflow: ellipsis;
  white-space: nowrap;
  cursor: pointer;
}
.ydl-crumb-btn:hover {
  background: var(--vp-c-bg-soft);
  color: var(--vp-c-text-1);
}
.ydl-crumb-sep {
  flex: none;
  margin: 0 1px;
  color: var(--vp-c-text-3);
  font-size: 14px;
}
.ydl-scope-btn {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  max-width: 220px;
  padding: 4px 6px;
  border: none;
  border-radius: 6px;
  background: transparent;
  color: var(--vp-c-text-2);
  font-size: 14px;
  cursor: pointer;
}
.ydl-scope-btn:hover {
  background: var(--vp-c-bg-soft);
}
.ydl-scope-text {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.ydl-scope-sep {
  color: var(--vp-c-text-3);
}
.ydl-scope-menu {
  position: absolute;
  top: calc(100% + 6px);
  left: 0;
  z-index: 10;
  width: 260px;
  max-height: 320px;
  overflow-y: auto;
  padding: 6px;
  border: 1px solid var(--vp-c-divider);
  border-radius: 8px;
  background: var(--vp-c-bg);
  box-shadow: 0 8px 24px rgba(0, 0, 0, 0.18);
}
.ydl-scope-item {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  width: 100%;
  padding: 8px 10px;
  border: none;
  border-radius: 6px;
  background: transparent;
  color: var(--vp-c-text-1);
  font-size: 13px;
  text-align: left;
  cursor: pointer;
}
.ydl-scope-item:hover,
.ydl-scope-item.active {
  background: var(--vp-c-bg-soft);
}
.ydl-scope-item-extra {
  flex: none;
  color: var(--vp-c-text-3);
  font-size: 12px;
}
.ydl-scope-empty {
  padding: 8px 10px;
  color: var(--vp-c-text-3);
  font-size: 12px;
}
.ydl-search-input {
  flex: 1;
  min-width: 80px;
  height: 32px;
  padding: 0;
  border: none;
  outline: none;
  background: transparent;
  color: var(--vp-c-text-1);
  font-size: 16px;
  line-height: 32px;
}
.ydl-search-input::placeholder {
  color: var(--vp-c-text-3);
}
.ydl-head-hint {
  flex: none;
  padding: 1px 6px;
  border: 1px solid var(--vp-c-divider);
  border-radius: 4px;
  background: transparent;
  color: var(--vp-c-text-3);
  font-size: 11px;
  line-height: 1.6;
  white-space: nowrap;
  cursor: pointer;
}
.ydl-head-hint:hover {
  background: var(--vp-c-bg-soft);
  color: var(--vp-c-text-2);
}
.ydl-spinner {
  flex: none;
  width: 14px;
  height: 14px;
  border: 2px solid var(--vp-c-divider);
  border-top-color: var(--vp-c-brand-1);
  border-radius: 50%;
  animation: ydl-spin 0.8s linear infinite;
}
@keyframes ydl-spin {
  to { transform: rotate(360deg); }
}
.ydl-search-body {
  flex: 1;
  min-height: 140px;
  overflow-y: auto;
  padding: 6px 8px 10px;
}
.ydl-section-title {
  padding: 10px 10px 4px;
  color: var(--vp-c-text-3);
  font-size: 12px;
  line-height: 1.4;
}
.ydl-row {
  display: flex;
  align-items: center;
  gap: 10px;
  width: 100%;
  padding: 9px 10px;
  border: none;
  border-radius: 8px;
  background: transparent;
  color: var(--vp-c-text-1);
  font-size: 14px;
  line-height: 1.4;
  text-align: left;
  text-decoration: none;
  cursor: pointer;
}
.ydl-row:hover,
.ydl-row.active {
  background: var(--vp-c-bg-soft);
}
.ydl-row-icon {
  display: inline-flex;
  flex: none;
  align-items: center;
  color: var(--vp-c-brand-1);
}
.ydl-row-title {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.ydl-row-extra {
  flex: none;
  max-width: 45%;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  color: var(--vp-c-text-3);
  font-size: 12px;
}
.ydl-row-extra.muted {
  opacity: 0.65;
}
.ydl-row-recent .ydl-row-icon {
  color: var(--vp-c-text-3);
}
.ydl-result-summary {
  padding: 8px 10px 6px;
  color: var(--vp-c-text-3);
  font-size: 12px;
}
.ydl-result {
  display: flex;
  flex-direction: column;
  gap: 4px;
  padding: 10px 10px;
  border-radius: 8px;
  color: inherit;
  text-decoration: none;
  cursor: pointer;
}
.ydl-result:hover,
.ydl-result.active {
  background: var(--vp-c-bg-soft);
}
.ydl-result-title {
  display: flex;
  align-items: center;
  gap: 8px;
  color: var(--vp-c-text-1);
  font-size: 14px;
  font-weight: 600;
  line-height: 1.5;
}
.ydl-result-icon {
  display: inline-flex;
  flex: none;
  align-items: center;
  color: var(--vp-c-brand-1);
}
.ydl-result-title-text {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.ydl-result-excerpt {
  display: -webkit-box;
  overflow: hidden;
  color: var(--vp-c-text-2);
  font-size: 13px;
  line-height: 1.55;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 2;
}
.ydl-result-excerpt :deep(mark),
.ydl-result-title-text :deep(.ydl-hl),
.ydl-result-excerpt :deep(.ydl-hl) {
  padding: 0 1px;
  border-radius: 2px;
  background: rgba(250, 204, 21, 0.35);
  color: inherit;
  font-style: normal;
}
.ydl-result-meta {
  overflow: hidden;
  color: var(--vp-c-text-3);
  font-size: 12px;
  line-height: 1.4;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.ydl-empty {
  padding: 28px 12px;
  color: var(--vp-c-text-3);
  font-size: 13px;
  text-align: center;
}
.ydl-search-foot {
  display: flex;
  align-items: center;
  gap: 14px;
  padding: 8px 14px;
  border-top: 1px solid var(--vp-c-divider);
  color: var(--vp-c-text-3);
  font-size: 12px;
  line-height: 1.4;
}
.ydl-foot-right {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  text-align: right;
  white-space: nowrap;
}
.ydl-fade-enter-active,
.ydl-fade-leave-active {
  transition: opacity 0.15s ease;
}
.ydl-fade-enter-from,
.ydl-fade-leave-to {
  opacity: 0;
}
@media (max-width: 767px) {
  .ydl-search-trigger {
    margin-left: 6px;
    padding: 0 8px;
  }
  .ydl-search-trigger-text,
  .ydl-search-trigger .ydl-kbd {
    display: none;
  }
  .ydl-search-overlay {
    padding: 6vh 8px 12px;
  }
  .ydl-head-hint {
    display: none;
  }
  .ydl-scope-btn {
    max-width: 110px;
  }
}
</style>
