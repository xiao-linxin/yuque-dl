<script setup>
import { onMounted, onBeforeUnmount, nextTick } from 'vue'
import { onContentUpdated } from 'vitepress'

let timer = null

const TOOLBAR_HTML = `
  <button class="yq-sheet-tool" type="button" title="筛选"><svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M4 5h16l-6 7v6l-4 2v-8z"></path></svg></button>
  <button class="yq-sheet-tool" type="button" title="排序"><svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M8 5v14M8 19l-3-3M8 19l3-3M15 6h5M15 10h4M15 14h3M15 18h2"></path></svg></button>
  <button class="yq-sheet-tool" type="button" title="冻结"><svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><rect x="4" y="4" width="16" height="16" rx="2"></rect><path d="M4 10h16M10 4v16"></path></svg></button>
  <span class="yq-sheet-tool-sep"></span>
  <button class="yq-sheet-tool" type="button" title="填充颜色"><svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="m5 14 7-7 4 4-7 7H5z"></path><path d="M14 6l4 4"></path><path d="M19 17c1 1.4 1.5 2.2 1.5 3a1.5 1.5 0 0 1-3 0c0-.8.5-1.6 1.5-3z"></path></svg></button>
  <button class="yq-sheet-tool" type="button" title="边框"><svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><rect x="4" y="4" width="16" height="16" rx="1"></rect><path d="M4 10h16M10 4v16"></path></svg></button>
  <span class="yq-sheet-tool-sep"></span>
  <button class="yq-sheet-tool" type="button" title="更多"><svg viewBox="0 0 24 24" width="16" height="16" fill="currentColor"><circle cx="5" cy="12" r="1.7"></circle><circle cx="12" cy="12" r="1.7"></circle><circle cx="19" cy="12" r="1.7"></circle></svg></button>
`

const SHEET_LIST_ICON = '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"><path d="M4 6h16M4 12h16M4 18h16"></path></svg>'
const ZOOM_ICON = '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><circle cx="11" cy="11" r="6.5"></circle><path d="m19.5 19.5-4-4"></path></svg>'

function columnLetter(index) {
  let n = index + 1
  let result = ''
  while (n > 0) {
    const rem = (n - 1) % 26
    result = String.fromCharCode(65 + rem) + result
    n = Math.floor((n - 1) / 26)
  }
  return result
}

function isCellEmpty(td) {
  if (!td) return true
  if (td.querySelector('img, a, input, video')) return false
  return !(td.textContent || '').replace(/\u200b/g, '').trim()
}

function isSheetTable(table) {
  if (!table || table.tagName !== 'TABLE') return false
  const headerCells = Array.from(table.querySelectorAll('thead tr th'))
  if (headerCells.length < 2) return false
  if ((headerCells[0].textContent || '').trim() !== '') return false
  if (!/^[A-Z]{1,2}$/.test((headerCells[1].textContent || '').trim())) return false
  const firstRowCell = table.querySelector('tbody tr td')
  return !!(firstRowCell && /^\d+$/.test((firstRowCell.textContent || '').trim()))
}

function parseSheetTable(table, title) {
  const headerCells = Array.from(table.querySelectorAll('thead tr th'))
  const bodyRows = Array.from(table.querySelectorAll('tbody tr'))
  const colCount = Math.max(1, headerCells.length - 1)
  const rows = []
  const usedCols = new Set()

  for (const tr of bodyRows) {
    const tds = Array.from(tr.querySelectorAll('td'))
    if (!tds.length) continue
    const rowNumber = (tds[0].textContent || '').trim()
    const cells = []
    let anyValue = false
    for (let c = 0; c < colCount; c++) {
      const td = tds[c + 1]
      const empty = isCellEmpty(td)
      if (!empty) {
        usedCols.add(c)
        anyValue = true
      }
      cells.push({ html: td ? td.innerHTML : '', empty })
    }
    if (anyValue || rows.length === 0) {
      rows.push({ rowNumber, cells })
    }
  }

  const lastUsed = usedCols.size ? Math.max(...usedCols) : 0
  const usedList = []
  for (let c = 0; c <= lastUsed; c++) {
    if (usedCols.has(c)) usedList.push(c)
  }
  if (!usedList.length) usedList.push(0)

  const fillerCount = Math.max(2, 4 - usedList.length)
  const columns = usedList.map(c => ({ letter: columnLetter(c), sourceIndex: c, filler: false }))
  for (let i = 0; i < fillerCount; i++) {
    const colIndex = lastUsed + 1 + i
    columns.push({ letter: columnLetter(colIndex), sourceIndex: -1, filler: true })
  }

  return { title: title || 'Sheet1', rows, columns }
}

function createElement(tag, className, html) {
  const el = document.createElement(tag)
  if (className) el.className = className
  if (html != null) el.innerHTML = html
  return el
}

function buildViewer(sheets) {
  const viewer = createElement('div', 'yq-sheet-viewer')
  viewer.appendChild(createElement('div', 'yq-sheet-toolbar', `<div class="yq-sheet-toolbar-group">${TOOLBAR_HTML}</div>`))

  const panels = createElement('div', 'yq-sheet-panels')
  const tabs = []
  const state = []
  let activeSheet = 0

  sheets.forEach((sheet, sheetIndex) => {
    const panel = createElement('div', 'yq-sheet-panel')
    if (sheetIndex !== 0) panel.hidden = true
    const wrap = createElement('div', 'yq-sheet-grid-wrap')
    const table = createElement('table', 'yq-sheet-table')

    const thead = createElement('thead')
    const headTr = createElement('tr')
    headTr.appendChild(createElement('th', 'yq-sheet-corner'))
    sheet.columns.forEach((col, colIndex) => {
      const th = createElement('th', 'yq-sheet-colhead')
      th.dataset.col = String(colIndex)
      th.textContent = col.letter
      headTr.appendChild(th)
    })
    thead.appendChild(headTr)
    table.appendChild(thead)

    const tbody = createElement('tbody')
    sheet.rows.forEach((row, rowIndex) => {
      const tr = createElement('tr')
      const rowHead = createElement('td', 'yq-sheet-rowhead')
      rowHead.dataset.row = String(rowIndex)
      rowHead.textContent = row.rowNumber || String(rowIndex + 1)
      tr.appendChild(rowHead)
      sheet.columns.forEach((col, colIndex) => {
        const td = createElement('td', 'yq-sheet-cell')
        td.dataset.row = String(rowIndex)
        td.dataset.col = String(colIndex)
        if (col.sourceIndex >= 0) {
          const cell = row.cells[col.sourceIndex]
          if (cell && cell.html) td.innerHTML = cell.html
        }
        tr.appendChild(td)
      })
      tbody.appendChild(tr)
    })
    table.appendChild(tbody)
    wrap.appendChild(table)
    panel.appendChild(wrap)
    panels.appendChild(panel)

    const tab = { title: sheet.title, panel, table, wrap, colCount: sheet.columns.length }
    tabs.push(tab)
    state.push({ anchor: { r: 0, c: 0 }, focus: { r: 0, c: 0 }, selected: new Set() })
  })

  viewer.appendChild(panels)

  const footer = createElement('div', 'yq-sheet-footer')
  const footerIcon = createElement('span', 'yq-sheet-footer-icon', SHEET_LIST_ICON)
  const tabsEl = createElement('div', 'yq-sheet-tabs')
  const status = createElement('div', 'yq-sheet-status')
  const countEl = createElement('span', 'yq-sheet-count')
  countEl.textContent = '计数: 1'
  const zoomEl = createElement('span', 'yq-sheet-zoom', `${ZOOM_ICON}<span>100%</span>`)
  status.appendChild(countEl)
  status.appendChild(zoomEl)
  footer.appendChild(footerIcon)
  footer.appendChild(tabsEl)
  footer.appendChild(status)
  viewer.appendChild(footer)

  function updateCount() {
    const st = state[activeSheet]
    countEl.textContent = `计数: ${st.selected.size}`
  }

  function applySelection(sheetIndex) {
    const tab = tabs[sheetIndex]
    const st = state[sheetIndex]
    tab.table.querySelectorAll('.yq-sheet-cell.selected, .yq-sheet-colhead.selected, .yq-sheet-rowhead.selected, .yq-sheet-cell.active')
      .forEach(el => el.classList.remove('selected', 'active'))
    const selectedCols = new Set()
    const selectedRows = new Set()
    st.selected.forEach((key) => {
      const [r, c] = key.split(':').map(Number)
      selectedCols.add(c)
      selectedRows.add(r)
      const cell = tab.table.querySelector(`.yq-sheet-cell[data-row="${r}"][data-col="${c}"]`)
      if (cell) cell.classList.add('selected')
    })
    selectedCols.forEach((c) => {
      tab.table.querySelector(`.yq-sheet-colhead[data-col="${c}"]`)?.classList.add('selected')
    })
    selectedRows.forEach((r) => {
      tab.table.querySelector(`.yq-sheet-rowhead[data-row="${r}"]`)?.classList.add('selected')
    })
    const activeCell = tab.table.querySelector(`.yq-sheet-cell[data-row="${st.focus.r}"][data-col="${st.focus.c}"]`)
    if (activeCell) activeCell.classList.add('active')
  }

  function selectRange(sheetIndex, r, c, extend) {
    const st = state[sheetIndex]
    if (extend) {
      st.focus = { r, c }
    } else {
      st.anchor = { r, c }
      st.focus = { r, c }
    }
    const r1 = Math.min(st.anchor.r, st.focus.r)
    const r2 = Math.max(st.anchor.r, st.focus.r)
    const c1 = Math.min(st.anchor.c, st.focus.c)
    const c2 = Math.max(st.anchor.c, st.focus.c)
    st.selected = new Set()
    for (let rr = r1; rr <= r2; rr++) {
      for (let cc = c1; cc <= c2; cc++) {
        st.selected.add(`${rr}:${cc}`)
      }
    }
    applySelection(sheetIndex)
    updateCount()
  }

  function selectRow(sheetIndex, r, extend) {
    const tab = tabs[sheetIndex]
    const st = state[sheetIndex]
    if (extend) {
      st.focus = { r, c: tab.colCount - 1 }
    } else {
      st.anchor = { r, c: 0 }
      st.focus = { r, c: tab.colCount - 1 }
    }
    const r1 = Math.min(st.anchor.r, st.focus.r)
    const r2 = Math.max(st.anchor.r, st.focus.r)
    st.selected = new Set()
    for (let rr = r1; rr <= r2; rr++) {
      for (let cc = 0; cc < tab.colCount; cc++) {
        st.selected.add(`${rr}:${cc}`)
      }
    }
    applySelection(sheetIndex)
    updateCount()
  }

  function activateSheet(sheetIndex) {
    activeSheet = sheetIndex
    tabs.forEach((tab, idx) => {
      tab.panel.hidden = idx !== sheetIndex
    })
    tabsEl.querySelectorAll('.yq-sheet-tab').forEach((btn, idx) => {
      btn.classList.toggle('active', idx === sheetIndex)
    })
    if (state[sheetIndex].selected.size === 0) {
      selectRange(sheetIndex, 0, 0, false)
    } else {
      updateCount()
    }
  }

  tabs.forEach((tab, sheetIndex) => {
    const btn = createElement('button', 'yq-sheet-tab' + (sheetIndex === 0 ? ' active' : ''))
    btn.type = 'button'
    btn.textContent = tab.title
    btn.addEventListener('click', () => activateSheet(sheetIndex))
    tabsEl.appendChild(btn)

    tab.table.addEventListener('click', (event) => {
      const link = event.target.closest('a')
      if (link) return
      const cell = event.target.closest('.yq-sheet-cell')
      if (cell) {
        selectRange(sheetIndex, Number(cell.dataset.row), Number(cell.dataset.col), event.shiftKey)
        return
      }
      const rowHead = event.target.closest('.yq-sheet-rowhead')
      if (rowHead) {
        selectRow(sheetIndex, Number(rowHead.dataset.row), event.shiftKey)
      }
    })
  })

  if (state.length) {
    selectRange(0, 0, 0, false)
  }
  return viewer
}

function enhance() {
  const root = document.querySelector('.vp-doc')
  if (!root || root.querySelector('.yq-sheet-viewer')) return
  const headings = Array.from(root.querySelectorAll('h2, h3'))
  const sections = []
  for (const heading of headings) {
    if (heading.closest('.yq-sheet-viewer')) continue
    const table = heading.nextElementSibling
    if (table && table.tagName === 'TABLE' && isSheetTable(table)) {
      const title = (heading.textContent || '').replace(/\u200b/g, '').trim()
      sections.push({ heading, table, title })
    }
  }
  if (!sections.length) return
  const sheets = sections.map(section => parseSheetTable(section.table, section.title))
  const viewer = buildViewer(sheets)
  const anchor = sections[0].heading
  anchor.parentNode.insertBefore(viewer, anchor)
  for (const section of sections) {
    section.heading.remove()
    section.table.remove()
  }
  root.classList.add('yq-has-sheet')
}

function scheduleEnhance() {
  if (timer) clearTimeout(timer)
  timer = setTimeout(() => {
    timer = null
    try {
      enhance()
    } catch (err) {
      console.error('[yuque-dl-sheet]', err)
    }
  }, 40)
}

onContentUpdated(() => {
  nextTick(scheduleEnhance)
})

onMounted(() => {
  nextTick(scheduleEnhance)
})

onBeforeUnmount(() => {
  if (timer) clearTimeout(timer)
})
</script>

<template>
  <span class="yq-sheet-enhancer" hidden></span>
</template>
