// 이미지 돌리기·자르기: 캔버스에서 처리해 새 이미지(dataURL)로 바꾼다
import { h, modal } from './widgets.js'

const loadImage = (src) =>
  new Promise((res, rej) => {
    const img = new Image()
    img.onload = () => res(img)
    img.onerror = rej
    img.src = src
  })

const outType = (src) => (/^data:image\/(png|gif|webp)/.test(src) ? 'image/png' : 'image/jpeg')
const toUrl = (canvas, src) => canvas.toDataURL(outType(src), 0.9)

/** 오른쪽으로 90° */
export async function rotateImage(src) {
  const img = await loadImage(src)
  const c = document.createElement('canvas')
  c.width = img.naturalHeight
  c.height = img.naturalWidth
  const ctx = c.getContext('2d')
  ctx.translate(c.width, 0)
  ctx.rotate(Math.PI / 2)
  ctx.drawImage(img, 0, 0)
  return toUrl(c, src)
}

/** 자를 영역을 끌어서 고르는 창. 취소하면 null */
export async function cropImage(src) {
  const img = await loadImage(src)
  const W = img.naturalWidth
  const H = img.naturalHeight
  return modal((box, close) => {
    box.classList.add('crop-modal')
    const maxW = Math.min(720, window.innerWidth - 120)
    const maxH = Math.min(520, window.innerHeight - 220)
    const scale = Math.min(maxW / W, maxH / H, 1)
    const vw = Math.round(W * scale)
    const vh = Math.round(H * scale)
    let r = { x: 0, y: 0, w: vw, h: vh } // 화면 좌표
    const stage = h('div', { class: 'crop-stage', style: `width:${vw}px;height:${vh}px` })
    const pic = h('img', { src, draggable: 'false', style: `width:${vw}px;height:${vh}px` })
    const sel = h('div', { class: 'crop-sel' })
    for (const d of ['nw', 'ne', 'sw', 'se', 'n', 's', 'w', 'e']) sel.append(h('span', { class: `crop-h ${d}`, 'data-d': d }))
    stage.append(pic, sel)
    const info = h('span', { class: 'muted' })
    const draw = () => {
      Object.assign(sel.style, { left: `${r.x}px`, top: `${r.y}px`, width: `${r.w}px`, height: `${r.h}px` })
      info.textContent = `${Math.round(r.w / scale)} × ${Math.round(r.h / scale)}px · 테두리나 모서리를 끌어 조절, 바깥을 끌면 새로 그리기`
    }
    draw()
    const clamp = (v, a, b) => Math.max(a, Math.min(b, v))
    stage.addEventListener('mousedown', (e) => {
      e.preventDefault()
      const rect = stage.getBoundingClientRect()
      const px = e.clientX - rect.left
      const py = e.clientY - rect.top
      const d = e.target.dataset.d || (e.target === sel ? 'move' : 'new')
      const start = { ...r }
      const move = (ev) => {
        const x = clamp(ev.clientX - rect.left, 0, vw)
        const y = clamp(ev.clientY - rect.top, 0, vh)
        const dx = x - px
        const dy = y - py
        if (d === 'new') r = { x: Math.min(px, x), y: Math.min(py, y), w: Math.abs(x - px), h: Math.abs(y - py) }
        else if (d === 'move') r = { ...start, x: clamp(start.x + dx, 0, vw - start.w), y: clamp(start.y + dy, 0, vh - start.h) }
        else {
          let { x: L, y: T } = start
          let R = start.x + start.w
          let B = start.y + start.h
          if (d.includes('w')) L = clamp(start.x + dx, 0, R - 10)
          if (d.includes('e')) R = clamp(R + dx, L + 10, vw)
          if (d.includes('n')) T = clamp(start.y + dy, 0, B - 10)
          if (d.includes('s')) B = clamp(B + dy, T + 10, vh)
          r = { x: L, y: T, w: R - L, h: B - T }
        }
        draw()
      }
      const up = () => {
        window.removeEventListener('mousemove', move)
        window.removeEventListener('mouseup', up)
        if (r.w < 10 || r.h < 10) r = { ...start }
        draw()
      }
      window.addEventListener('mousemove', move)
      window.addEventListener('mouseup', up)
    })
    const apply = () => {
      const sx = Math.round(r.x / scale)
      const sy = Math.round(r.y / scale)
      const sw = Math.max(1, Math.min(W - sx, Math.round(r.w / scale)))
      const sh = Math.max(1, Math.min(H - sy, Math.round(r.h / scale)))
      if (sx === 0 && sy === 0 && sw === W && sh === H) return close(null)
      const c = document.createElement('canvas')
      c.width = sw
      c.height = sh
      c.getContext('2d').drawImage(img, sx, sy, sw, sh, 0, 0, sw, sh)
      close(toUrl(c, src))
    }
    box.append(
      h('div', { class: 'modal-title' }, '이미지 자르기'),
      stage,
      h('div', { class: 'modal-actions' }, info, h('span', { class: 'spacer' }), h('button', { class: 'btn', onclick: () => close(null) }, '취소'), h('button', { class: 'btn primary', onclick: apply }, '자르기 ↵')),
    )
    const onKey = (e) => {
      if (e.key === 'Escape') close(null)
      else if (e.key === 'Enter') (e.preventDefault(), apply())
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  })
}
