// 약속 문법 텍스트(.md 포함) → 노트 문서(JSON)
import { matchSymbol } from './symbols.js'
import { truthTable } from './truth.js'

/** 한 글자씩 친 것처럼 기호 자동 변환 적용 */
export function convertSymbols(text) {
  let out = ''
  for (const ch of text) {
    out += ch
    const m = matchSymbol(out)
    if (m) out = out.slice(0, m.index) + m.text
  }
  return out
}

const INLINE = [
  { re: /`([^`]+)`/, mark: () => ({ type: 'code' }), raw: true },
  { re: /\$([^$\s](?:[^$]*[^$\s])?)\$/, node: (m) => ({ type: 'mathInline', attrs: { latex: m[1] } }) },
  { re: /\*\*([^*]+)\*\*/, mark: () => ({ type: 'bold' }) },
  { re: /__([^_]+)__/, mark: () => ({ type: 'underline' }) },
  { re: /=([gbpoy]?)=([^=]+)==/, mark: (m) => ({ type: 'highlight', attrs: { color: m[1] || 'y' } }), group: 2 },
  { re: /\{([rbgvs]):([^{}]+)\}/, mark: (m) => ({ type: 'textColor', attrs: { color: m[1] } }), group: 2 },
  { re: /(?<![*\w])\*([^*\s](?:[^*]*[^*\s])?)\*(?!\*)/, mark: () => ({ type: 'italic' }) },
]

/** 줄 안 표시 → 텍스트 노드 배열 */
export function parseInline(text, marks = []) {
  if (!text) return []
  let best = null
  for (const rule of INLINE) {
    const m = rule.re.exec(text)
    if (m && (best === null || m.index < best.m.index)) best = { rule, m }
  }
  const plain = (t) => (t ? [{ type: 'text', text: convertSymbols(t), ...(marks.length ? { marks } : {}) }] : [])
  if (!best) return plain(text)
  const { rule, m } = best
  const before = text.slice(0, m.index)
  const after = text.slice(m.index + m[0].length)
  let middle
  if (rule.node) middle = [rule.node(m)]
  else if (rule.raw) middle = [{ type: 'text', text: m[1], marks: [...marks, rule.mark(m)] }]
  else middle = parseInline(m[rule.group || 1], [...marks, rule.mark(m)])
  return [...plain(before), ...middle, ...parseInline(after, marks)]
}

const para = (text, attrs = {}) => {
  const content = parseInline(text)
  return { type: 'paragraph', attrs: { marker: null, indent: 0, kind: null, ...attrs }, ...(content.length ? { content } : {}) }
}

/** 텍스트 줄 하나 → 문단 속성 */
function lineToParagraph(raw) {
  const lead = raw.match(/^\s*/)[0].replace(/\t/g, '  ').length
  const indent = Math.min(4, Math.floor(lead / 2))
  const line = raw.trim()
  let m
  if ((m = line.match(/^[*•]\s+(.*)$/))) return para(m[1], { marker: 'bullet', indent })
  if ((m = line.match(/^(?:->|→)\s*(.*)$/))) return para(m[1], { marker: 'arrow', indent })
  if ((m = line.match(/^-\s+(.*)$/))) return para(m[1], { marker: 'dash', indent })
  if ((m = line.match(/^\d{1,2}[.)]\s+(.*)$/))) return para(m[1], { marker: 'num', indent })
  if ((m = line.match(/^>\s?(.*)$/))) return para(m[1], { kind: 'quote', indent })
  if ((m = line.match(/^%%\s?(.*)$/))) return para(m[1], { kind: 'memo', indent })
  return para(line, { indent })
}

function tableFromRows(rows) {
  const parsed = rows
    .filter((r) => !/^\|?\s*:?-{2,}/.test(r.trim()))
    .map((r) => r.trim().replace(/^\|/, '').replace(/\|$/, '').split('|').map((c) => c.trim()))
  const width = Math.max(...parsed.map((r) => r.length))
  return {
    type: 'table',
    content: parsed.map((cells, i) => ({
      type: 'tableRow',
      content: Array.from({ length: width }, (_, j) => ({
        type: i === 0 ? 'tableHeader' : 'tableCell',
        attrs: { colspan: 1, rowspan: 1, colwidth: null },
        content: [para(cells[j] || '')],
      })),
    })),
  }
}

/** 전체 텍스트 → doc JSON */
export function textToDoc(text) {
  const lines = text.replace(/\r\n?/g, '\n').split('\n')
  const top = []
  let box = null // { node, section }
  const out = () => (box ? box.section.content : top)
  const closeBox = () => {
    if (box) top.push(box.node)
    box = null
  }

  for (let i = 0; i < lines.length; i++) {
    const raw = lines[i]
    const line = raw.trim()
    let m
    if (!line) {
      continue
    }
    if (line.startsWith('```')) {
      // 코드 블록: 줄마다 코드 표시 문단
      const code = []
      i++
      while (i < lines.length && !lines[i].trim().startsWith('```')) code.push(lines[i++])
      for (const c of code) out().push({ type: 'paragraph', attrs: { marker: null, indent: 0, kind: null }, ...(c ? { content: [{ type: 'text', text: c, marks: [{ type: 'code' }] }] } : {}) })
      continue
    }
    if ((m = line.match(/^\[box(?::(gray|b|y|p))?\]\s*(.*)$/))) {
      closeBox()
      const section = { type: 'boxSection', content: [{ type: 'boxHead', content: parseInline(m[2]) }] }
      if (!section.content[0].content.length) delete section.content[0].content
      box = { node: { type: 'box', attrs: { color: m[1] || 'gray' }, content: [section] }, section }
      continue
    }
    if (/^\[\/box\]$/.test(line)) {
      closeBox()
      continue
    }
    if (box && (m = line.match(/^###\s+(.*)$/))) {
      const section = { type: 'boxSection', content: [{ type: 'boxHead', content: parseInline(m[1]) }] }
      box.node.content.push(section)
      box.section = section
      continue
    }
    if ((m = line.match(/^(#{1,3})(\d{1,2})?\s+(.*)$/))) {
      closeBox()
      top.push({ type: 'heading', attrs: { level: m[1].length, start: m[2] ? Number(m[2]) : null }, content: parseInline(m[3]) })
      continue
    }
    if ((m = line.match(/^---(col|page)$/))) {
      closeBox()
      top.push({ type: 'pageBreak', attrs: { kind: m[1] } })
      continue
    }
    if ((m = line.match(/^\$\$(.+)\$\$$/))) {
      out().push({ type: 'mathBlock', attrs: { latex: m[1].trim() } })
      continue
    }
    if ((m = line.match(/^!\[([^\]]*)\]\(([^)\s]+)\)(?:\{(\d{1,3})%\})?$/))) {
      const cap = parseInline(m[1])
      out().push({ type: 'figure', attrs: { src: m[2], width: m[3] ? Math.max(10, Math.min(100, Number(m[3]))) : 100 }, ...(cap.length ? { content: cap } : {}) })
      continue
    }
    if (/^\[truth\]/i.test(line)) {
      try {
        const rows = truthTable(convertSymbols(line))
        out().push(tableFromRows(rows.map((r) => `| ${r.join(' | ')} |`)))
      } catch {
        out().push(lineToParagraph(raw))
      }
      continue
    }
    if (line.startsWith('|')) {
      const rows = [line]
      while (i + 1 < lines.length && lines[i + 1].trim().startsWith('|')) rows.push(lines[++i].trim())
      out().push(tableFromRows(rows))
      continue
    }
    out().push(lineToParagraph(raw))
  }
  closeBox()
  top.push(para(''))
  return { type: 'doc', content: top }
}
