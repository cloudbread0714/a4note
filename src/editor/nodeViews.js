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
  }
  sync()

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
      return true
    },
    selectNode: () => dom.classList.add('selected'),
    deselectNode: () => dom.classList.remove('selected'),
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
  dom.append(content, tools)
  const sync = () => {
    dom.dataset.color = current.attrs.color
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
    stopEvent: (e) => tools.contains(e.target),
    ignoreMutation: (m) => {
      if (m.type === 'selection') return false
      return !content.contains(m.target) || (m.target === content && m.type === 'attributes')
    },
  }
}
