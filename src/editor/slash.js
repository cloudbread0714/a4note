// 줄 안 "\" 검색: 기호, 내 공식함(\공식 이름), 도우미 명령(\bin \hex \enc \dec \mod)
import { Extension } from '@tiptap/core'
import { Plugin, PluginKey } from '@tiptap/pm/state'
import { searchSymbols, findSymbolInfo } from './symbols.js'
import { listFormulas } from '../formulas.js'
import { renderLatex } from './nodeViews.js'

export const slashKey = new PluginKey('slashSearch')
const RECENT_KEY = 'a4note:recent-symbols'

/** 커서 앞 글자에서 "\명령 인자" 찾기 */
export function findSlashQuery(textBefore) {
  const m = /(^|[\s(（])\\([^\s\\$]*)(?: ([^\\$]*))?$/.exec(textBefore)
  if (!m) return null
  const before = textBefore.slice(0, m.index + m[1].length)
  if ((before.match(/\$/g) || []).length % 2 === 1) return null // 수식 $...$ 안
  return { offset: m.index + m[1].length, cmd: m[2], arg: m[3] ?? null, length: m[0].length - m[1].length }
}

/** 검색 결과 항목. insert: { text } 또는 { math } */
export function slashItems(cmd, arg) {
  const items = []
  const c = cmd.toLowerCase()
  const num = arg != null && /^\d+$/.test(arg.trim()) ? Number(arg.trim()) : null

  // 도우미 명령
  if ('bin'.startsWith(c) && c) {
    items.push(num != null ? { label: `${num.toString(2)}₍₂₎`, hint: `\\bin ${num} · 2진수`, insert: { text: `${num.toString(2)}₍₂₎` } } : { label: '\\bin 숫자', hint: '10진수 → 2진수 (예: \\bin 10)', insert: null, keep: 'bin ' })
  }
  if ('hex'.startsWith(c) && c) {
    items.push(num != null ? { label: `0x${num.toString(16).toUpperCase()}`, hint: `\\hex ${num} · 16진수`, insert: { text: `0x${num.toString(16).toUpperCase()}` } } : { label: '\\hex 숫자', hint: '10진수 → 16진수 (예: \\hex 255)', insert: null, keep: 'hex ' })
  }
  if ('enc'.startsWith(c) && c) items.push({ label: 'E_K(M)', hint: '\\enc · 암호화 틀', insert: { math: 'E_K(M)' } })
  if ('dec'.startsWith(c) && c) items.push({ label: 'D_K(C)', hint: '\\dec · 복호화 틀', insert: { math: 'D_K(C)' } })
  if ('mod'.startsWith(c) && c) items.push({ label: '≡ (mod n)', hint: '\\mod · 합동', insert: { text: '≡ (mod n)' } })

  // 내 공식함
  const formulas = listFormulas()
  if (c === '공식' || c === '공식함') {
    const q = (arg || '').trim().toLowerCase()
    for (const f of formulas.filter((f) => !q || f.name.toLowerCase().includes(q))) items.push({ label: f.name, hint: '내 공식', latex: f.latex, insert: { math: f.latex } })
    if (!formulas.length) items.push({ label: '공식함이 비어 있어요', hint: '수식 창(⌘M)에서 「공식함에 저장」', insert: null })
  } else if (c) {
    for (const f of formulas.filter((f) => f.name.toLowerCase().includes(c)).slice(0, 4)) items.push({ label: f.name, hint: '내 공식', latex: f.latex, insert: { math: f.latex } })
  }

  // 기호
  if (c && c !== '공식' && c !== '공식함') {
    for (const s of searchSymbols(c).slice(0, 10)) items.push({ label: s.ch, hint: s.name, symbol: true, insert: { text: s.ch } })
  }
  if (!c) {
    const recent = JSON.parse(localStorage.getItem(RECENT_KEY) || '["⊕","→","①","※","≠","○"]')
    for (const ch of recent.slice(0, 6)) items.push({ label: ch, hint: findSymbolInfo(ch)?.name || '최근 기호', symbol: true, insert: { text: ch } })
    items.push({ label: '\\공식 이름', hint: '내 공식함에서 불러오기', insert: null, keep: '공식 ' })
    items.push({ label: '\\bin 10', hint: '2진수로', insert: null, keep: 'bin ' })
    items.push({ label: '\\hex 255', hint: '16진수로', insert: null, keep: 'hex ' })
  }
  return items
}

export const SlashSearch = Extension.create({
  name: 'slashSearch',
  priority: 1000,

  addProseMirrorPlugins() {
    let st = null // { from, to, items, index }
    let dismissedAt = null
    let el = null

    const close = () => {
      st = null
      if (el) el.hidden = true
    }
    const choose = (view, item) => {
      if (!st || !item) return
      const { from, to } = st
      if (item.keep) {
        // 명령 이름만 채우고 계속 입력받기
        view.dispatch(view.state.tr.insertText(`\\${item.keep}`, from, to))
        return
      }
      if (!item.insert) return
      const tr = view.state.tr
      if (item.insert.math) tr.replaceWith(from, to, view.state.schema.nodes.mathInline.create({ latex: item.insert.math }))
      else tr.insertText(item.insert.text, from, to)
      view.dispatch(tr)
      if (item.symbol) {
        const recent = JSON.parse(localStorage.getItem(RECENT_KEY) || '[]')
        localStorage.setItem(RECENT_KEY, JSON.stringify([item.insert.text, ...recent.filter((c) => c !== item.insert.text)].slice(0, 12)))
      }
      close()
    }

    const render = (view) => {
      if (!el) {
        el = document.createElement('div')
        el.className = 'slash-pop'
        el.addEventListener('mousedown', (e) => {
          e.preventDefault()
          const row = e.target.closest('[data-i]')
          if (row && st) choose(view, st.items[Number(row.dataset.i)])
        })
        document.body.append(el)
      }
      el.hidden = false
      el.replaceChildren(
        ...st.items.map((it, i) => {
          const row = document.createElement('div')
          row.className = `slash-row ${i === st.index ? 'on' : ''} ${it.insert || it.keep ? '' : 'disabled'}`
          row.dataset.i = i
          const label = document.createElement('span')
          label.className = it.symbol ? 'slash-label sym' : 'slash-label'
          if (it.latex) renderLatex(label, it.latex, false)
          else label.textContent = it.label
          const hint = document.createElement('span')
          hint.className = 'slash-hint'
          hint.textContent = it.latex ? `${it.label} · ${it.hint}` : it.hint
          row.append(label, hint)
          return row
        }),
      )
      const c = view.coordsAtPos(st.to)
      const w = el.offsetWidth
      el.style.left = `${Math.min(window.innerWidth - w - 8, c.left)}px`
      const below = c.bottom + 6
      el.style.top = `${below + el.offsetHeight > window.innerHeight - 8 ? c.top - el.offsetHeight - 6 : below}px`
      el.querySelector('.on')?.scrollIntoView({ block: 'nearest' })
    }

    const update = (view) => {
      const { selection } = view.state
      if (!selection.empty || !view.hasFocus()) return close()
      const $from = selection.$from
      if (!$from.parent.isTextblock || $from.parent.type.spec.code) return close()
      const textBefore = $from.parent.textBetween(0, $from.parentOffset, undefined, '￼')
      const q = findSlashQuery(textBefore)
      if (!q) {
        dismissedAt = null
        return close()
      }
      const from = $from.start() + q.offset
      if (dismissedAt === from) return close()
      const items = slashItems(q.cmd, q.arg)
      if (!items.length) return close()
      const index = st && st.from === from ? Math.min(st.index, items.length - 1) : 0
      st = { from, to: $from.pos, items, index }
      render(view)
    }

    return [
      new Plugin({
        key: slashKey,
        view: () => ({
          update: (view) => update(view),
          destroy: () => el?.remove(),
        }),
        props: {
          handleKeyDown(view, event) {
            if (!st || event.isComposing) return false
            if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
              const n = st.items.length
              st.index = (st.index + (event.key === 'ArrowDown' ? 1 : n - 1)) % n
              render(view)
              return true
            }
            if (event.key === 'Enter' || event.key === 'Tab') {
              const item = st.items[st.index]
              if (!item?.insert && !item?.keep) return event.key === 'Tab'
              choose(view, item)
              return true
            }
            if (event.key === 'Escape') {
              dismissedAt = st.from
              close()
              return true
            }
            return false
          },
          handleDOMEvents: {
            blur: () => {
              setTimeout(close, 100)
              return false
            },
          },
        },
      }),
    ]
  },
})
