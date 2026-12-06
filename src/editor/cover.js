// 가리기 모드: 빨간 글씨({r:…})를 가려서 보여 주고, 누르면 하나씩 보인다 (화면 전용, 인쇄에는 영향 없음)
import { Extension } from '@tiptap/core'
import { Plugin, PluginKey } from '@tiptap/pm/state'
import { Decoration, DecorationSet } from '@tiptap/pm/view'

export const coverKey = new PluginKey('cover')

/** 빨간 글씨 구간 찾기 (이어진 텍스트는 한 구간) */
export function findCoverRanges(doc, color = 'r') {
  const ranges = []
  doc.descendants((node, pos) => {
    if (!node.isText) return true
    const red = node.marks.some((m) => m.type.name === 'textColor' && m.attrs.color === color)
    if (!red) return false
    const last = ranges[ranges.length - 1]
    if (last && last.to === pos) last.to = pos + node.nodeSize
    else ranges.push({ from: pos, to: pos + node.nodeSize })
    return false
  })
  return ranges
}

function build(doc, st) {
  if (!st.on) return DecorationSet.empty
  const decos = findCoverRanges(doc).map((r) => {
    const shown = st.revealed.some((x) => x < r.to && x >= r.from)
    return Decoration.inline(r.from, r.to, { class: shown ? 'cover-shown' : 'cover-hidden' })
  })
  return DecorationSet.create(doc, decos)
}

export const CoverMode = Extension.create({
  name: 'coverMode',

  addCommands() {
    return {
      setCoverMode:
        (on) =>
        ({ tr, dispatch }) => {
          if (dispatch) dispatch(tr.setMeta(coverKey, { on, revealed: [] }))
          return true
        },
      revealAllCovers:
        (show) =>
        ({ state, tr, dispatch }) => {
          const revealed = show ? findCoverRanges(state.doc).map((r) => r.from) : []
          if (dispatch) dispatch(tr.setMeta(coverKey, { ...coverKey.getState(state).st, revealed }))
          return true
        },
    }
  },

  addProseMirrorPlugins() {
    return [
      new Plugin({
        key: coverKey,
        state: {
          init: (_, state) => {
            const st = { on: false, revealed: [] }
            return { st, decos: build(state.doc, st) }
          },
          apply(tr, old, _o, state) {
            const meta = tr.getMeta(coverKey)
            if (meta) return { st: meta, decos: build(state.doc, meta) }
            if (!old.st.on) return old
            if (!tr.docChanged) return old
            const st = { ...old.st, revealed: old.st.revealed.map((p) => tr.mapping.map(p)) }
            return { st, decos: build(state.doc, st) }
          },
        },
        props: {
          decorations: (state) => coverKey.getState(state).decos,
          handleClickOn(view, pos, _node, _nodePos, event) {
            const { st } = coverKey.getState(view.state)
            if (!st.on) return false
            const target = event.target.closest?.('.cover-hidden, .cover-shown')
            if (!target) return false
            const r = findCoverRanges(view.state.doc).find((x) => pos >= x.from && pos <= x.to)
            if (!r) return false
            const isShown = st.revealed.some((x) => x < r.to && x >= r.from)
            const revealed = isShown ? st.revealed.filter((x) => !(x < r.to && x >= r.from)) : [...st.revealed, r.from]
            view.dispatch(view.state.tr.setMeta(coverKey, { ...st, revealed }))
            return false
          },
        },
      }),
    ]
  },
})

export const isCoverOn = (state) => coverKey.getState(state)?.st.on
