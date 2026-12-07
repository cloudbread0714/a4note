// 수식·그림·박스의 화면 표시 (ProseMirror NodeView)
import katex from 'katex'

export function renderLatex(el, latex, display) {
  if (!latex.trim()) {
    el.innerHTML = `<span class="math-empty">${display ? '한 줄 수식' : '수식'}</span>`
    return
  }
  try {
    katex.render(latex, el, { displayMode: display, throwOnError: false, output: 'html', strict: 'ignore' })
  } catch (e) {
    el.textContent = latex
  }
}

export const mathNodeView = (display) => ({ node, getPos, editor }) => {
  const dom = document.createElement(display ? 'div' : 'span')
  dom.className = display ? 'math-block' : 'math-inline'
  dom.contentEditable = 'false'
  let current = node
  const render = () => renderLatex(dom, current.attrs.latex, display)
  render()
  dom.addEventListener('mousedown', (e) => {
    e.preventDefault()
    const pos = getPos()
    if (typeof pos !== 'number') return
    editor.commands.setNodeSelection(pos)
    editor.emit('editMath', { pos })
  })
  return {
    dom,
    update(n) {
      if (n.type !== current.type) return false
      if (n.attrs.latex !== current.attrs.latex) {
        current = n
        render()
      }
      current = n
      return true
    },
    selectNode: () => dom.classList.add('selected'),
    deselectNode: () => dom.classList.remove('selected'),
    ignoreMutation: () => true,
    stopEvent: (e) => e.type === 'mousedown',
  }
}

export const figureNodeView = ({ node, getPos, editor }) => {
  let current = node
  const dom = document.createElement('figure')
  const imgWrap = document.createElement('div')
  imgWrap.className = 'fig-img'
  imgWrap.contentEditable = 'false'
  const img = document.createElement('img')
  img.draggable = false
  const handle = document.createElement('span')
  handle.className = 'fig-handle'
  const tools = document.createElement('div')
  tools.className = 'fig-tools'
  tools.contentEditable = 'false'
  for (const w of [25, 50, 100]) {
    const b = document.createElement('button')
    b.textContent = `${w}%`
    b.dataset.w = w
    tools.append(b)
  }
  for (const [label, act, title] of [['↻', 'rotate', '오른쪽으로 90° 돌리기'], ['자르기', 'crop', '이미지 자르기']]) {
    const b = document.createElement('button')
    b.textContent = label
    b.title = title
    b.dataset.act = act
    tools.append(b)
  }
  const del = document.createElement('button')
  del.textContent = '삭제'
  del.dataset.del = '1'
  tools.append(del)
  imgWrap.append(img, handle, tools)
  const caption = document.createElement('figcaption')
  dom.append(imgWrap, caption)

  const setAttrs = (attrs) => {
    const pos = getPos()
    if (typeof pos !== 'number') return
    editor.view.dispatch(editor.state.tr.setNodeMarkup(pos, undefined, { ...current.attrs, ...attrs }))
  }
  const sync = () => {
    if (img.getAttribute('src') !== current.attrs.src) img.src = current.attrs.src
    imgWrap.style.width = `${current.attrs.width}%`
    dom.dataset.width = current.attrs.width
    tools.querySelectorAll('[data-w]').forEach((b) => b.classList.toggle('on', Number(b.dataset.w) === current.attrs.width))
    dom.toggleAttribute('data-empty', current.content.size === 0)
  }
  sync()
  // 캡션이 비어 있으면 자리를 차지하지 않고, 그림을 고르거나 캡션에 커서가 있을 때만 보인다
  const onSel = () => {
    const pos = getPos()
    if (typeof pos !== 'number') return
    const { from, to } = editor.state.selection
    dom.classList.toggle('editing', from > pos && to < pos + current.nodeSize)
  }
  editor.on('selectionUpdate', onSel)
  queueMicrotask(onSel)

  img.addEventListener('mousedown', (e) => {
    e.preventDefault()
    const pos = getPos()
    if (typeof pos === 'number') editor.commands.setNodeSelection(pos)
  })
  tools.addEventListener('mousedown', (e) => {
    e.preventDefault()
    const b = e.target.closest('button')
    if (!b) return
    if (b.dataset.act) {
      const pos = getPos()
      if (typeof pos === 'number') editor.emit('editImage', { pos, src: current.attrs.src, action: b.dataset.act })
    } else if (b.dataset.del) {
      const pos = getPos()
      if (typeof pos === 'number') editor.view.dispatch(editor.state.tr.delete(pos, pos + current.nodeSize))
    } else setAttrs({ width: Number(b.dataset.w) })
  })
  handle.addEventListener('mousedown', (e) => {
    e.preventDefault()
    const startX = e.clientX
    const startW = imgWrap.offsetWidth
    const full = dom.offsetWidth || 1
    let pct = current.attrs.width
    const move = (ev) => {
      pct = Math.max(10, Math.min(100, Math.round(((startW + ev.clientX - startX) / full) * 100)))
      imgWrap.style.width = `${pct}%`
    }
    const up = () => {
      window.removeEventListener('mousemove', move)
      window.removeEventListener('mouseup', up)
      setAttrs({ width: pct })
    }
    window.addEventListener('mousemove', move)
    window.addEventListener('mouseup', up)
  })

  return {
    dom,
    contentDOM: caption,
    update(n) {
      if (n.type !== current.type) return false
      current = n
      sync()
      onSel()
      return true
    },
    selectNode: () => dom.classList.add('selected'),
    deselectNode: () => dom.classList.remove('selected'),
    destroy: () => editor.off('selectionUpdate', onSel),
    stopEvent: (e) => imgWrap.contains(e.target) && e.type !== 'dragstart',
    ignoreMutation: (m) => {
      if (m.type === 'selection') return false
      return !caption.contains(m.target) || (m.target === caption && m.type === 'attributes')
    },
  }
}

const BOX_COLORS = [['gray', '회색'], ['b', '하늘'], ['y', '노랑'], ['p', '분홍']]

export const boxNodeView = ({ node, getPos, editor }) => {
  let current = node
  const dom = document.createElement('div')
  dom.className = 'box'
  const content = document.createElement('div')
  content.className = 'box-content'
  const tools = document.createElement('div')
  tools.className = 'box-tools'
  tools.contentEditable = 'false'
  tools.innerHTML =
    '<button data-act="section">+ 머리줄</button><button data-act="exit">박스 밖으로</button>' +
    BOX_COLORS.map(([c, n]) => `<button class="dot" data-color="${c}" title="머리줄 ${n}"></button>`).join('')
  const handles = resizeHandles({
    editor,
    preview: (g) => applyBoxVars(dom, g),
    base: () => dom.offsetWidth,
    getCurrent: () => geomOf(current),
    commit: (g) => setNodeAttrs(editor, getPos, current, g),
  })
  dom.append(content, tools, ...handles)
  const sync = () => {
    dom.dataset.color = current.attrs.color
    applyBoxVars(dom, geomOf(current))
  }
  sync()
  tools.addEventListener('mousedown', (e) => {
    e.preventDefault()
    const b = e.target.closest('button')
    const pos = getPos()
    if (!b || typeof pos !== 'number') return
    if (b.dataset.act === 'section') editor.commands.appendBoxSection(pos)
    else if (b.dataset.act === 'exit') editor.commands.exitBoxAt(pos)
    else if (b.dataset.color) editor.view.dispatch(editor.state.tr.setNodeMarkup(pos, undefined, { ...current.attrs, color: b.dataset.color }))
  })
  return {
    dom,
    contentDOM: content,
    update(n) {
      if (n.type !== current.type) return false
      current = n
      sync()
      return true
    },
    stopEvent: (e) => tools.contains(e.target) || handles.some((h) => h.contains(e.target)),
    ignoreMutation: (m) => {
      if (m.type === 'selection') return false
      return !content.contains(m.target) || (m.target === content && m.type === 'attributes')
    },
  }
}

// ───────── 박스·표 너비 조절 ─────────
// width: 단 너비에 대한 %, offset: 왼쪽 여백 %. 왼쪽·오른쪽 손잡이로 끈다
const MIN_PCT = 20
const geomOf = (node) => ({ width: node.attrs.width || 100, offset: node.attrs.offset || 0 })
const frac = (pct) => String(pct / 100)
function applyBoxVars(el, { width, offset }) {
  el.style.setProperty('--w-pct', frac(width))
  el.style.setProperty('--w-off', frac(offset))
}

/**
 * 왼쪽·오른쪽 가장자리 손잡이 (박스·표 공통). 두 번 누르면 단 너비 전체로
 * @param preview 끄는 동안 {width, offset} 을 바로 보여 주는 함수
 * @param base 100% 일 때의 너비(px)를 돌려주는 함수
 */
function resizeHandles({ editor, preview, base, getCurrent, commit }) {
  return ['l', 'r'].map((side) => {
    const handle = document.createElement('span')
    handle.className = `w-handle ${side}`
    handle.contentEditable = 'false'
    handle.title = '끌어서 너비 조절 · 두 번 누르면 원래대로'
    handle.addEventListener('mousedown', (e) => {
      e.preventDefault()
      e.stopPropagation()
      const startX = e.clientX
      const full = base() || 1
      const start = getCurrent()
      const right = start.offset + start.width
      let g = start
      document.body.classList.add('w-resizing')
      const move = (ev) => {
        const d = ((ev.clientX - startX) / full) * 100
        if (side === 'r') {
          g = { offset: start.offset, width: Math.round(Math.max(MIN_PCT, Math.min(100 - start.offset, start.width + d))) }
        } else {
          const offset = Math.round(Math.max(0, Math.min(right - MIN_PCT, start.offset + d)))
          g = { offset, width: right - offset }
        }
        preview(g)
        editor.emit('relayout')
      }
      const up = () => {
        window.removeEventListener('mousemove', move)
        window.removeEventListener('mouseup', up)
        document.body.classList.remove('w-resizing')
        if (g.width !== start.width || g.offset !== start.offset) commit(g)
      }
      window.addEventListener('mousemove', move)
      window.addEventListener('mouseup', up)
    })
    handle.addEventListener('dblclick', (e) => {
      e.preventDefault()
      commit({ width: 100, offset: 0 })
    })
    return handle
  })
}

const setNodeAttrs = (editor, getPos, node, attrs) => {
  const pos = getPos()
  if (typeof pos !== 'number') return
  editor.view.dispatch(editor.state.tr.setNodeMarkup(pos, undefined, { ...node.attrs, ...attrs }))
}

/** 표: div.tableWrapper > table > tbody (열 너비는 tableResize.js 가 칸마다 준다) */
export const tableNodeView = ({ node, getPos, editor }) => {
  let current = node
  const dom = document.createElement('div')
  dom.className = 'tableWrapper'
  const table = document.createElement('table')
  const tbody = document.createElement('tbody')
  table.append(tbody)
  // 표 너비는 table 에(--w-pct), 손잡이·여백용으로 wrapper 에 --t-pct/--t-off.
  // wrapper 에 --w-pct 를 주면 박스 안 표에서 wrapper 너비까지 줄어든다
  const show = ({ width, offset }) => {
    table.style.setProperty('--w-pct', frac(width))
    dom.style.setProperty('--t-pct', frac(width))
    dom.style.setProperty('--t-off', frac(offset))
  }
  const handles = resizeHandles({
    editor,
    preview: show,
    base: () => dom.offsetWidth,
    getCurrent: () => geomOf(current),
    commit: (g) => setNodeAttrs(editor, getPos, current, g),
  })
  dom.append(table, ...handles)
  const sync = () => show(geomOf(current))
  sync()
  return {
    dom,
    contentDOM: tbody,
    update(n) {
      if (n.type !== current.type) return false
      current = n
      sync()
      return true
    },
    stopEvent: (e) => handles.some((h) => h.contains(e.target)),
    ignoreMutation: (m) => {
      if (m.type === 'selection') return false
      return !tbody.contains(m.target) || (m.target === tbody && m.type === 'attributes')
    },
  }
}
