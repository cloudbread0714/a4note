// 자동 서식(입력 규칙), 노트 명령, 단축키
import { Extension, InputRule } from '@tiptap/core'
import { TextSelection } from '@tiptap/pm/state'
import { Fragment } from '@tiptap/pm/model'
import { matchSymbol } from './symbols.js'
import { truthTable } from './truth.js'

const MAX_INDENT = 4

// ───────── 도움 함수 ─────────

/** 선택 위치를 감싼 가장 가까운 type 노드의 깊이 */
function findDepth($pos, name) {
  for (let d = $pos.depth; d > 0; d--) if ($pos.node(d).type.name === name) return d
  return -1
}

/** paraPos(문단 앞 위치)의 문단을 새 박스 칸의 머리줄로 바꾸고, 뒤 블록들을 새 칸으로 옮긴다 */
function splitSectionAt(tr, paraPos, schema) {
  const $p = tr.doc.resolve(paraPos)
  const section = $p.parent
  if (section.type.name !== 'boxSection') return false
  const index = $p.index()
  const sectionPos = $p.before()
  const before = []
  const after = []
  section.forEach((child, _o, i) => {
    if (i < index) before.push(child)
    else if (i > index) after.push(child)
  })
  const para = section.child(index)
  const head = schema.nodes.boxHead.create(null, para.content)
  const sec1 = section.type.create(section.attrs, before)
  const sec2 = section.type.create(null, [head, ...after])
  tr.replaceWith(sectionPos, sectionPos + section.nodeSize, [sec1, sec2])
  tr.setSelection(TextSelection.create(tr.doc, sectionPos + sec1.nodeSize + 2))
  return true
}

/** 박스(boxPos) 뒤에 빈 문단을 만들고 커서를 옮긴다 */
function exitBox(tr, boxPos, schema) {
  const box = tr.doc.nodeAt(boxPos)
  if (!box) return false
  const after = boxPos + box.nodeSize
  const next = tr.doc.nodeAt(after)
  if (next && next.type.name === 'paragraph' && next.content.size === 0) {
    tr.setSelection(TextSelection.create(tr.doc, after + 1))
  } else {
    tr.insert(after, schema.nodes.paragraph.create())
    tr.setSelection(TextSelection.create(tr.doc, after + 1))
  }
  return true
}

function lineRule(find, handler) {
  return new InputRule({
    find,
    handler: ({ state, range, match }) => {
      const $from = state.doc.resolve(range.from)
      if ($from.parentOffset !== 0) return null
      return handler({ state, tr: state.tr, range, match, $from, schema: state.schema })
    },
  })
}

function setParagraphAttrs(tr, $from, attrs) {
  const pos = $from.before()
  tr.setNodeMarkup(pos, undefined, { ...$from.parent.attrs, ...attrs })
}

function delimited(regex, closeLen, build) {
  // build(match) → { open: 여는 구분자 길이, inner: 안쪽 글자, mark }
  return new InputRule({
    find: regex,
    handler: ({ state, range, match }) => {
      const tr = state.tr
      const { open, inner, mark } = build(match, state.schema)
      const start = range.to - (open + inner.length + closeLen)
      const innerStart = start + open
      const innerEnd = innerStart + inner.length
      tr.delete(innerEnd, range.to)
      tr.delete(start, innerStart)
      tr.addMark(start, start + inner.length, mark)
      tr.removeStoredMark(mark.type)
    },
  })
}

// ───────── 입력 규칙 ─────────
function buildInputRules(ext) {
  const editor = ext.editor
  const notify = (from, to) => editor.emit('autoConvert', { from, to })
  const rules = []

  // # 챕터 / ## 소제목 (박스 밖에서만). #5 처럼 번호 지정
  rules.push(
    lineRule(/^(#{1,2})(\d{1,2})?\s$/, ({ tr, range, match, $from, schema }) => {
      if ($from.depth !== 1 || $from.parent.type.name !== 'paragraph') return null
      const level = match[1].length
      tr.delete(range.from, range.to)
      tr.setNodeMarkup($from.before(), schema.nodes.heading, { level, start: match[2] ? Number(match[2]) : null })
    }),
  )
  // ### : 박스 안이면 새 머리줄, 밖이면 작은 제목
  rules.push(
    lineRule(/^###\s$/, ({ tr, range, $from, schema }) => {
      if ($from.parent.type.name !== 'paragraph') return null
      if ($from.node(-1)?.type.name === 'boxSection') {
        tr.delete(range.from, range.to)
        splitSectionAt(tr, $from.before(), schema)
        return
      }
      if ($from.depth !== 1) return null
      tr.delete(range.from, range.to)
      tr.setNodeMarkup($from.before(), schema.nodes.heading, { level: 3, start: null })
    }),
  )
  // [box] / [box:b]
  rules.push(
    lineRule(/^\[box(?::(gray|b|y|p))?\]\s$/, ({ tr, range, match, $from, schema }) => {
      if ($from.parent.type.name !== 'paragraph') return null
      if ($from.node(-1)?.type.name === 'boxSection') {
        // 박스 안에서 [box] 는 새 머리줄로
        tr.delete(range.from, range.to)
        splitSectionAt(tr, $from.before(), schema)
        return
      }
      if ($from.depth !== 1) return null
      tr.delete(range.from, range.to)
      const blockPos = $from.before()
      const para = tr.doc.nodeAt(blockPos)
      const box = schema.nodes.box.create(
        { color: match[1] || 'gray' },
        schema.nodes.boxSection.create(null, schema.nodes.boxHead.create(null, para.content)),
      )
      tr.replaceWith(blockPos, blockPos + para.nodeSize, box)
      tr.setSelection(TextSelection.create(tr.doc, blockPos + 3))
    }),
  )
  // [/box] : 박스 나가기
  rules.push(
    lineRule(/^\[\/box\]$/, ({ tr, $from, schema }) => {
      const d = findDepth($from, 'box')
      if (d < 0 || $from.parent.type.name !== 'paragraph') return null
      const boxPos = $from.before(d)
      const paraPos = $from.before()
      tr.delete(paraPos, paraPos + $from.parent.nodeSize)
      exitBox(tr, boxPos, schema)
    }),
  )
  // 목록 기호
  const markerRule = (re, marker) =>
    lineRule(re, ({ tr, range, $from }) => {
      if ($from.parent.type.name !== 'paragraph') return null
      tr.delete(range.from, range.to)
      setParagraphAttrs(tr, $from, { marker, kind: null })
    })
  rules.push(markerRule(/^\*\s$/, 'bullet'))
  rules.push(markerRule(/^-\s$/, 'dash'))
  rules.push(markerRule(/^(?:->|→)\s$/, 'arrow'))
  rules.push(markerRule(/^\d{1,2}[.)]\s$/, 'num'))
  // > 강조 줄, %% 메모
  const kindRule = (re, kind) =>
    lineRule(re, ({ tr, range, $from }) => {
      if ($from.parent.type.name !== 'paragraph') return null
      tr.delete(range.from, range.to)
      setParagraphAttrs(tr, $from, { kind, marker: null })
    })
  rules.push(kindRule(/^>\s$/, 'quote'))
  rules.push(kindRule(/^%%\s$/, 'memo'))
  // ---col / ---page
  rules.push(
    lineRule(/^---(col|page)$/, ({ tr, match, $from, schema }) => {
      if ($from.depth !== 1 || $from.parent.type.name !== 'paragraph') return null
      const blockPos = $from.before()
      const para = $from.parent
      tr.replaceWith(blockPos, blockPos + para.nodeSize, [
        schema.nodes.pageBreak.create({ kind: match[1] }),
        schema.nodes.paragraph.create(),
      ])
      tr.setSelection(TextSelection.create(tr.doc, blockPos + 2))
    }),
  )
  // $$ 수식 $$ (줄 전체) → 한 줄 수식
  rules.push(
    lineRule(/^\$\$([^$]+)\$\$$/, ({ tr, match, $from, schema }) => {
      const para = $from.parent
      if (para.type.name !== 'paragraph') return null
      const container = $from.node(-1).type.name
      if (container !== 'doc' && container !== 'boxSection') return null
      const blockPos = $from.before()
      const rest = para.content.cut(match[0].length)
      tr.replaceWith(blockPos, blockPos + para.nodeSize, [
        schema.nodes.mathBlock.create({ latex: match[1].trim() }),
        schema.nodes.paragraph.create({ marker: null, indent: para.attrs.indent }, rest),
      ])
      const after = blockPos + 1
      tr.setSelection(TextSelection.create(tr.doc, after + 1))
    }),
  )
  // $ 수식 $ → 문장 안 수식
  rules.push(
    new InputRule({
      find: /(?:^|[^$\\])\$([^$\s](?:[^$]*[^$\s])?)\$$/,
      handler: ({ state, range, match }) => {
        const len = match[1].length + 2
        const start = range.to - len
        state.tr.replaceWith(start, range.to, state.schema.nodes.mathInline.create({ latex: match[1] }))
      },
    }),
  )
  // 마크: **굵게** __밑줄__ *기울임* ==형광펜== =g=형광펜== {r:글자색}
  rules.push(delimited(/\*\*([^*]+)\*\*$/, 2, (m, s) => ({ open: 2, inner: m[1], mark: s.marks.bold.create() })))
  rules.push(delimited(/__([^_]+)__$/, 2, (m, s) => ({ open: 2, inner: m[1], mark: s.marks.underline.create() })))
  rules.push(delimited(/(?:^|[^*])\*([^*\s](?:[^*]*[^*\s])?)\*$/, 1, (m, s) => ({ open: 1, inner: m[1], mark: s.marks.italic.create() })))
  rules.push(
    delimited(/(?:^|[^=])=([gbpoy]?)=([^=]+)==$/, 2, (m, s) => ({
      open: 2 + m[1].length,
      inner: m[2],
      mark: s.marks.highlight.create({ color: m[1] || 'y' }),
    })),
  )
  rules.push(
    delimited(/\{([rbgvs]):([^{}]+)\}$/, 1, (m, s) => ({ open: 3, inner: m[2], mark: s.marks.textColor.create({ color: m[1] }) })),
  )
  // 기호 자동 변환 (설정에서 끌 수 있음)
  rules.push(
    new InputRule({
      find: (text) => {
        if (!ext.options.isSymbolsOn()) return null
        const r = matchSymbol(text)
        if (!r) return null
        return { index: r.index, text: r.source, data: r }
      },
      handler: ({ state, range, match }) => {
        const r = match.data
        state.tr.insertText(r.text, range.from, range.to)
        notify(r.source, r.text)
      },
    }),
  )
  return rules
}

// ───────── 블록 단위 동작 ─────────

/** 선택 범위의 문단들 들여쓰기 ±1 */
function shiftIndent(state, dispatch, delta) {
  const { from, to } = state.selection
  const tr = state.tr
  let changed = false
  state.doc.nodesBetween(from, to, (node, pos, parent) => {
    if (node.type.name !== 'paragraph') return true
    if (parent?.type.name === 'tableCell' || parent?.type.name === 'tableHeader') return false
    const indent = Math.max(0, Math.min(MAX_INDENT, node.attrs.indent + delta))
    let marker = node.attrs.marker
    if (delta > 0 && marker === 'bullet') marker = 'dash'
    const inBox = parent?.type.name === 'boxSection'
    if (delta < 0 && indent === 0 && marker === 'dash' && !inBox) marker = 'bullet'
    if (indent !== node.attrs.indent || marker !== node.attrs.marker) {
      tr.setNodeMarkup(pos, undefined, { ...node.attrs, indent, marker })
      changed = true
    }
    return false
  })
  if (changed && dispatch) dispatch(tr)
  return true
}

/** Enter 특수 처리. 처리하면 true */
function handleEnter(editor) {
  const { state } = editor
  const { selection, schema } = state
  if (!selection.empty) return false
  const $from = selection.$from
  const node = $from.parent
  const tr = state.tr

  // 진리표: [truth] A B | A⊕B 입력 후 Enter
  if (node.type.name === 'paragraph' && /^\[truth\]/i.test(node.textContent.trim())) {
    const container = $from.node(-1).type.name
    if (container !== 'doc' && container !== 'boxSection') return false
    let rows
    try {
      rows = truthTable(node.textContent)
    } catch (e) {
      editor.emit('notice', { message: e.message })
      return true
    }
    const cell = (type, v) => type.create(null, schema.nodes.paragraph.create(null, v ? schema.text(v) : null))
    const table = schema.nodes.table.create(null, rows.map((r, i) => schema.nodes.tableRow.create(null, r.map((v) => cell(i === 0 ? schema.nodes.tableHeader : schema.nodes.tableCell, v)))))
    const blockPos = $from.before()
    tr.replaceWith(blockPos, blockPos + node.nodeSize, [table, schema.nodes.paragraph.create()])
    tr.setSelection(TextSelection.create(tr.doc, blockPos + table.nodeSize + 1))
    editor.view.dispatch(tr.scrollIntoView())
    return true
  }

  // 파이프 표: | a | b | 입력 후 Enter
  if (node.type.name === 'paragraph' && $from.parentOffset === node.content.size) {
    const text = node.textContent.trim()
    const container = $from.node(-1).type.name
    if (/^\|.*\|$/.test(text) && text.length > 2 && (container === 'doc' || container === 'boxSection')) {
      const cells = text.slice(1, -1).split('|').map((c) => c.trim())
      const mkRow = (type, values) =>
        schema.nodes.tableRow.create(null, values.map((v) => type.create(null, schema.nodes.paragraph.create(null, v ? schema.text(v) : null))))
      const table = schema.nodes.table.create(null, [
        mkRow(schema.nodes.tableHeader, cells),
        mkRow(schema.nodes.tableCell, cells.map(() => '')),
      ])
      const blockPos = $from.before()
      tr.replaceWith(blockPos, blockPos + node.nodeSize, [table, schema.nodes.paragraph.create()])
      // 둘째 줄 첫 칸으로
      const rowPos = blockPos + 1 + table.child(0).nodeSize
      tr.setSelection(TextSelection.create(tr.doc, rowPos + 3))
      editor.view.dispatch(tr.scrollIntoView())
      return true
    }
  }

  // 박스 머리줄
  if (node.type.name === 'boxHead') {
    const sectionDepth = $from.depth - 1
    const section = $from.node(sectionDepth)
    const sectionIndex = $from.index(sectionDepth - 1)
    // 빈 머리줄 + 내용 없음 + 첫 칸이 아님 → 박스 나가기
    if (node.content.size === 0 && section.childCount === 1 && sectionIndex > 0) {
      const boxPos = $from.before(sectionDepth - 1)
      const secPos = $from.before(sectionDepth)
      tr.delete(secPos, secPos + section.nodeSize)
      exitBox(tr, boxPos, schema)
      editor.view.dispatch(tr.scrollIntoView())
      return true
    }
    // 머리줄 → 아래 내용 첫 줄로 (커서 뒤 글자는 내용으로 내려감)
    const headEnd = $from.end()
    const rest = node.content.cut($from.parentOffset)
    tr.delete($from.pos, headEnd)
    const insertPos = tr.mapping.map(headEnd) + 1
    tr.insert(insertPos, schema.nodes.paragraph.create({ marker: 'dash' }, rest))
    tr.setSelection(TextSelection.create(tr.doc, insertPos + 1))
    editor.view.dispatch(tr.scrollIntoView())
    return true
  }

  if (node.type.name !== 'paragraph') return false
  const empty = node.content.size === 0

  // 빈 목록 줄: 내어쓰기 → 기호 없애기
  if (empty && (node.attrs.marker || node.attrs.indent > 0 || node.attrs.kind)) {
    const inBoxTop = $from.node(-1).type.name === 'boxSection' && node.attrs.indent === 0
    if (!inBoxTop || !node.attrs.marker) {
      if (node.attrs.indent > 0) return shiftIndent(state, editor.view.dispatch, -1)
      tr.setNodeMarkup($from.before(), undefined, { ...node.attrs, marker: null, kind: null })
      editor.view.dispatch(tr)
      return true
    }
  }

  // 박스 안 빈 줄에서 Enter → 새 머리줄
  if (empty && $from.node(-1).type.name === 'boxSection' && node.attrs.indent === 0) {
    splitSectionAt(tr, $from.before(), schema)
    editor.view.dispatch(tr.scrollIntoView())
    return true
  }
  return false
}

/** Backspace 특수 처리 (줄 맨 앞) */
function handleBackspace(editor) {
  const { state } = editor
  const { selection, schema } = state
  if (!selection.empty) return false
  const $from = selection.$from
  if ($from.parentOffset !== 0) return false
  const node = $from.parent
  const tr = state.tr

  if (node.type.name === 'paragraph') {
    if (node.attrs.marker || node.attrs.kind) {
      tr.setNodeMarkup($from.before(), undefined, { ...node.attrs, marker: null, kind: null })
      editor.view.dispatch(tr)
      return true
    }
    if (node.attrs.indent > 0) return shiftIndent(state, editor.view.dispatch, -1)
    return false
  }
  if (node.type.name === 'heading') {
    tr.setNodeMarkup($from.before(), schema.nodes.paragraph, {})
    editor.view.dispatch(tr)
    return true
  }
  if (node.type.name === 'boxHead') {
    const sectionDepth = $from.depth - 1
    const section = $from.node(sectionDepth)
    const box = $from.node(sectionDepth - 1)
    const sectionIndex = $from.index(sectionDepth - 1)
    const boxPos = $from.before(sectionDepth - 1)
    if (sectionIndex > 0) {
      // 앞 칸과 합치기: 머리줄 글자는 문단으로
      const prev = box.child(sectionIndex - 1)
      const secPos = $from.before(sectionDepth)
      const moved = []
      if (node.content.size) moved.push(schema.nodes.paragraph.create(null, node.content))
      section.forEach((c, _o, i) => i > 0 && moved.push(c))
      const merged = prev.type.create(prev.attrs, prev.content.append(Fragment.from(moved)))
      const prevPos = secPos - prev.nodeSize
      tr.replaceWith(prevPos, secPos + section.nodeSize, merged)
      const joint = prevPos + prev.nodeSize - 1
      tr.setSelection(node.content.size ? TextSelection.create(tr.doc, joint + 1) : TextSelection.near(tr.doc.resolve(joint), -1))
      editor.view.dispatch(tr)
      return true
    }
    // 첫 머리줄이 비어 있고 박스 내용도 없으면 박스를 문단으로
    if (box.childCount === 1 && section.childCount === 1 && node.content.size === 0) {
      tr.replaceWith(boxPos, boxPos + box.nodeSize, schema.nodes.paragraph.create())
      tr.setSelection(TextSelection.create(tr.doc, boxPos + 1))
      editor.view.dispatch(tr)
      return true
    }
    return true // 첫 머리줄 맨 앞에서는 박스를 깨지 않음
  }
  return false
}

// ───────── 확장 ─────────
export const NoteBehavior = Extension.create({
  name: 'noteBehavior',
  priority: 200,

  addOptions() {
    return { isSymbolsOn: () => true }
  },

  addStorage() {
    return { lastHighlight: 'y' }
  },

  addInputRules() {
    return buildInputRules(this)
  },

  addCommands() {
    return {
      setBlockStyle:
        (style) =>
        ({ state, tr, dispatch }) => {
          const { from, to } = state.selection
          const s = state.schema
          state.doc.nodesBetween(from, to, (node, pos, parent) => {
            if (!node.isTextblock) return true
            if (node.type.name === 'boxHead') return false
            const topLevel = parent === state.doc
            const name = node.type.name
            if (style === 'chapter' || style === 'sub' || style === 'small') {
              if (!topLevel || (name !== 'paragraph' && name !== 'heading')) return false
              const level = { chapter: 1, sub: 2, small: 3 }[style]
              tr.setNodeMarkup(pos, s.nodes.heading, { level, start: name === 'heading' ? node.attrs.start : null })
            } else if (name === 'heading') {
              tr.setNodeMarkup(pos, s.nodes.paragraph, { kind: style === 'body' ? null : style })
            } else if (name === 'paragraph') {
              tr.setNodeMarkup(pos, undefined, { ...node.attrs, kind: style === 'body' ? null : style, marker: style === 'body' ? node.attrs.marker : null })
            }
            return false
          })
          if (dispatch) dispatch(tr)
          return true
        },

      toggleMarker:
        (marker) =>
        ({ state, tr, dispatch }) => {
          const { from, to } = state.selection
          let allSame = true
          state.doc.nodesBetween(from, to, (node) => {
            if (node.type.name === 'paragraph' && node.attrs.marker !== marker) allSame = false
            return !node.isTextblock
          })
          state.doc.nodesBetween(from, to, (node, pos) => {
            if (node.type.name !== 'paragraph') return !node.isTextblock
            tr.setNodeMarkup(pos, undefined, { ...node.attrs, marker: allSame ? null : marker, kind: null })
            return false
          })
          if (dispatch) dispatch(tr)
          return true
        },

      setHighlightColor:
        (color) =>
        ({ editor, commands }) => {
          this.storage.lastHighlight = color
          if (editor.isActive('highlight', { color })) return commands.unsetMark('highlight')
          return commands.setMark('highlight', { color })
        },

      setTextColorKey:
        (color) =>
        ({ editor, commands }) => {
          if (editor.isActive('textColor', { color })) return commands.unsetMark('textColor')
          return commands.setMark('textColor', { color })
        },

      clearColors:
        () =>
        ({ chain }) =>
          chain().unsetMark('highlight').unsetMark('textColor').run(),

      insertBox:
        (color = 'gray') =>
        ({ state, tr, dispatch }) => {
          const s = state.schema
          const $from = state.selection.$from
          if (findDepth($from, 'box') >= 0 || findDepth($from, 'table') >= 0) return false
          const box = s.nodes.box.create({ color }, s.nodes.boxSection.create(null, s.nodes.boxHead.create()))
          const top = $from.depth >= 1 ? $from.before(1) : 0
          const topNode = state.doc.nodeAt(top)
          if (topNode && topNode.type.name === 'paragraph' && topNode.content.size === 0) {
            tr.replaceWith(top, top + topNode.nodeSize, box)
            tr.setSelection(TextSelection.create(tr.doc, top + 3))
          } else {
            const at = top + (topNode ? topNode.nodeSize : 0)
            tr.insert(at, box)
            tr.setSelection(TextSelection.create(tr.doc, at + 3))
          }
          if (dispatch) dispatch(tr.scrollIntoView())
          return true
        },

      appendBoxSection:
        (boxPos) =>
        ({ state, tr, dispatch }) => {
          const box = state.doc.nodeAt(boxPos)
          if (!box || box.type.name !== 'box') return false
          const s = state.schema
          const end = boxPos + box.nodeSize - 1
          tr.insert(end, s.nodes.boxSection.create(null, s.nodes.boxHead.create()))
          tr.setSelection(TextSelection.create(tr.doc, end + 2))
          if (dispatch) dispatch(tr.scrollIntoView())
          return true
        },

      exitBoxAt:
        (boxPos) =>
        ({ state, tr, dispatch }) => {
          if (!exitBox(tr, boxPos, state.schema)) return false
          if (dispatch) dispatch(tr.scrollIntoView())
          return true
        },

      // 박스 안 Shift+Enter: 지금 줄 바로 아래에 새 머리줄 (아래 내용은 새 머리줄 밑으로)
      newBoxHead:
        () =>
        ({ state, tr, dispatch }) => {
          const { $from, empty } = state.selection
          if (!empty) return false
          const s = state.schema
          const node = $from.parent
          if (node.type.name === 'boxHead') {
            // 머리줄에서는 이 칸 뒤에 빈 칸 추가
            const secEnd = $from.after($from.depth - 1)
            tr.insert(secEnd, s.nodes.boxSection.create(null, s.nodes.boxHead.create()))
            tr.setSelection(TextSelection.create(tr.doc, secEnd + 2))
          } else if (node.type.name === 'paragraph' && $from.node(-1)?.type.name === 'boxSection') {
            if (node.content.size === 0) {
              splitSectionAt(tr, $from.before(), s)
            } else {
              const after = $from.after()
              tr.insert(after, s.nodes.paragraph.create())
              splitSectionAt(tr, after, s)
            }
          } else return false
          if (dispatch) dispatch(tr.scrollIntoView())
          return true
        },

      exitBoxHere:
        () =>
        ({ state, tr, dispatch }) => {
          const $from = state.selection.$from
          const d = findDepth($from, 'box')
          if (d < 0) return false
          exitBox(tr, $from.before(d), state.schema)
          if (dispatch) dispatch(tr.scrollIntoView())
          return true
        },

      insertTable:
        () =>
        ({ state, tr, dispatch }) => {
          const s = state.schema
          const $from = state.selection.$from
          if (findDepth($from, 'table') >= 0) return false
          const cell = (type, text) => type.create(null, s.nodes.paragraph.create(null, text ? s.text(text) : null))
          const row = (type, texts) => s.nodes.tableRow.create(null, texts.map((t) => cell(type, t)))
          const table = s.nodes.table.create(null, [row(s.nodes.tableHeader, ['구분', '항목 1', '항목 2']), row(s.nodes.tableCell, ['', '', '']), row(s.nodes.tableCell, ['', '', ''])])
          const depth = $from.node(-1)?.type.name === 'boxSection' ? $from.depth : 1
          const at = $from.after(depth)
          tr.insert(at, table)
          tr.setSelection(TextSelection.near(tr.doc.resolve(at + 1)))
          if (dispatch) dispatch(tr.scrollIntoView())
          return true
        },

      insertFigure:
        (src) =>
        ({ state, tr, dispatch }) => {
          const s = state.schema
          const $from = state.selection.$from
          if (findDepth($from, 'table') >= 0) return false
          const depth = $from.node(-1)?.type.name === 'boxSection' ? $from.depth : 1
          const fig = s.nodes.figure.create({ src, width: 100 })
          const para = $from.parent
          if (para.type.name === 'paragraph' && para.content.size === 0 && $from.depth === depth) {
            const pos = $from.before()
            tr.replaceWith(pos, pos + para.nodeSize, [fig, s.nodes.paragraph.create()])
            tr.setSelection(TextSelection.create(tr.doc, pos + fig.nodeSize + 1))
          } else {
            const at = $from.after(depth)
            tr.insert(at, [fig, s.nodes.paragraph.create()])
            tr.setSelection(TextSelection.create(tr.doc, at + fig.nodeSize + 1))
          }
          if (dispatch) dispatch(tr.scrollIntoView())
          return true
        },

      insertPageBreak:
        (kind) =>
        ({ state, tr, dispatch }) => {
          const s = state.schema
          const $from = state.selection.$from
          const at = $from.depth >= 1 ? $from.after(1) : state.doc.content.size
          tr.insert(at, [s.nodes.pageBreak.create({ kind }), s.nodes.paragraph.create()])
          tr.setSelection(TextSelection.create(tr.doc, at + 2))
          if (dispatch) dispatch(tr.scrollIntoView())
          return true
        },
    }
  },

  addKeyboardShortcuts() {
    const ed = () => this.editor
    const hl = (c) => () => ed().commands.setHighlightColor(c)
    const tc = (c) => () => ed().commands.setTextColorKey(c)
    const hlKeys = ['y', 'g', 'b', 'p', 'o']
    const tcKeys = ['r', 'b', 'g', 'v', 's']
    const keys = {
      'Mod-z': () => ed().commands.undoInputRule() || ed().commands.undo(),
      Enter: () => handleEnter(ed()),
      Backspace: () => handleBackspace(ed()),
      'Mod-Enter': () => ed().commands.exitBoxHere(),
      'Shift-Enter': () => ed().commands.newBoxHead(),
      Tab: () => {
        if (ed().isActive('table')) return false
        return shiftIndent(ed().state, ed().view.dispatch, 1)
      },
      'Shift-Tab': () => {
        if (ed().isActive('table')) return false
        return shiftIndent(ed().state, ed().view.dispatch, -1)
      },
      'Mod-h': () => ed().commands.setHighlightColor(this.storage.lastHighlight),
      'Mod-Shift-b': () => ed().commands.insertBox(),
      'Mod-m': () => (ed().emit('insertMath', {}), true),
      'Mod-.': () => (ed().emit('symbolSearch', {}), true),
      'Mod-/': () => (ed().emit('cheatsheet', {}), true),
    }
    hlKeys.forEach((c, i) => (keys[`Alt-${i + 1}`] = hl(c)))
    tcKeys.forEach((c, i) => (keys[`Mod-Alt-${i + 1}`] = tc(c)))
    return keys
  },
})
