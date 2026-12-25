<script setup>
import { ref, watch, onMounted, onBeforeUnmount, nextTick } from 'vue'
import { onContentUpdated } from 'vitepress'
import { outlineVisible, hasOutline } from './outlineState'

const headings = ref([])
const activeId = ref('')
let ticking = false

function isSheetHeading(el) {
  const next = el.nextElementSibling
  if (!next || next.tagName !== 'TABLE') return false
  const ths = Array.from(next.querySelectorAll('thead tr th'))
  if (ths.length < 2) return false
  if ((ths[0].textContent || '').trim() !== '') return false
  if (!/^[A-Z]{1,2}$/.test((ths[1].textContent || '').trim())) return false
  const firstCell = next.querySelector('tbody tr td')
  return !!(firstCell && /^\d+$/.test((firstCell.textContent || '').trim()))
}

function extractHeadings() {
  const root = document.querySelector('.vp-doc')
  if (!root) {
    headings.value = []
    hasOutline.value = false
    return
  }
  const nodes = Array.from(root.querySelectorAll('h2, h3, h4, h5, h6'))
  const items = []
  for (const el of nodes) {
    if (isSheetHeading(el)) continue
    const id = el.id || ''
    if (!id) continue
    const clone = el.cloneNode(true)
    clone.querySelectorAll('.header-anchor').forEach(anchor => anchor.remove())
    const text = (clone.textContent || '').replace(/\u200b/g, '').trim()
    if (!text) continue
    items.push({ id, text, level: Number(el.tagName.slice(1)) })
  }
  const minLevel = items.length ? Math.min(...items.map(item => item.level)) : 0
  headings.value = items.map((item, index) => ({
    ...item,
    index,
    depth: item.level - minLevel,
  }))
  hasOutline.value = headings.value.length > 0
  updateActive()
}

function updateActive() {
  const items = headings.value
  if (!items.length) {
    activeId.value = ''
    return
  }
  const navHeight = parseInt(getComputedStyle(document.documentElement).getPropertyValue('--vp-nav-height'), 10) || 56
  const threshold = navHeight + 48
  let current = items[0].id
  for (const item of items) {
    const el = document.getElementById(item.id)
    if (!el) continue
    if (el.getBoundingClientRect().top <= threshold) {
      current = item.id
    } else {
      break
    }
  }
  if (window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 4) {
    current = items[items.length - 1].id
  }
  activeId.value = current
}

function onScroll() {
  if (ticking) return
  ticking = true
  requestAnimationFrame(() => {
    ticking = false
    updateActive()
  })
}

function scrollToHeading(item, event) {
  if (event && (event.ctrlKey || event.metaKey || event.shiftKey)) return
  if (event) event.preventDefault()
  const el = document.getElementById(item.id)
  if (el) {
    el.scrollIntoView({ behavior: 'smooth', block: 'start' })
  }
  activeId.value = item.id
  try {
    history.replaceState(null, '', `#${item.id}`)
  } catch {
    // ignore history errors
  }
}

function syncHtmlClasses() {
  const html = document.documentElement
  html.classList.toggle('yq-outline-hidden', !outlineVisible.value)
  html.classList.toggle('yq-no-outline', !hasOutline.value)
}

watch([outlineVisible, hasOutline], syncHtmlClasses)
watch(outlineVisible, (visible) => {
  try {
    localStorage.setItem('yq-outline-visible', visible ? '1' : '0')
  } catch {
    // ignore storage errors
  }
})

onContentUpdated(() => {
  nextTick(() => {
    extractHeadings()
    setTimeout(extractHeadings, 80)
  })
})

onMounted(() => {
  try {
    outlineVisible.value = localStorage.getItem('yq-outline-visible') !== '0'
  } catch {
    outlineVisible.value = true
  }
  window.addEventListener('scroll', onScroll, { passive: true })
  window.addEventListener('resize', onScroll, { passive: true })
  nextTick(extractHeadings)
  syncHtmlClasses()
})

onBeforeUnmount(() => {
  window.removeEventListener('scroll', onScroll)
  window.removeEventListener('resize', onScroll)
  document.documentElement.classList.remove('yq-outline-hidden', 'yq-no-outline')
})
</script>

<template>
  <aside v-if="headings.length && outlineVisible" class="yq-outline" aria-label="大纲">
    <div class="yq-outline-head">
      <span class="yq-outline-title">大纲</span>
      <button
        class="yq-outline-pin"
        type="button"
        title="隐藏大纲"
        aria-label="隐藏大纲"
        @click="outlineVisible = false"
      >
        <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">
          <path d="M4 6h16M4 12h10M4 18h7"></path>
          <path d="m17 13 3 3-3 3"></path>
        </svg>
      </button>
    </div>
    <div class="yq-outline-inner">
      <div class="yq-outline-content">
        <div
          v-for="item in headings"
          :key="item.id"
          class="yq-outline-item"
          :class="{ selected: item.id === activeId }"
          :style="{ paddingLeft: `${25 + item.depth * 17}px` }"
        >
          <button
            class="yq-outline-link"
            type="button"
            :title="item.text"
            @click="scrollToHeading(item, $event)"
          >
            {{ item.text }}
          </button>
        </div>
      </div>
    </div>
  </aside>
</template>

<style scoped>
.yq-outline {
  display: flex;
  flex-direction: column;
  min-height: 400px;
  max-height: calc(100vh - var(--vp-nav-height) - 48px);
  color: var(--yq-text);
  font-family: "Chinese Quote", "Segoe UI", "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", "Helvetica Neue", Helvetica, Arial, sans-serif;
}
.yq-outline-head {
  display: flex;
  flex: none;
  align-items: center;
  height: 30px;
  margin-bottom: 12px;
  padding: 8px 0 0 28px;
}
.yq-outline-title {
  margin-right: 8px;
  color: var(--yq-text);
  font-size: 14px;
  font-weight: 700;
  line-height: 22px;
}
.yq-outline-pin {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 24px;
  height: 24px;
  padding: 0;
  border: none;
  border-radius: 6px;
  background: transparent;
  color: var(--yq-text-body);
  cursor: pointer;
}
.yq-outline-pin:hover {
  background: var(--yq-hover);
  color: var(--yq-text);
}
.yq-outline-inner {
  flex: 1;
  min-height: 0;
  overflow-x: hidden;
  overflow-y: auto;
  scrollbar-width: thin;
  scrollbar-color: var(--yq-border-strong) transparent;
}
.yq-outline-content {
  position: relative;
  z-index: 2;
}
.yq-outline-content::after {
  content: " ";
  position: absolute;
  top: 0;
  left: 0;
  z-index: -1;
  width: 2px;
  height: 100%;
  background: var(--yq-border-strong);
}
.yq-outline-item {
  height: 22px;
  margin-bottom: 6px;
  padding-right: 20px;
  overflow: hidden;
  border-left: 2px solid transparent;
  color: var(--yq-text-body);
  font-size: 14px;
  line-height: 22px;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.yq-outline-item:last-child {
  margin-bottom: 0;
}
.yq-outline-link {
  display: block;
  width: 100%;
  height: 22px;
  padding: 0;
  overflow: hidden;
  border: none;
  background: transparent;
  color: inherit;
  font: inherit;
  line-height: 22px;
  text-align: left;
  text-decoration: none;
  text-overflow: ellipsis;
  white-space: nowrap;
  cursor: pointer;
}
.yq-outline-item:hover {
  color: var(--yq-text);
  font-weight: 700;
}
.yq-outline-item.selected {
  border-left-color: var(--yq-text);
  color: var(--yq-text);
  font-weight: 700;
}
</style>
