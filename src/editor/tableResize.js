// 표 열 너비: 칸 오른쪽 경계를 끌어 조절
// 표는 행마다 따로 배치되므로(layout.js) colgroup 대신 칸마다 width:% 를 준다.
// 너비는 칸의 colwidth(px) 비율로 저장한다.
import { Plugin, PluginKey } from '@tiptap/pm/state'
import { Decoration, DecorationSet } from '@tiptap/pm/view'
import { TableMap } from '@tiptap/pm/tables'
import { Extension } from '@tiptap/core'

export const tableResizeKey = new PluginKey('tableResize')
const EDGE = 5 // 경계에서 이만큼(px) 안이면 끌기
const MIN_COL = 24

const isCell = (node) => ['cell', 'header_cell'].includes(node?.type.spec.tableRole)

/** 표 노드 → 열 너비 배열(px 비율) 또는 null(모두 같은 너비) */
export function columnWidths(table) {
  const map = TableMap.get(table)
  const widths = new Array(map.width).fill(null)
  for (let i = 0; i < map.map.length; i++) {
    const col = i % map.width
    if (widths[col] != null) continue
    const cellPos = map.map[i]
    const rect = map.findCell(cellPos)
    const cw = table.nodeAt(cellPos)?.attrs.colwidth
    if (cw && cw[col - rect.left]) widths[col] = cw[col - rect.left]
  }
  return widths.every((w) => w > 0) ? widths : null
}

/** 표의 칸마다 (칸 위치, 칸, 열 범위) */
function eachCell(table, fn) {
  const map = TableMap.get(table)
  const seen = new Set()
  for (const cellPos of map.map) {
    if (seen.has(cellPos)) continue
    seen.add(cellPos)
    fn(cellPos, table.nodeAt(cellPos), map.findCell(cellPos))
  }
}

function cellDecorations(doc, drag) {
  const decos = []
  doc.descendants((node, pos) => {
    if (node.type.spec.tableRole !== 'table') return true
    const widths = drag?.tablePos === pos ? drag.widths : columnWidths(node)
    if (!widths) return true
    const total = widths.reduce((a, b) => a + b, 0)
    eachCell(node, (cellPos, cell, rect) => {
      const w = widths.slice(rect.left, rect.right).reduce((a, b) => a + b, 0)
      const from = pos + 1 + cellPos
      decos.push(Decoration.node(from, from + cell.nodeSize, { style: `width:${((w / total) * 100).toFixed(3)}%` }))
    })
    return true
  })
  return DecorationSet.create(doc, decos)
}

/** DOM 칸 → { tablePos, table, map, col(칸의 오른쪽 열 번호) } */
function cellInfo(view, cellEl) {
  let pos
  try {
    pos = view.posAtDOM(cellEl, 0)
  } catch {
    return null
  }
  const $pos = view.state.doc.resolve(pos)
  for (let d = $pos.depth; d > 1; d--) {
    if (!isCell($pos.node(d))) continue
    const table = $pos.node(d - 2)
    if (table?.type.spec.tableRole !== 'table') return null
    const tablePos = $pos.before(d - 2)
    const map = TableMap.get(table)
    const rect = map.findCell($pos.before(d) - tablePos - 1)
    return { tablePos, table, map, col: rect.right - 1 }
  }
  return null
}

/** 마우스가 칸의 오른쪽 경계(마지막 열 제외) 위인가 */
function edgeCell(view, e) {
  const cellEl = e.target?.closest?.('td, th')
  if (!cellEl || !view.dom.contains(cellEl) || !cellEl.nextElementSibling) return null
  const r = cellEl.getBoundingClientRect()
  return Math.abs(e.clientX - r.right) <= EDGE ? cellEl : null
}

function setColwidths(tr, tablePos, table, widths) {
  eachCell(table, (cellPos, cell, rect) => {
    tr.setNodeMarkup(tablePos + 1 + cellPos, null, { ...cell.attrs, colwidth: widths ? widths.slice(rect.left, rect.right) : null })
  })
  return tr
}

export const TableResize = Extension.create({
  name: 'tableResize',
  addProseMirrorPlugins() {
    let hover = false
    const setHover = (view, on) => {
      if (on === hover) return
      hover = on
      view.dom.classList.toggle('col-resize', on)
    }
    return [
      new Plugin({
        key: tableResizeKey,
        state: {
          init: (_, state) => ({ drag: null, decos: cellDecorations(state.doc, null) }),
          apply(tr, old, _o, state) {
            const meta = tr.getMeta(tableResizeKey)
            if (meta === undefined && !tr.docChanged) return old
            const drag = meta !== undefined ? meta : old.drag
            return { drag, decos: cellDecorations(state.doc, drag) }
          },
        },
        props: {
          decorations: (state) => tableResizeKey.getState(state).decos,
          handleDOMEvents: {
            mousemove(view, e) {
              if (!tableResizeKey.getState(view.state).drag) setHover(view, !!edgeCell(view, e))
              return false
            },
            mouseleave(view) {
              setHover(view, false)
              return false
            },
            mousedown(view, e) {
              if (e.button !== 0) return false
              const cellEl = edgeCell(view, e)
              const info = cellEl && cellInfo(view, cellEl)
              if (!info) return false
              e.preventDefault()
              const { tablePos, table, map, col } = info
              const rowW = cellEl.closest('tr').getBoundingClientRect().width || 1
              const saved = columnWidths(table)
              const scale = saved ? rowW / saved.reduce((a, b) => a + b, 0) : 1
              const start = saved ? saved.map((w) => w * scale) : new Array(map.width).fill(rowW / map.width)
              const pairW = start[col] + start[col + 1]
              const startX = e.clientX
              let widths = null
              document.body.classList.add('col-resizing')
              const move = (ev) => {
                const left = Math.max(MIN_COL, Math.min(pairW - MIN_COL, start[col] + ev.clientX - startX))
                widths = start.slice()
                widths[col] = left
                widths[col + 1] = pairW - left
                view.dispatch(view.state.tr.setMeta(tableResizeKey, { tablePos, widths }))
              }
              const up = () => {
                window.removeEventListener('mousemove', move)
                window.removeEventListener('mouseup', up)
                document.body.classList.remove('col-resizing')
                setHover(view, false)
                const tr = view.state.tr.setMeta(tableResizeKey, null)
                if (widths && view.state.doc.nodeAt(tablePos) === table) {
                  setColwidths(tr, tablePos, table, widths.map((w) => Math.round(w)))
                }
                view.dispatch(tr)
              }
              window.addEventListener('mousemove', move)
              window.addEventListener('mouseup', up)
              return true
            },
            dblclick(view, e) {
              // 경계를 두 번 누르면 열 너비를 모두 같게
              const cellEl = edgeCell(view, e)
              const info = cellEl && cellInfo(view, cellEl)
              if (!info) return false
              e.preventDefault()
              view.dispatch(setColwidths(view.state.tr, info.tablePos, info.table, null))
              return true
            },
          },
        },
      }),
    ]
  },
})
