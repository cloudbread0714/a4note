// 쪽·단 나눔 엔진
// 편집기의 블록을 "배치 단위"로 나눠 종이의 단 위에 절대 위치로 놓는다.
//  - 일반 블록(문단, 제목, 수식, 그림): 블록 하나 = 단위 하나
//  - 박스: 머리줄과 내용 줄 하나하나가 단위 → 단 끝에서 나뉘어 다음 단에 이어지고, 머리줄을 「(계속)」으로 다시 보여 준다
//  - 표: 행 하나하나가 단위 → 나뉘면 첫 행(제목 행)을 다시 보여 준다
// ProseMirror DOM 을 직접 건드리지 않도록 :nth-child 스타일 규칙으로 위치를 주고,
// 박스·표 테두리와 반복 머리줄은 편집기 뒤의 별도 층(frames)에 그린다.

export const MM = 96 / 25.4
const PT = 96 / 72

export const PAPERS = {
  'a4-2': { w: 210, h: 297, cols: 2, font: 11, label: 'A4 2단', pageSize: 'A4' },
  'a4-1': { w: 210, h: 297, cols: 1, font: 11, label: 'A4 1단', pageSize: 'A4' },
  a5: { w: 148, h: 210, cols: 1, font: 10, label: 'A5 반절', pageSize: 'A5' },
}
export const MARGINS = { narrow: 12.7, normal: 20 }
const COL_GAP_MM = 9
export const SCREEN_PAGE_GAP = 28
// A4 가로(297mm) 에 A5(148mm) 두 쪽을 놓고 남는 1mm 를 가운데에
const NUP_GAP = 1 * MM
const GROUP_SPACE = { box: [5 * PT, 7 * PT], table: [4 * PT, 6 * PT] }

export function pageGeometry(paperId = 'a4-2', marginId = 'narrow') {
  const p = PAPERS[paperId] || PAPERS['a4-2']
  const m = (MARGINS[marginId] ?? MARGINS.narrow) * MM
  const pageW = p.w * MM
  const pageH = p.h * MM
  const gap = p.cols > 1 ? COL_GAP_MM * MM : 0
  const colW = (pageW - 2 * m - (p.cols - 1) * gap) / p.cols
  return { pageW, pageH, margin: m, gap, colW, cols: p.cols, contentH: pageH - 2 * m, font: p.font, pageSize: p.pageSize }
}

/**
 * 순수 배치 계산.
 * @param {{h:number, keepNext?:boolean, brk?:'col'|'page'|null,
 *          group?:number, kind?:'box'|'table', first?:boolean, last?:boolean, head?:boolean}[]} units
 *   group: 같은 박스·표에 속한 단위끼리 같은 번호. head: 머리줄(박스) 또는 제목 행(표)
 * @returns {{pos:{x,y,page,col,overflow}[], pages:number,
 *            frames:{group:number, kind:string, x:number, y:number, h:number, repeat:number|null, repeatH:number}[]}}
 *   frames: 박스·표가 단마다 차지하는 테두리 영역. repeat: 위에 다시 보여 줄 머리줄 단위 번호
 */
export function computeLayout(units, geo, pageGap = SCREEN_PAGE_GAP) {
  const { cols, contentH, margin, colW, gap, pageH } = geo
  // pageGap: 쪽 사이 간격(px) 또는 쪽 번호 → 쪽 왼쪽 위 좌표 함수 (모아찍기)
  const origin = typeof pageGap === 'function' ? pageGap : (p) => ({ x: 0, y: p * (pageH + pageGap) })
  const EPS = 0.5
  let page = 0
  let col = 0
  let y = 0
  let maxPage = 0
  const pos = []
  const frames = []
  let frame = null // 지금 열린 박스·표 영역
  let lastHead = null // 지금 박스·표에서 마지막 머리줄 단위

  const colX = () => origin(page).x + margin + col * (colW + gap)
  const absY = (yy) => origin(page).y + margin + yy
  const nextCol = () => {
    col += 1
    y = 0
    if (col >= cols) {
      col = 0
      page += 1
    }
  }
  const closeFrame = () => {
    if (!frame) return
    frame.h = absY(y) - frame.y
    frames.push(frame)
    frame = null
  }

  for (let i = 0; i < units.length; i++) {
    const u = units[i]
    if (u.brk) {
      maxPage = Math.max(maxPage, page)
      pos.push({ x: colX(), y: absY(y), page, col, overflow: false })
      if (u.brk === 'col') {
        if (y > 0) nextCol()
      } else if (y > 0 || col > 0) {
        page += 1
        col = 0
        y = 0
      }
      continue
    }

    const inGroup = u.group != null
    if (inGroup && u.first) {
      lastHead = null
      if (y > 0) y += GROUP_SPACE[u.kind]?.[0] ?? 0
    }

    // 필요한 높이: 제목·머리줄은 바로 다음 단위와 함께 (연달아 오는 제목 포함)
    let need = u.h
    if (u.keepNext) {
      let j = i
      let chain = 0
      while (j + 1 < units.length && units[j].keepNext && !units[j + 1].brk) {
        chain += units[j].h
        j++
      }
      if (j > i) {
        chain += units[j].h
        need = chain <= contentH ? chain : u.h + Math.min(units[i + 1].h, 48)
      }
    }
    // 이어지는 박스·표에서 단을 넘기면 머리줄을 다시 보여 줄 자리
    const repeat = inGroup && !u.first && !u.head && lastHead != null ? lastHead : null
    const repeatH = repeat != null ? units[repeat].h : 0

    if (y > 0 && y + need > contentH + EPS) {
      if (inGroup && !u.first) closeFrame()
      nextCol()
      if (inGroup && !u.first) {
        frame = { group: u.group, kind: u.kind, x: colX(), y: absY(0), h: 0, repeat, repeatH }
        y += repeatH
      } else if (inGroup && u.first) {
        // 박스 시작이 다음 단으로 넘어가면 위 여백 없이
      }
    }
    if (inGroup && u.first) {
      frame = { group: u.group, kind: u.kind, x: colX(), y: absY(y), h: 0, repeat: null, repeatH: 0 }
    }

    const tooTall = u.h > contentH + EPS
    maxPage = Math.max(maxPage, page)
    pos.push({ x: colX(), y: absY(y), page, col, overflow: tooTall })
    y += u.h
    if (inGroup && u.head) lastHead = i

    if (inGroup && u.last) {
      closeFrame()
      y += GROUP_SPACE[u.kind]?.[1] ?? 0
      lastHead = null
    }
    if (tooTall) {
      if (inGroup && !u.last) closeFrame()
      nextCol()
      if (inGroup && !u.last) frame = { group: u.group, kind: u.kind, x: colX(), y: absY(0), h: 0, repeat: null, repeatH: 0 }
    }
  }
  closeFrame()
  return { pos, pages: maxPage + 1, frames }
}

/** 박스·표 너비·왼쪽 여백 비율 (nodeView 가 박스는 --w-pct/--w-off, 표는 --t-pct/--t-off 로 준다) */
const cssNum = (el, a, b) => parseFloat(el.style.getPropertyValue(a) || el.style.getPropertyValue(b))
const groupPct = (el) => cssNum(el, '--w-pct', '--t-pct') || 1
const groupOff = (el) => cssNum(el, '--w-off', '--t-off') || 0

/** DOM → 배치 단위 목록 (단위마다 CSS 선택자 포함) */
function collectUnits(root) {
  const units = []
  const groupEls = []
  const children = root.children
  const measure = (el) => {
    const cs = getComputedStyle(el)
    return el.offsetHeight + (parseFloat(cs.marginTop) || 0) + (parseFloat(cs.marginBottom) || 0)
  }
  for (let i = 0; i < children.length; i++) {
    const el = children[i]
    const top = `.ProseMirror>:nth-child(${i + 1})`
    if (el.classList.contains('page-break')) {
      units.push({ h: 0, brk: el.dataset.kind || 'page', sel: top, el })
      continue
    }
    if (el.classList.contains('box')) {
      const g = groupEls.length
      groupEls.push({ el, kind: 'box', sel: top })
      const secs = el.querySelector(':scope > .box-content')?.children || []
      const start = units.length
      for (let s = 0; s < secs.length; s++) {
        const kids = secs[s].children
        for (let k = 0; k < kids.length; k++) {
          const kid = kids[k]
          const head = kid.classList.contains('box-head')
          units.push({ h: measure(kid), keepNext: head, head, group: g, kind: 'box', sel: `${top}>.box-content>:nth-child(${s + 1})>:nth-child(${k + 1})`, el: kid })
        }
      }
      if (units.length > start) {
        units[start].first = true
        units[units.length - 1].last = true
      }
      continue
    }
    if (el.classList.contains('tableWrapper')) {
      const g = groupEls.length
      groupEls.push({ el, kind: 'table', sel: top })
      const rows = el.querySelectorAll(':scope > table > tbody > tr')
      const start = units.length
      rows.forEach((tr, r) => {
        const head = r === 0 && !!tr.querySelector(':scope > th')
        units.push({ h: measure(tr), keepNext: head, head, group: g, kind: 'table', sel: `${top}>table>tbody>tr:nth-child(${r + 1})`, el: tr })
      })
      if (units.length > start) {
        units[start].first = true
        units[units.length - 1].last = true
      }
      continue
    }
    units.push({ h: measure(el), keepNext: /^H[123]$/.test(el.tagName), sel: top, el })
  }
  return { units, groupEls }
}

/** 화면 쪽 배치 담당 */
export class PageLayout {
  constructor({ view, stack, pagesEl, framesEl, styleEl, getSettings, onLayout }) {
    this.view = view
    this.stack = stack
    this.pagesEl = pagesEl
    this.framesEl = framesEl
    this.styleEl = styleEl
    this.getSettings = getSettings
    this.onLayout = onLayout
    this.printing = false
    this.lastCss = ''
    this.lastFrames = ''
    this.pages = 0
    this.raf = 0
  }

  schedule() {
    if (this.raf) return
    this.raf = requestAnimationFrame(() => {
      this.raf = 0
      this.run()
    })
  }

  geometry() {
    const s = this.getSettings()
    return pageGeometry(s.paper, s.margin)
  }

  /** 인쇄용 A5 ×2 모아찍기: A4 가로 한 장에 두 쪽씩 */
  nUp() {
    const s = this.getSettings()
    return this.printing && !this.single && s.paper === 'a5' && !!s.nup
  }

  origin(geo, gapPx) {
    if (this.nUp()) return (p) => ({ x: (p % 2) * (geo.pageW + NUP_GAP), y: Math.floor(p / 2) * geo.pageH })
    return (p) => ({ x: 0, y: p * (geo.pageH + gapPx) })
  }

  run() {
    const geo = this.geometry()
    const gapPx = this.printing ? 0 : SCREEN_PAGE_GAP
    const origin = this.origin(geo, gapPx)
    const st = this.stack.style
    st.setProperty('--page-w', `${geo.pageW}px`)
    st.setProperty('--page-h', `${geo.pageH}px`)
    st.setProperty('--col-w', `${geo.colW}px`)
    st.setProperty('--margin', `${geo.margin}px`)
    st.setProperty('--font-size', `${geo.font}pt`)
    st.setProperty('--col-gap', `${geo.gap}px`)

    const { units, groupEls } = collectUnits(this.view.dom)
    const { pos, pages, frames } = computeLayout(units, geo, origin)

    // 박스·표 왼쪽 여백(px)
    const groupDx = groupEls.map((g) => groupOff(g.el) * geo.colW)
    for (const f of frames) f.x += groupDx[f.group]
    let css = ''
    for (let i = 0; i < pos.length; i++) {
      const p = pos[i]
      const x = p.x + (units[i].group != null ? groupDx[units[i].group] : 0)
      css += `${units[i].sel}{left:${x.toFixed(2)}px;top:${p.y.toFixed(2)}px}`
      if (p.overflow) css += `${units[i].sel}{outline:2px dashed #E0563B;outline-offset:2px}`
    }
    // 박스 도구 막대: 박스 마지막 영역의 오른쪽 아래 / 너비 손잡이: 마지막 영역 오른쪽 가운데
    const lastFrame = new Map()
    for (const f of frames) lastFrame.set(f.group, f)
    groupEls.forEach((g, gi) => {
      const f = lastFrame.get(gi)
      if (!f) return
      const right = f.x + geo.colW * groupPct(g.el)
      if (g.kind === 'box') css += `${g.sel}>.box-tools{left:${right.toFixed(2)}px;top:${(f.y + f.h + 3).toFixed(2)}px}`
      const midY = (f.y + f.h / 2).toFixed(2)
      css += `${g.sel}>.w-handle.l{left:${f.x.toFixed(2)}px;top:${midY}px}${g.sel}>.w-handle.r{left:${right.toFixed(2)}px;top:${midY}px}`
    })
    if (css !== this.lastCss) {
      this.styleEl.textContent = css
      this.lastCss = css
    }
    this.renderFrames(frames, units, groupEls, geo)

    const geoKey = JSON.stringify(geo) + this.nUp()
    if (pages !== this.pages || this.lastGap !== gapPx || this.lastGeoKey !== geoKey) {
      this.pages = pages
      this.lastGap = gapPx
      this.lastGeoKey = geoKey
      this.renderPages(geo, pages, gapPx, origin)
    }
    this.onLayout?.({ pages, overflow: pos.some((p) => p.overflow) })
  }

  /** 박스·표 테두리와 「(계속)」 머리줄 */
  renderFrames(frames, units, groupEls, geo) {
    let html = ''
    for (const f of frames) {
      const g = groupEls[f.group]
      const color = g.kind === 'box' ? g.el.dataset.color || 'gray' : ''
      const pct = groupPct(g.el)
      const w = geo.colW * pct
      html += `<div class="frame frame-${f.kind}" style="left:${f.x.toFixed(2)}px;top:${f.y.toFixed(2)}px;width:${w.toFixed(2)}px;height:${Math.max(0, f.h).toFixed(2)}px"></div>`
      if (f.repeat != null) {
        const src = units[f.repeat].el.cloneNode(true)
        src.removeAttribute('contenteditable')
        const style = `left:${f.x.toFixed(2)}px;top:${f.y.toFixed(2)}px;width:${w.toFixed(2)}px;--w-pct:${pct}`
        if (f.kind === 'box') {
          src.insertAdjacentHTML('beforeend', '<span class="cont"> (계속)</span>')
          html += `<div class="repeat repeat-box box" data-color="${color}" style="${style}">${src.outerHTML}</div>`
        } else {
          html += `<table class="repeat repeat-table" style="${style}"><tbody>${src.outerHTML}</tbody></table>`
        }
      }
    }
    if (html !== this.lastFrames) {
      this.framesEl.innerHTML = html
      this.lastFrames = html
    }
  }

  renderPages(geo, pages, gapPx, origin) {
    const frag = document.createDocumentFragment()
    for (let i = 0; i < pages; i++) {
      const pg = document.createElement('div')
      pg.className = 'page'
      const o = origin(i)
      pg.style.top = `${o.y}px`
      pg.style.left = `${o.x}px`
      if (geo.cols > 1) {
        for (let c = 1; c < geo.cols; c++) {
          const line = document.createElement('div')
          line.className = 'col-line'
          line.style.left = `${geo.margin + c * geo.colW + (c - 0.5) * geo.gap}px`
          pg.append(line)
        }
      }
      if (!this.printing) {
        const num = document.createElement('div')
        num.className = 'page-num'
        num.textContent = `${i + 1} / ${pages}`
        pg.append(num)
      }
      frag.append(pg)
    }
    this.pagesEl.replaceChildren(frag)
    if (this.nUp()) {
      this.stack.style.height = `${Math.ceil(pages / 2) * geo.pageH}px`
      this.stack.style.width = `${2 * geo.pageW + NUP_GAP}px`
    } else {
      this.stack.style.height = `${pages * geo.pageH + (pages - 1) * gapPx}px`
      this.stack.style.width = ''
    }
  }

  setPrinting(on) {
    this.printing = on
    this.lastGeoKey = ''
    this.run()
  }
}
