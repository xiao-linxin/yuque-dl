<script setup>
import { onMounted, onBeforeUnmount, nextTick } from 'vue'
import { onContentUpdated } from 'vitepress'

let timer = null
let observer = null

const EYE_ICON = '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M2.5 12s3.5-6.5 9.5-6.5S21.5 12 21.5 12s-3.5 6.5-9.5 6.5S2.5 12 2.5 12Z"></path><circle cx="12" cy="12" r="2.8"></circle></svg>'
const DOWNLOAD_ICON = '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 4v11"></path><path d="m7 11 5 5 5-5"></path><path d="M5 20h14"></path></svg>'

function getExt(filename, href) {
  const fromName = (filename || '').match(/\.([A-Za-z0-9]+)$/)
  if (fromName) return fromName[1].toLowerCase()
  const clean = (href || '').split(/[?#]/)[0].replace(/\.html$/i, '')
  const fromHref = clean.match(/\.([A-Za-z0-9]+)$/)
  return fromHref ? fromHref[1].toLowerCase() : 'file'
}

function normalizeAttachmentHref(href, ext) {
  if (!href) return href
  if (/^https?:\/\//i.test(href)) return href
  if (href.endsWith('.html') && !['html', 'htm', 'md'].includes(ext)) {
    return href.slice(0, -5)
  }
  return href
}

function formatSize(bytes) {
  if (!bytes && bytes !== 0) return ''
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / 1024 / 1024).toFixed(2)} MB`
}

function getJpegSize(bytes, start, end) {
  let p = start + 2
  while (p < end - 9) {
    if (bytes[p] !== 0xFF) {
      p++
      continue
    }
    const marker = bytes[p + 1]
    if (marker === 0xD8 || marker === 0xD9 || (marker >= 0xD0 && marker <= 0xD7)) {
      p += 2
      continue
    }
    const len = (bytes[p + 2] << 8) | bytes[p + 3]
    if ([0xC0, 0xC1, 0xC2, 0xC3].includes(marker)) {
      return {
        height: (bytes[p + 5] << 8) | bytes[p + 6],
        width: (bytes[p + 7] << 8) | bytes[p + 8],
      }
    }
    if (len < 2) break
    p += 2 + len
  }
  return { width: 0, height: 0 }
}

function extractRpThumbnails(buffer) {
  const bytes = new Uint8Array(buffer)
  const results = []
  let i = 0
  while (i < bytes.length - 4 && results.length < 12) {
    if (bytes[i] === 0xFF && bytes[i + 1] === 0xD8 && bytes[i + 2] === 0xFF) {
      let j = i + 3
      let end = -1
      while (j < bytes.length - 1) {
        if (bytes[j] === 0xFF && bytes[j + 1] === 0xD9) {
          end = j + 2
          break
        }
        j++
      }
      if (end === -1) break
      const size = getJpegSize(bytes, i, end)
      if (end - i > 1500 && size.width === 256 && size.height >= 80) {
        results.push({ start: i, end })
      }
      i = end
    } else {
      i++
    }
  }
  return results
}

function createExtBadge(ext) {
  const badge = document.createElement('span')
  badge.className = `yq-attach-ext yq-ext-${ext}`
  badge.textContent = (ext === 'file' ? 'FILE' : ext).slice(0, 4).toUpperCase()
  return badge
}

function createFallbackBody({ href, filename, ext, note, remote }) {
  const body = document.createElement('div')
  body.className = 'yq-attach-fallback'
  const icon = createExtBadge(ext)
  icon.classList.add('yq-attach-fallback-icon')
  const info = document.createElement('div')
  info.className = 'yq-attach-fallback-info'
  const title = document.createElement('div')
  title.className = 'yq-attach-fallback-title'
  title.textContent = filename
  const desc = document.createElement('div')
  desc.className = 'yq-attach-fallback-desc'
  if (ext === 'rp') {
    desc.textContent = remote
      ? 'Axure RP 原型文件（远程附件），可在语雀中在线预览或下载后查看'
      : 'Axure RP 原型文件，本地仅支持静态缩略图预览；完整交互需下载后用 Axure 打开'
  } else {
    desc.textContent = remote ? '远程附件，可点击右侧按钮查看或下载' : '该类型附件暂不支持在线预览，可下载后查看'
  }
  info.appendChild(title)
  info.appendChild(desc)
  if (note) {
    const noteEl = document.createElement('div')
    noteEl.className = 'yq-attach-fallback-note'
    noteEl.textContent = note.replace(/^[（(]|[）)]$/g, '')
    info.appendChild(noteEl)
  }
  const btn = document.createElement('a')
  btn.className = 'yq-attach-btn vp-raw'
  btn.href = href
  btn.target = '_blank'
  btn.rel = 'noopener'
  btn.innerHTML = `${DOWNLOAD_ICON}<span>${remote ? '打开附件' : '下载文件'}</span>`
  body.appendChild(icon)
  body.appendChild(info)
  body.appendChild(btn)
  return body
}

function loadRpPreview(card, body, href, filename, ext, note) {
  if (card.dataset.rpLoaded) return
  card.dataset.rpLoaded = '1'
  if (/^https?:\/\//i.test(href)) {
    body.replaceWith(createFallbackBody({ href, filename, ext, note, remote: true }))
    return
  }
  body.innerHTML = '<div class="yq-attach-loading">正在读取 Axure 原型缩略图…</div>'
  fetch(href)
    .then(res => {
      if (!res.ok) throw new Error(`HTTP ${res.status}`)
      return res.arrayBuffer()
    })
    .then(buffer => {
      const thumbs = extractRpThumbnails(buffer)
      if (!thumbs.length) {
        body.replaceWith(createFallbackBody({ href, filename, ext, note, remote: false }))
        return
      }
      const bytes = new Uint8Array(buffer)
      const gallery = document.createElement('div')
      gallery.className = 'yq-attach-rp-gallery'
      thumbs.forEach((thumb, index) => {
        const blob = new Blob([bytes.slice(thumb.start, thumb.end)], { type: 'image/jpeg' })
        const url = URL.createObjectURL(blob)
        const link = document.createElement('a')
        link.className = 'yq-attach-rp-thumb'
        link.href = url
        link.target = '_blank'
        link.rel = 'noopener'
        link.title = `第 ${index + 1} 页（点击查看大图）`
        const img = document.createElement('img')
        img.src = url
        img.alt = `${filename} 第 ${index + 1} 页`
        img.loading = 'lazy'
        link.appendChild(img)
        gallery.appendChild(link)
      })
      const caption = document.createElement('div')
      caption.className = 'yq-attach-rp-caption'
      caption.textContent = `Axure RP 静态缩略图预览（共 ${thumbs.length} 页，文件大小 ${formatSize(buffer.byteLength)}）· 完整交互请下载原文件或在语雀查看`
      gallery.appendChild(caption)
      body.replaceChildren(gallery)
    })
    .catch(() => {
      body.replaceWith(createFallbackBody({ href, filename, ext, note, remote: false }))
    })
}

function createAttachmentCard(anchor) {
  const text = (anchor.textContent || '').trim()
  const rawName = text.replace(/^\s*附件\s*[:：]\s*/, '').trim()
  let filename = rawName
  let note = ''
  const noteMatch = rawName.match(/\s*[（(]\s*(大文件[^）)]*)\s*[）)]\s*$/)
  if (noteMatch) {
    note = `（${noteMatch[1]}）`
    filename = rawName.slice(0, noteMatch.index).trim()
  }
  const ext = getExt(filename, anchor.getAttribute('href'))
  const href = normalizeAttachmentHref(anchor.getAttribute('href'), ext)
  const remote = /^https?:\/\//i.test(href || '')

  const card = document.createElement('div')
  card.className = 'yq-attach-card'
  card.dataset.ext = ext

  const head = document.createElement('div')
  head.className = 'yq-attach-head'
  const badge = createExtBadge(ext)
  const titleWrap = document.createElement('div')
  titleWrap.className = 'yq-attach-titlewrap'
  const title = document.createElement('a')
  title.className = 'yq-attach-title vp-raw'
  title.href = href
  title.target = '_blank'
  title.rel = 'noopener'
  title.textContent = filename
  title.title = filename
  titleWrap.appendChild(title)
  if (note) {
    const noteEl = document.createElement('span')
    noteEl.className = 'yq-attach-note'
    noteEl.textContent = note
    titleWrap.appendChild(noteEl)
  }
  const op = document.createElement('a')
  op.className = 'yq-attach-op vp-raw'
  op.href = href
  op.target = '_blank'
  op.rel = 'noopener'
  op.title = '打开 / 下载附件'
  op.innerHTML = EYE_ICON
  head.appendChild(badge)
  head.appendChild(titleWrap)
  head.appendChild(op)
  card.appendChild(head)

  const body = document.createElement('div')
  body.className = 'yq-attach-body'
  card.appendChild(body)

  if (ext === 'rp') {
    body.innerHTML = '<div class="yq-attach-loading">正在读取 Axure 原型缩略图…</div>'
    card._loadRpPreview = () => loadRpPreview(card, body, href, filename, ext, note)
  } else if (['png', 'jpg', 'jpeg', 'gif', 'webp', 'svg', 'bmp'].includes(ext)) {
    const wrap = document.createElement('div')
    wrap.className = 'yq-attach-image-wrap'
    const img = document.createElement('img')
    img.className = 'yq-attach-image'
    img.src = href
    img.alt = filename
    img.loading = 'lazy'
    wrap.appendChild(img)
    body.appendChild(wrap)
  } else if (ext === 'pdf') {
    const frame = document.createElement('iframe')
    frame.className = 'yq-attach-frame'
    frame.src = href
    frame.title = filename
    body.appendChild(frame)
  } else {
    body.replaceWith(createFallbackBody({ href, filename, ext, note, remote }))
  }

  return card
}

function enhanceAttachments() {
  const root = document.querySelector('.vp-doc')
  if (!root) return
  const anchors = Array.from(root.querySelectorAll('a')).filter(anchor => {
    if (anchor.closest('.yq-attach-card') || anchor.closest('.yq-sheet-viewer')) return false
    return /^\s*附件\s*[:：]/.test(anchor.textContent || '')
  })
  for (const anchor of anchors) {
    const card = createAttachmentCard(anchor)
    const parent = anchor.parentElement
    if (
      parent &&
      parent.tagName === 'P' &&
      parent.children.length === 1 &&
      (parent.textContent || '').trim() === (anchor.textContent || '').trim()
    ) {
      parent.replaceWith(card)
    } else {
      anchor.replaceWith(card)
    }
    if (card._loadRpPreview) {
      if (typeof IntersectionObserver === 'undefined') {
        card._loadRpPreview()
      } else {
        if (!observer) {
          observer = new IntersectionObserver((entries) => {
            for (const entry of entries) {
              if (entry.isIntersecting) {
                observer.unobserve(entry.target)
                entry.target._loadRpPreview?.()
              }
            }
          }, { rootMargin: '200px' })
        }
        observer.observe(card)
      }
    }
  }
}

function scheduleEnhance() {
  if (timer) clearTimeout(timer)
  timer = setTimeout(() => {
    timer = null
    try {
      enhanceAttachments()
    } catch (err) {
      console.error('[yuque-dl-attachment]', err)
    }
  }, 60)
}

onContentUpdated(() => {
  nextTick(scheduleEnhance)
})

onMounted(() => {
  nextTick(scheduleEnhance)
})

onBeforeUnmount(() => {
  if (timer) clearTimeout(timer)
  observer?.disconnect()
  observer = null
})
</script>

<template>
  <span class="yq-attach-enhancer" hidden></span>
</template>
