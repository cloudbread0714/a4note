// 노트 문서 구조: 노드와 마크 정의
import { Node, Mark, mergeAttributes } from '@tiptap/core'
import { Table, TableRow, TableCell, TableHeader } from '@tiptap/extension-table'
import { mathNodeView, figureNodeView, boxNodeView, tableNodeView } from './nodeViews.js'

const dataAttr = (name, def = null, opts = {}) => ({
  default: def,
  parseHTML: (el) => {
    const v = el.getAttribute(`data-${name}`)
    if (v == null) return def
    return typeof def === 'number' ? Number(v) : v
  },
  renderHTML: (attrs) => (attrs[name] == null || attrs[name] === def ? {} : { [`data-${name}`]: attrs[name] }),
  ...opts,
})

/**
 * 문단. 목록도 문단 속성으로 표현한다 (쪽 나눔이 쉬워지고 목록 줄마다 다음 단으로 넘어갈 수 있음)
 * marker: bullet(•) | dash(-) | arrow(→) | num(1)) | null
 * kind: quote(“강조 줄”) | memo(%% 화면 전용 메모) | null
 */
export const Paragraph = Node.create({
  name: 'paragraph',
  priority: 1000,
  group: 'block bodyblock',
  content: 'inline*',
  addAttributes() {
    return {
      marker: dataAttr('marker'),
      indent: dataAttr('indent', 0),
      kind: dataAttr('kind', null, { keepOnSplit: false }),
    }
  },
  parseHTML() {
    return [{ tag: 'p' }]
  },
  renderHTML({ HTMLAttributes }) {
    return ['p', mergeAttributes(HTMLAttributes), 0]
  },
})

/** 제목: 1 = 챕터(01.), 2 = 소제목(①), 3 = 작은 제목(1)). start: 번호 직접 지정 */
export const Heading = Node.create({
  name: 'heading',
  group: 'block',
  content: 'inline*',
  defining: true,
  addAttributes() {
    return {
      level: { default: 2, rendered: false },
      start: dataAttr('start', null, { keepOnSplit: false }),
    }
  },
  parseHTML() {
    return [1, 2, 3].map((level) => ({ tag: `h${level}`, attrs: { level } }))
  },
  renderHTML({ node, HTMLAttributes }) {
    return [`h${node.attrs.level}`, mergeAttributes(HTMLAttributes), 0]
  },
})

/** 박스 = 테두리 + (머리줄 + 내용) 묶음 여러 개 */
export const Box = Node.create({
  name: 'box',
  group: 'block',
  content: 'boxSection+',
  defining: true,
  addAttributes() {
    return { color: dataAttr('color', 'gray'), width: dataAttr('width', 100), offset: dataAttr('offset', 0) }
  },
  parseHTML() {
    return [{ tag: 'div.box' }]
  },
  renderHTML({ HTMLAttributes }) {
    return ['div', mergeAttributes(HTMLAttributes, { class: 'box' }), 0]
  },
  addNodeView() {
    return boxNodeView
  },
})

export const BoxSection = Node.create({
  name: 'boxSection',
  content: 'boxHead bodyblock*',
  defining: true,
  parseHTML() {
    return [{ tag: 'div.box-sec' }]
  },
  renderHTML() {
    return ['div', { class: 'box-sec' }, 0]
  },
})

export const BoxHead = Node.create({
  name: 'boxHead',
  content: 'inline*',
  defining: true,
  parseHTML() {
    return [{ tag: 'div.box-head' }]
  },
  renderHTML() {
    return ['div', { class: 'box-head' }, 0]
  },
})

/** ---col / ---page */
export const PageBreak = Node.create({
  name: 'pageBreak',
  group: 'block',
  atom: true,
  selectable: true,
  addAttributes() {
    return { kind: dataAttr('kind', 'page') }
  },
  parseHTML() {
    return [{ tag: 'div.page-break' }]
  },
  renderHTML({ node }) {
    return ['div', { class: 'page-break', 'data-kind': node.attrs.kind, contenteditable: 'false' }]
  },
})

export const MathInline = Node.create({
  name: 'mathInline',
  group: 'inline',
  inline: true,
  atom: true,
  selectable: true,
  addAttributes() {
    return { latex: { default: '' } }
  },
  parseHTML() {
    return [{ tag: 'span.math-inline', getAttrs: (el) => ({ latex: el.getAttribute('data-latex') || '' }) }]
  },
  renderHTML({ node }) {
    return ['span', { class: 'math-inline', 'data-latex': node.attrs.latex }, node.attrs.latex]
  },
  renderText({ node }) {
    return `$${node.attrs.latex}$`
  },
  addNodeView() {
    return mathNodeView(false)
  },
})

export const MathBlock = Node.create({
  name: 'mathBlock',
  group: 'block bodyblock',
  atom: true,
  selectable: true,
  addAttributes() {
    return { latex: { default: '' } }
  },
  parseHTML() {
    return [{ tag: 'div.math-block', getAttrs: (el) => ({ latex: el.getAttribute('data-latex') || '' }) }]
  },
  renderHTML({ node }) {
    return ['div', { class: 'math-block', 'data-latex': node.attrs.latex }, node.attrs.latex]
  },
  renderText({ node }) {
    return `$$${node.attrs.latex}$$`
  },
  addNodeView() {
    return mathNodeView(true)
  },
})

/** 그림: 이미지 + 캡션 */
export const Figure = Node.create({
  name: 'figure',
  group: 'block bodyblock',
  content: 'inline*',
  draggable: true,
  addAttributes() {
    return {
      src: { default: '' },
      width: { default: 100 },
    }
  },
  parseHTML() {
    return [{
      tag: 'figure',
      contentElement: 'figcaption',
      getAttrs: (el) => {
        const img = el.querySelector('img')
        return { src: img?.getAttribute('src') || '', width: Number(el.getAttribute('data-width') || 100) }
      },
    }]
  },
  renderHTML({ node }) {
    return ['figure', { 'data-width': node.attrs.width }, ['img', { src: node.attrs.src }], ['figcaption', 0]]
  },
  addNodeView() {
    return figureNodeView
  },
})

// 표: 박스 안에도 넣을 수 있게, 칸에는 문단만
// width: 단 너비에 대한 %, offset: 왼쪽 여백 % (박스와 같음). 열 너비는 칸의 colwidth 비율 → tableResize.js
export const NoteTable = Table.extend({
  group: 'block bodyblock',
  addAttributes() {
    return { ...this.parent?.(), width: dataAttr('width', 100), offset: dataAttr('offset', 0) }
  },
  addNodeView() {
    return tableNodeView
  },
}).configure({ resizable: false })
export const NoteTableCell = TableCell.extend({ content: 'paragraph+' })
export const NoteTableHeader = TableHeader.extend({ content: 'paragraph+' })
export { TableRow }

// ───────── 마크 ─────────
export const HIGHLIGHTS = {
  y: { name: '노랑', color: '#FFF3A3', meaning: '시험에 나옴' },
  g: { name: '초록', color: '#CDEFC4', meaning: '정의·개념' },
  b: { name: '하늘', color: '#CDE6FA', meaning: '예시·적용' },
  p: { name: '분홍', color: '#F9D3E3', meaning: '헷갈리는 것·비교' },
  o: { name: '주황', color: '#FFDDB8', meaning: '교수님 강조' },
}
export const TEXT_COLORS = {
  r: { name: '빨강', color: '#C62828', meaning: '암기 필수' },
  b: { name: '파랑', color: '#1E5BB8', meaning: '키워드·용어' },
  g: { name: '초록', color: '#2E7D32', meaning: '장점·올바른 것' },
  v: { name: '보라', color: '#6A3FB5', meaning: '공식·수치' },
  s: { name: '회색', color: '#888888', meaning: '참고·덜 중요' },
}

export const Highlight = Mark.create({
  name: 'highlight',
  addAttributes() {
    return { color: { default: 'y', parseHTML: (el) => el.getAttribute('data-hl') || 'y', renderHTML: (a) => ({ 'data-hl': a.color }) } }
  },
  parseHTML() {
    return [{ tag: 'mark' }]
  },
  renderHTML({ HTMLAttributes }) {
    return ['mark', HTMLAttributes, 0]
  },
})

export const TextColor = Mark.create({
  name: 'textColor',
  addAttributes() {
    return { color: { default: 'r', parseHTML: (el) => el.getAttribute('data-tc') || 'r', renderHTML: (a) => ({ 'data-tc': a.color }) } }
  },
  parseHTML() {
    return [{ tag: 'span[data-tc]' }]
  },
  renderHTML({ HTMLAttributes }) {
    return ['span', HTMLAttributes, 0]
  },
})
