// 자동 번호: 챕터 01. / 소제목 ① / 작은 제목 1) / 번호 목록 1) / 박스 머리줄 1) / 그림 N.
import { Plugin, PluginKey } from '@tiptap/pm/state'
import { Decoration, DecorationSet } from '@tiptap/pm/view'
import { Extension } from '@tiptap/core'
import { circled } from './symbols.js'

const pad2 = (n) => String(n).padStart(2, '0')

/**
 * 문서를 훑어 번호를 매긴다.
 * @returns {{pos:number, size:number, num:string, empty?:boolean}[]}
 */
export function computeNumbers(doc, meta = {}) {
  const out = []
  let chapter = (meta.chapterStart ?? 1) - 1
  let sub = (meta.subStart ?? 1) - 1
  let small = 0
  let figure = 0

  // 한 컨테이너(문서, 박스 칸, 표 칸) 안에서 번호 목록 세기
  const walkContainer = (node, basePos) => {
    let counters = []
    node.forEach((child, offset) => {
      const pos = basePos + offset
      const t = child.type.name
      if (t === 'paragraph') {
        const { marker, indent } = child.attrs
        if (marker === 'num') {
          counters.length = indent + 1
          counters[indent] = (counters[indent] || 0) + 1
          out.push({ pos, size: child.nodeSize, num: `${counters[indent]})` })
        } else if (marker) {
          counters.length = indent
        } else {
          counters = []
        }
        return
      }
      counters = []
      if (t === 'heading') {
        const { level, start } = child.attrs
        if (level === 1) {
          chapter = start ?? chapter + 1
          small = 0
          out.push({ pos, size: child.nodeSize, num: `${pad2(chapter)}.` })
        } else if (level === 2) {
          sub = start ?? sub + 1
          small = 0
          out.push({ pos, size: child.nodeSize, num: circled(sub) })
        } else {
          small += 1
          out.push({ pos, size: child.nodeSize, num: `${small})` })
        }
      } else if (t === 'box') {
        let i = 0
        child.forEach((sec, secOff) => {
          i += 1
          const secPos = pos + 1 + secOff
          const head = sec.firstChild
          out.push({ pos: secPos + 1, size: head.nodeSize, num: `${i})` })
          // 머리줄 다음 내용
          let counters2 = []
          sec.forEach((c, cOff, idx) => {
            if (idx === 0) return
            const cPos = secPos + 1 + cOff
            visitInner(c, cPos, () => counters2, (v) => (counters2 = v))
          })
        })
      } else if (t === 'table') {
        child.descendants((cell, cellOff) => {
          if (cell.type.name === 'tableCell' || cell.type.name === 'tableHeader') {
            walkContainer(cell, pos + 1 + cellOff + 1)
            return false
          }
          return true
        })
      } else if (t === 'figure') {
        figure += 1
        out.push({ pos, size: child.nodeSize, num: `그림 ${figure}.`, empty: child.content.size === 0 })
      }
    })
  }

  // 박스 안 한 블록 처리 (번호 목록 카운터 공유)
  const visitInner = (child, pos, getC, setC) => {
    const t = child.type.name
    if (t === 'paragraph') {
      const { marker, indent } = child.attrs
      const counters = getC()
      if (marker === 'num') {
        counters.length = indent + 1
        counters[indent] = (counters[indent] || 0) + 1
        out.push({ pos, size: child.nodeSize, num: `${counters[indent]})` })
      } else if (marker) counters.length = indent
      else setC([])
      return
    }
    setC([])
    if (t === 'figure') {
      figure += 1
      out.push({ pos, size: child.nodeSize, num: `그림 ${figure}.`, empty: child.content.size === 0 })
    } else if (t === 'table') {
      child.descendants((cell, cellOff) => {
        if (cell.type.name === 'tableCell' || cell.type.name === 'tableHeader') {
          walkContainer(cell, pos + 1 + cellOff + 1)
          return false
        }
        return true
      })
    }
  }

  walkContainer(doc, 0)
  return out
}

export const numberingKey = new PluginKey('numbering')

/** meta 는 getMeta() 로 읽는다. 바뀌면 tr.setMeta(numberingKey, true) 로 다시 계산 */
export const Numbering = Extension.create({
  name: 'numbering',
  addOptions() {
    return { getMeta: () => ({}) }
  },
  addProseMirrorPlugins() {
    const getMeta = this.options.getMeta
    const build = (doc) =>
      DecorationSet.create(
        doc,
        computeNumbers(doc, getMeta()).map((n) => {
          const attrs = { 'data-num': n.num }
          if (n.num.startsWith('그림')) attrs.style = `--fignum: "${n.num}"`
          if (n.empty) attrs['data-empty'] = ''
          return Decoration.node(n.pos, n.pos + n.size, attrs)
        }),
      )
    return [
      new Plugin({
        key: numberingKey,
        state: {
          init: (_, state) => build(state.doc),
          apply: (tr, old) => (tr.docChanged || tr.getMeta(numberingKey) ? build(tr.doc) : old),
        },
        props: {
          decorations(state) {
            return numberingKey.getState(state)
          },
        },
      }),
    ]
  },
})
