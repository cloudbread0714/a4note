// 작은 화면 부품: 대화상자, 안내 토스트, 선택 서식 막대, 수식 편집 창, 문법 요약
import { NodeSelection } from '@tiptap/pm/state'
import { renderLatex } from '../editor/nodeViews.js'
import { HIGHLIGHTS, TEXT_COLORS } from '../editor/nodes.js'
import { listFormulas, saveFormula, deleteFormula } from '../formulas.js'

export const h = (tag, attrs = {}, ...children) => {
  const el = document.createElement(tag)
  for (const [k, v] of Object.entries(attrs)) {
    if (k === 'class') el.className = v
    else if (k.startsWith('on')) el.addEventListener(k.slice(2), v)
    else if (k === 'html') el.innerHTML = v
    else if (v !== false && v != null) el.setAttribute(k, v === true ? '' : v)
  }
  for (const c of children.flat()) if (c != null) el.append(c)
  return el
}

export const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c])

// ───────── 대화상자 ─────────
export function modal(build) {
  return new Promise((resolve) => {
    const back = h('div', { class: 'modal-back' })
    const box = h('div', { class: 'modal', role: 'dialog' })
    back.append(box)
    let cleanup = null
    const close = (v) => {
      cleanup?.()
      back.remove()
      resolve(v)
    }
    cleanup = build(box, close)
    back.addEventListener('mousedown', (e) => e.target === back && close(null))
    document.body.append(back)
  })
}

export function askText(title, value = '', ok = '확인') {
  return modal((box, close) => {
    const input = h('input', { class: 'modal-input', value, spellcheck: 'false' })
    const form = h(
      'form',
      { onsubmit: (e) => (e.preventDefault(), close(input.value.trim() || null)) },
      h('div', { class: 'modal-title' }, title),
      input,
      h('div', { class: 'modal-actions' }, h('button', { type: 'button', class: 'btn', onclick: () => close(null) }, '취소'), h('button', { type: 'submit', class: 'btn primary' }, ok)),
    )
    input.addEventListener('keydown', (e) => e.key === 'Escape' && close(null))
    box.append(form)
    setTimeout(() => (input.focus(), input.select()))
  })
}

export function confirmBox(title, message, ok = '확인', danger = false) {
  return modal((box, close) => {
    const okBtn = h('button', { class: `btn ${danger ? 'danger' : 'primary'}`, onclick: () => close(true) }, ok)
    box.append(
      h('div', { class: 'modal-title' }, title),
      message ? h('p', { class: 'modal-msg' }, message) : null,
      h('div', { class: 'modal-actions' }, h('button', { class: 'btn', onclick: () => close(false) }, '취소'), okBtn),
    )
    box.addEventListener('keydown', (e) => e.key === 'Escape' && close(false))
    setTimeout(() => okBtn.focus())
  })
}

// ───────── 토스트 ─────────
let toastEl
let toastTimer
export function toast(html, ms = 2600) {
  if (!toastEl) {
    toastEl = h('div', { class: 'toast', role: 'status' })
    document.body.append(toastEl)
  }
  toastEl.innerHTML = html
  toastEl.classList.add('show')
  clearTimeout(toastTimer)
  toastTimer = setTimeout(() => toastEl.classList.remove('show'), ms)
}

export function convertToast(from, to) {
  toast(`<b>${esc(from)}</b> → <b>${esc(to)}</b> 자동 변환 <span class="muted">· ⌘Z 되돌리기</span>`, 2200)
}

// ───────── 선택 서식 막대 ─────────
export function setupBubble(editor) {
  const el = h('div', { class: 'bubble', hidden: true })
  const btn = (label, title, run, cls = '') => {
    const b = h('button', { class: `bb ${cls}`, title }, label)
    b.addEventListener('mousedown', (e) => {
      e.preventDefault()
      run()
      update()
    })
    return b
  }
  el.append(
    btn(h('b', {}, 'B'), '굵게 ⌘B', () => editor.chain().toggleBold().run(), 'bold'),
    btn(h('u', {}, 'U'), '밑줄 ⌘U', () => editor.chain().toggleUnderline().run()),
    h('span', { class: 'bsep' }),
    ...Object.entries(HIGHLIGHTS).map(([k, v], i) => {
      const b = btn('', `형광펜 ${v.name} — ${v.meaning} (⌥${i + 1})`, () => editor.commands.setHighlightColor(k), 'swatch')
      b.style.background = v.color
      b.dataset.hl = k
      return b
    }),
    h('span', { class: 'bsep' }),
    ...Object.entries(TEXT_COLORS).map(([k, v], i) => {
      const b = btn('', `글자 ${v.name} — ${v.meaning} (⌘⌥${i + 1})`, () => editor.commands.setTextColorKey(k), 'dot')
      b.style.background = v.color
      b.dataset.tc = k
      return b
    }),
    h('span', { class: 'bsep' }),
    btn('지우기', '색 지우기', () => editor.commands.clearColors(), 'text'),
  )
  document.body.append(el)

  let mouseDown = false
  editor.view.dom.addEventListener('mousedown', () => {
    mouseDown = true
    el.hidden = true
  })
  window.addEventListener('mouseup', () => {
    if (mouseDown) {
      mouseDown = false
      setTimeout(update)
    }
  })

  function update() {
    const { state, view } = editor
    const sel = state.selection
    if (sel.empty || sel instanceof NodeSelection || !view.hasFocus() || mouseDown) {
      el.hidden = true
      return
    }
    const a = view.coordsAtPos(sel.from)
    const b = view.coordsAtPos(sel.to)
    el.hidden = false
    const w = el.offsetWidth
    const left = Math.max(8, Math.min(window.innerWidth - w - 8, (a.left + b.right) / 2 - w / 2))
    let top = Math.min(a.top, b.top) - el.offsetHeight - 8
    if (top < 60) top = Math.max(a.bottom, b.bottom) + 8
    el.style.left = `${left}px`
    el.style.top = `${top}px`
    el.querySelectorAll('[data-hl]').forEach((x) => x.classList.toggle('on', editor.isActive('highlight', { color: x.dataset.hl })))
    el.querySelectorAll('[data-tc]').forEach((x) => x.classList.toggle('on', editor.isActive('textColor', { color: x.dataset.tc })))
    el.querySelector('.bold').classList.toggle('on', editor.isActive('bold'))
  }
  editor.on('selectionUpdate', () => !mouseDown && update())
  editor.on('blur', () => setTimeout(() => (el.hidden = true)))
  document.getElementById('workspace').addEventListener('scroll', () => (el.hidden = true))
  return { update, hide: () => (el.hidden = true) }
}

// ───────── 수식 편집 창 ─────────
const TEMPLATES = [
  ['복잡도', [['O(n)', 'O(n)'], ['O(log n)', 'O(\\log n)'], ['O(n²)', 'O(n^2)'], ['O(n log n)', 'O(n \\log n)'], ['Θ', '\\Theta(n)'], ['Ω', '\\Omega(n)'], ['T(n)', 'T(n) = 2T(n/2) + n']]],
  ['로그·지수', [['log₂n', '\\log_2 n'], ['2ⁿ', '2^{n}'], ['2¹⁰', '2^{10} = 1024'], ['⌈x⌉', '\\lceil x \\rceil'], ['⌊x⌋', '\\lfloor x \\rfloor']]],
  ['진법·비트', [['1010₂', '1010_{(2)}'], ['0x1F', '\\texttt{0x1F}'], ['≪', '\\ll'], ['≫', '\\gg'], ['Ā', '\\overline{A}']]],
  ['논리', [['∧', '\\land'], ['∨', '\\lor'], ['¬', '\\lnot'], ['⊕', '\\oplus'], ['→', '\\rightarrow'], ['↔', '\\leftrightarrow'], ['드모르간', '\\overline{A \\cdot B} = \\overline{A} + \\overline{B}']]],
  ['암호', [['C=P⊕K', 'C = P \\oplus K'], ['E_K(M)', 'E_K(M)'], ['D_K(C)', 'D_K(C)'], ['‖', '\\parallel'], ['≡ mod', 'a \\equiv b \\pmod{n}'], ['e⁻¹ mod φ', 'e^{-1} \\bmod \\varphi(n)']]],
  ['집합', [['∈', '\\in'], ['∉', '\\notin'], ['⊆', '\\subseteq'], ['∪', '\\cup'], ['∩', '\\cap'], ['∅', '\\emptyset'], ['∀', '\\forall'], ['∃', '\\exists'], ['nCr', '\\binom{n}{r}'], ['Σ', '\\sum_{i=1}^{n} i'], ['∏', '\\prod_{i=1}^{n}']]],
  ['성능', [['가용성', '\\text{가용성} = \\frac{MTBF}{MTBF + MTTR}'], ['지연', '\\text{지연} = \\text{전송} + \\text{전파} + \\text{큐잉}'], ['분수', '\\frac{a}{b}'], ['정렬', '\\begin{aligned} T(n) &= 2T(n/2) + n \\\\ &= O(n \\log n) \\end{aligned}']]],
]

export function setupMathEditor(editor) {
  const pop = h('div', { class: 'math-pop', hidden: true })
  const ta = h('textarea', { class: 'math-input', rows: 2, spellcheck: 'false', placeholder: 'LaTeX 예: O(n \\log n), \\frac{a}{b}' })
  const preview = h('div', { class: 'math-preview' })
  const tabs = h('div', { class: 'math-tabs' })
  const chips = h('div', { class: 'math-chips' })
  const modeBtn = h('button', { class: 'btn small' }, '한 줄 수식으로')
  const saveBtn = h('button', { class: 'btn small', title: '이름을 붙여 저장하고 \\공식 이름 으로 불러 써요' }, '☆ 공식함에 저장')
  const delBtn = h('button', { class: 'btn small' }, '삭제')
  const okBtn = h('button', { class: 'btn small primary' }, '적용 ↵')
  const nameInput = h('input', { class: 'formula-name', placeholder: '공식 이름 (예: RSA, 가용성)', spellcheck: 'false' })
  const saveRow = h('div', { class: 'formula-save', hidden: true }, nameInput, h('button', { class: 'btn small primary', onclick: () => doSave() }, '저장'), h('button', { class: 'btn small', onclick: () => (saveRow.hidden = true) }, '취소'))
  pop.append(ta, preview, tabs, chips, saveRow, h('div', { class: 'math-actions' }, h('span', { class: 'muted' }, 'Esc 취소 · ⇧↵ 줄바꿈'), saveBtn, modeBtn, delBtn, okBtn))
  document.body.append(pop)

  let target = null // { pos, created }
  let tabIndex = 0
  const refresh = () => renderLatex(preview, ta.value, node()?.type.name === 'mathBlock')
  const insertTex = (tex) => {
    ta.setRangeText(tex, ta.selectionStart, ta.selectionEnd, 'end')
    ta.focus()
    refresh()
  }
  const renderTabs = () => {
    const names = [...TEMPLATES.map(([name]) => name), '★ 내 공식']
    tabs.replaceChildren(...names.map((name, i) => h('button', { class: `chip-tab ${i === tabIndex ? 'on' : ''}`, onmousedown: (e) => (e.preventDefault(), (tabIndex = i), renderTabs()) }, name)))
    if (tabIndex === TEMPLATES.length) {
      const list = listFormulas()
      chips.replaceChildren(
        ...(list.length
          ? list.map((f) =>
              h('span', { class: 'chip formula-chip', title: f.latex },
                h('button', { class: 'chip-main', onmousedown: (e) => (e.preventDefault(), insertTex(f.latex)) }, f.name),
                h('button', { class: 'chip-x', title: '공식함에서 지우기', onmousedown: (e) => (e.preventDefault(), deleteFormula(f.name), renderTabs()) }, '×'),
              ),
            )
          : [h('span', { class: 'muted' }, '아직 저장한 공식이 없어요. 식을 쓰고 「☆ 공식함에 저장」을 누르세요.')]),
      )
      return
    }
    chips.replaceChildren(
      ...TEMPLATES[tabIndex][1].map(([label, tex]) =>
        h('button', { class: 'chip', title: tex, onmousedown: (e) => (e.preventDefault(), insertTex(tex)) }, label),
      ),
    )
  }
  const doSave = () => {
    const name = nameInput.value.trim()
    const latex = ta.value.trim()
    if (!name || !latex) return
    saveFormula(name, latex)
    saveRow.hidden = true
    tabIndex = TEMPLATES.length
    renderTabs()
    toast(`‘${esc(name)}’을 공식함에 저장했어요 · <b>\\공식 ${esc(name)}</b> 로 불러 쓰기`)
    ta.focus()
  }
  saveBtn.addEventListener('click', () => {
    if (!ta.value.trim()) return
    saveRow.hidden = false
    nameInput.value = ''
    nameInput.focus()
  })
  nameInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.isComposing) {
      e.preventDefault()
      doSave()
    } else if (e.key === 'Escape') {
      e.preventDefault()
      saveRow.hidden = true
      ta.focus()
    }
  })
  renderTabs()

  const node = () => (target ? editor.state.doc.nodeAt(target.pos) : null)

  function open(pos, created = false) {
    target = { pos, created }
    const n = node()
    if (!n || !/^math/.test(n.type.name)) {
      target = null
      return
    }
    ta.value = n.attrs.latex
    saveRow.hidden = true
    saveRow.hidden = true
    modeBtn.textContent = n.type.name === 'mathBlock' ? '문장 안 수식으로' : '한 줄 수식으로'
    refresh()
    pop.hidden = false
    const dom = editor.view.nodeDOM(pos)
    const r = (dom && dom.getBoundingClientRect?.()) || editor.view.coordsAtPos(pos)
    const w = pop.offsetWidth
    pop.style.left = `${Math.max(8, Math.min(window.innerWidth - w - 8, r.left))}px`
    const below = r.bottom + 8
    pop.style.top = `${below + pop.offsetHeight > window.innerHeight - 8 ? Math.max(8, r.top - pop.offsetHeight - 8) : below}px`
    setTimeout(() => ta.focus())
  }

  function closePop(apply) {
    if (!target) return
    const n = node()
    const { pos, created } = target
    target = null
    pop.hidden = true
    if (!n) return
    const latex = ta.value.trim()
    const tr = editor.state.tr
    if (apply && latex) {
      tr.setNodeMarkup(pos, undefined, { latex })
      editor.view.dispatch(tr)
      editor.commands.setTextSelection(pos + n.nodeSize)
    } else if ((apply && !latex) || (!apply && created && !n.attrs.latex)) {
      tr.delete(pos, pos + n.nodeSize)
      editor.view.dispatch(tr)
    } else {
      editor.commands.setTextSelection(pos + n.nodeSize)
    }
    editor.commands.focus()
  }

  ta.addEventListener('input', refresh)
  ta.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) {
      e.preventDefault()
      closePop(true)
    } else if (e.key === 'Escape') {
      e.preventDefault()
      closePop(false)
    }
  })
  okBtn.addEventListener('click', () => closePop(true))
  delBtn.addEventListener('click', () => {
    ta.value = ''
    closePop(true)
  })
  modeBtn.addEventListener('click', () => {
    // 문장 안 ↔ 한 줄 바꾸기
    const n = node()
    if (!n) return
    const latex = ta.value.trim()
    const pos = target.pos
    const s = editor.schema
    const tr = editor.state.tr
    let newPos
    if (n.type.name === 'mathInline') {
      const $pos = tr.doc.resolve(pos)
      const para = $pos.parent
      const container = $pos.node(-1)?.type.name
      if (container !== 'doc' && container !== 'boxSection') return
      if (para.childCount === 1) {
        const pPos = $pos.before()
        tr.replaceWith(pPos, pPos + para.nodeSize, s.nodes.mathBlock.create({ latex }))
        newPos = pPos
      } else {
        tr.delete(pos, pos + 1)
        const after = tr.mapping.map($pos.after())
        tr.insert(after, s.nodes.mathBlock.create({ latex }))
        newPos = after
      }
    } else {
      tr.replaceWith(pos, pos + n.nodeSize, s.nodes.paragraph.create(null, s.nodes.mathInline.create({ latex })))
      newPos = pos + 1
    }
    editor.view.dispatch(tr)
    target = null
    pop.hidden = true
    requestAnimationFrame(() => open(newPos))
  })
  document.addEventListener('mousedown', (e) => {
    if (target && !pop.contains(e.target)) closePop(true)
  })

  editor.on('editMath', ({ pos }) => open(pos))
  editor.on('insertMath', () => {
    const sel = editor.state.selection
    const text = sel.empty ? '' : editor.state.doc.textBetween(sel.from, sel.to)
    const pos = sel.from
    editor.chain().insertContent({ type: 'mathInline', attrs: { latex: text } }).run()
    requestAnimationFrame(() => open(pos, true))
  })
  return { open, isOpen: () => !!target }
}

// ───────── 문법 요약 ─────────
let cheatOpen = null
export function toggleCheatsheet() {
  if (cheatOpen) return cheatOpen()
  const rows = (list) => list.map(([a, b]) => `<tr><td><code>${esc(a)}</code></td><td>${b}</td></tr>`).join('')
  modal((box, close) => {
    const done = () => close(null)
    cheatOpen = done
    box.classList.add('wide')
    box.innerHTML = `
      <div class="modal-title">문법 요약 <span class="muted">· ⌘/ 로 열고 닫기</span></div>
      <div class="cheat">
        <div><h4>줄 맨 앞에서 치고 스페이스</h4><table>${rows([
          ['# 제목', '01. 챕터 제목 (<code>#5 제목</code>: 번호 지정)'],
          ['## 제목', '① 소제목 (<code>##17</code>: 번호 지정)'],
          ['### 제목', '1) 작은 제목 · 박스 안에서는 새 머리줄'],
          ['[box] 제목', '회색 머리줄 박스 (<code>[box:b]</code> 하늘)'],
          ['[/box]', '박스 나가기 (또는 ⌘↵)'],
          ['⇧↵ (박스 안)', '지금 줄 아래에 새 머리줄'],
          ['* 내용', '• 큰 항목'],
          ['- 내용', '- 하위 항목'],
          ['-> 내용', '→ 흐름·결과 줄'],
          ['1. 내용', '1) 번호 목록'],
          ['> 내용', '“강조 줄”'],
          ['%% 메모', '화면에만 보이는 메모'],
          ['$$ 식 $$', '가운데 한 줄 수식'],
          ['| a | b | ↵', '표 만들기'],
          ['[truth] A B | A⊕B ↵', '진리표 (식은 쉼표로 여러 개)'],
          ['---col / ---page', '다음 단 / 다음 쪽'],
        ])}</table></div>
        <div><h4>줄 안 표시</h4><table>${rows([
          ['**굵게**', '<b>굵게</b>'],
          ['__밑줄__', '<u>밑줄</u>'],
          ['==형광펜==', '<mark data-hl="y">노랑</mark> (=g= 초록, =b= 하늘, =p= 분홍, =o= 주황)'],
          ['{r:글자}', '<span data-tc="r">빨강</span> (b 파랑, g 초록, v 보라, s 회색)'],
          ['$O(n)$', '문장 안 수식'],
          ['`코드`', '변환하지 않는 글자'],
          ['\\xor  \\공식 RSA', '기호·내 공식 찾아 넣기 (↑↓ ↵)'],
          ['\\bin 10  \\hex 255', '1010₍₂₎ · 0xFF'],
        ])}</table>
        <h4>기호 자동 변환</h4><table>${rows([
          ['(1) (a) (ㄱ) (가)', '① ⓐ ㉠ ㉮'],
          ['(+) (x) (.) ||', '⊕ ⊗ ∘ ‖'],
          ['(o) (X) (v) (!) (*)', '○ × ✓ ※ ●'],
          ['-> <- => <-> <=>', '→ ← ⇒ ↔ ⇔'],
          ['!= <= >= ~=', '≠ ≤ ≥ ≈'],
          ['... ^-1 ^2', '… ⁻¹ ²'],
        ])}</table></div>
        <div><h4>단축키</h4><table>${rows([
          ['⌘S', '저장'], ['⌘P / ⌘⇧E', '인쇄 / PDF 저장'], ['⌘B ⌘I ⌘U', '굵게 · 기울임 · 밑줄'],
          ['⌘H', '형광펜 (마지막 색)'], ['⌥1 ~ ⌥5', '형광펜 색'], ['⌘⌥1 ~ ⌘⌥5', '글자색'],
          ['⌘M', '수식'], ['⌘.', '기호 검색'], ['⌘⇧B', '박스'], ['⌘↵', '박스 나가기'],
          ['Tab / ⇧Tab', '들여쓰기 / 내어쓰기'], ['⌘Z', '실행 취소 (자동 변환 취소)'],
          ['⌘⌥L / ⌘⌥K', '노트 목록 / 기호 팔레트'],
        ])}</table>
        <h4>박스 안에서</h4><table>${rows([
          ['머리줄에서 ↵', '내용 첫 줄로'],
          ['빈 줄에서 ↵', '새 머리줄'],
          ['빈 머리줄에서 ↵', '박스 나가기'],
        ])}</table></div>
      </div>
      <div class="modal-actions"><button class="btn primary" id="cheatClose">닫기</button></div>`
    box.querySelector('#cheatClose').onclick = done
    const onKey = (e) => {
      if (e.key === 'Escape' || (e.metaKey && e.key === '/')) {
        e.preventDefault()
        e.stopPropagation()
        done()
      }
    }
    document.addEventListener('keydown', onKey, true)
    return () => {
      document.removeEventListener('keydown', onKey, true)
      cheatOpen = null
    }
  })
}
