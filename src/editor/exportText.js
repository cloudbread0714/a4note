// 노트 문서(JSON) → 약속 문법 텍스트(.md). importText.js 로 다시 불러올 수 있는 형태
const MARKERS = { bullet: '* ', dash: '- ', arrow: '-> ', num: '1. ' }

const sameMarks = (a = [], b = []) => JSON.stringify(a) === JSON.stringify(b)

function wrap(text, marks = []) {
  if (marks.some((m) => m.type === 'code')) return `\`${text}\``
  let t = text
  for (const m of marks) {
    if (m.type === 'bold') t = `**${t}**`
    else if (m.type === 'underline') t = `__${t}__`
    else if (m.type === 'italic') t = `*${t}*`
    else if (m.type === 'highlight') t = m.attrs?.color && m.attrs.color !== 'y' ? `=${m.attrs.color}=${t}==` : `==${t}==`
    else if (m.type === 'textColor') t = `{${m.attrs?.color || 'r'}:${t}}`
  }
  return t
}

/** 문단 안 내용 → 한 줄 */
export function inlineToText(content = []) {
  const merged = []
  for (const n of content) {
    const last = merged[merged.length - 1]
    if (n.type === 'text' && last?.type === 'text' && sameMarks(last.marks, n.marks)) last.text += n.text
    else merged.push({ ...n })
  }
  return merged
    .map((n) => {
      if (n.type === 'text') {
        // 앞뒤 공백은 표시 밖으로 (**굵게 ** 는 다시 읽히지 않음)
        const m = n.text.match(/^(\s*)(.*?)(\s*)$/s)
        return m[2] ? m[1] + wrap(m[2], n.marks) + m[3] : n.text
      }
      if (n.type === 'mathInline') return `$${n.attrs.latex}$`
      if (n.type === 'hardBreak') return ' '
      return ''
    })
    .join('')
}

function paragraphToLine(n) {
  const a = n.attrs || {}
  const pad = '  '.repeat(a.indent || 0)
  const text = inlineToText(n.content)
  if (a.kind === 'quote') return `${pad}> ${text}`
  if (a.kind === 'memo') return `${pad}%% ${text}`
  if (a.marker) return `${pad}${MARKERS[a.marker] || ''}${text}`
  return pad + text
}

function tableToLines(t) {
  const rows = (t.content || []).map((r) =>
    (r.content || []).map((c) => (c.content || []).map((p) => inlineToText(p.content)).join(' ').replace(/\|/g, '｜').trim()),
  )
  if (!rows.length) return []
  const out = [`| ${rows[0].join(' | ')} |`, `|${rows[0].map(() => '---').join('|')}|`]
  for (const r of rows.slice(1)) out.push(`| ${r.join(' | ')} |`)
  return out
}

function blockToLines(n) {
  switch (n.type) {
    case 'paragraph':
      return [paragraphToLine(n)]
    case 'heading':
      return [`${'#'.repeat(n.attrs.level)}${n.attrs.start ? n.attrs.start : ''} ${inlineToText(n.content)}`]
    case 'mathBlock':
      return [`$$ ${n.attrs.latex} $$`]
    case 'pageBreak':
      return [`---${n.attrs.kind === 'page' ? 'page' : 'col'}`]
    case 'table':
      return ['', ...tableToLines(n), '']
    case 'figure': {
      const cap = inlineToText(n.content).replace(/[[\]]/g, '')
      const w = n.attrs.width && n.attrs.width !== 100 ? `{${n.attrs.width}%}` : ''
      return [`![${cap}](${n.attrs.src})${w}`]
    }
    case 'box': {
      const color = n.attrs.color && n.attrs.color !== 'gray' ? `:${n.attrs.color}` : ''
      const out = []
      ;(n.content || []).forEach((sec, i) => {
        const [head, ...body] = sec.content || []
        const headText = inlineToText(head?.content)
        out.push(i === 0 ? `[box${color}] ${headText}`.trimEnd() : `### ${headText}`)
        for (const b of body) out.push(...blockToLines(b))
      })
      out.push('[/box]')
      return out
    }
    default:
      return []
  }
}

/** 문서 → 텍스트 */
export function docToText(doc) {
  const lines = []
  for (const n of doc.content || []) {
    if (n.type === 'heading' && lines.length && lines[lines.length - 1] !== '') lines.push('')
    lines.push(...blockToLines(n).filter((l) => l !== '' || n.type === 'table'))
  }
  while (lines.length && !lines[lines.length - 1].trim()) lines.pop()
  return lines.join('\n').replace(/\n{3,}/g, '\n\n') + '\n'
}
