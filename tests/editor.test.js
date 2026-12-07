import { describe, it, expect, beforeEach } from 'vitest'
import { matchSymbol, circled } from '../src/editor/symbols.js'
import { convertSymbols, textToDoc } from '../src/editor/importText.js'
import { computeLayout, pageGeometry } from '../src/editor/layout.js'
import { computeNumbers } from '../src/editor/numbering.js'
import { columnWidths } from '../src/editor/tableResize.js'
import { createEditor } from '../src/editor/index.js'

describe('기호 자동 변환', () => {
  const conv = (s) => convertSymbols(s)
  it('원문자·도형·암호 기호', () => {
    expect(conv('(1)')).toBe('①')
    expect(conv('(20)')).toBe('⑳')
    expect(conv('(a)')).toBe('ⓐ')
    expect(conv('(ㄱ)')).toBe('㉠')
    expect(conv('(가)')).toBe('㉮')
    expect(conv('P (+) K')).toBe('P ⊕ K')
    expect(conv('(X)')).toBe('×')
    expect(conv('(x)')).toBe('⊗')
    expect(conv('(!)')).toBe('※')
  })
  it('함수 호출 모양은 그대로', () => {
    expect(conv('f(1)')).toBe('f(1)')
  })
  it('화살표·비교', () => {
    expect(conv('a -> b')).toBe('a → b')
    expect(conv('a <-> b')).toBe('a ↔ b')
    expect(conv('a <=> b')).toBe('a ⇔ b')
    expect(conv('a => b')).toBe('a ⇒ b')
    expect(conv('a != b, a <= b, a >= b, a ~= b')).toBe('a ≠ b, a ≤ b, a ≥ b, a ≈ b')
    expect(conv('e^-1 x^2 ...')).toBe('e⁻¹ x² …')
    expect(conv('A || B')).toBe('A ‖ B')
  })
  it('== 는 바꾸지 않음', () => {
    expect(matchSymbol('a ==')).toBeNull()
  })
  it('circled', () => {
    expect(circled(17)).toBe('⑰')
    expect(circled(50)).toBe('㊿')
  })
})

describe('쪽 나눔 계산', () => {
  const geo = pageGeometry('a4-2', 'narrow')
  it('단이 차면 다음 단, 다음 쪽으로', () => {
    const h = geo.contentH / 2 + 1
    const { pos, pages } = computeLayout([{ h }, { h }, { h }, { h }], geo, 0)
    expect(pos.map((p) => [p.page, p.col])).toEqual([[0, 0], [0, 1], [1, 0], [1, 1]])
    expect(pages).toBe(2)
  })
  it('제목은 다음 블록과 붙어 다님', () => {
    const { pos } = computeLayout([{ h: geo.contentH - 30 }, { h: 20, keepNext: true }, { h: 40 }], geo, 0)
    expect(pos[1].col).toBe(1)
  })
  it('---page, ---col', () => {
    const { pos } = computeLayout([{ h: 10 }, { h: 0, brk: 'col' }, { h: 10 }, { h: 0, brk: 'page' }, { h: 10 }], geo, 0)
    expect([pos[2].page, pos[2].col]).toEqual([0, 1])
    expect([pos[4].page, pos[4].col]).toEqual([1, 0])
  })
  it('단보다 긴 블록은 표시', () => {
    const { pos } = computeLayout([{ h: geo.contentH * 1.5 }, { h: 10 }], geo, 0)
    expect(pos[0].overflow).toBe(true)
    expect(pos[1].col).toBe(1)
  })
})

describe('텍스트 → 노트', () => {
  const SAMPLE = `# 클라우드 개념
## Docker 핵심 개념
[box] Docker Image
- 애플리케이션 실행에 필요한 모든 구성 포함
  - 코드 + 라이브러리 + 환경 설정
- ==실행 전 상태 (정적 파일)==
### Docker Container
- 이미지를 실행한 상태
> 실행된 프로그램
[/box]
* 불변성 (immutability)
  - 한 번 생성된 이미지는 변경 (X)
  -> 변경이 필요하면 {r:새 이미지}로 다시 빌드
$$C = P \\oplus K$$
| 구분 | 평균 |
|---|---|
| 퀵 | $O(n \\log n)$ |`

  it('구조', () => {
    const doc = textToDoc(SAMPLE)
    const types = doc.content.map((n) => n.type)
    expect(types).toEqual(['heading', 'heading', 'box', 'paragraph', 'paragraph', 'paragraph', 'mathBlock', 'table', 'paragraph'])
    const box = doc.content[2]
    expect(box.content).toHaveLength(2)
    expect(box.content[0].content[2].attrs).toMatchObject({ marker: 'dash', indent: 1 })
    expect(doc.content[4].content[0].text).toBe('한 번 생성된 이미지는 변경 ×')
    expect(doc.content[5].attrs.marker).toBe('arrow')
  })

  it('편집기 스키마에 맞고 번호가 매겨짐', () => {
    const el = document.createElement('div')
    const editor = createEditor({ element: el, content: textToDoc(SAMPLE), getMeta: () => ({ subStart: 17 }), isSymbolsOn: () => true, onPasteFiles() {} })
    const nums = computeNumbers(editor.state.doc, { subStart: 17 }).map((n) => n.num)
    expect(nums).toEqual(['01.', '⑰', '1)', '2)'])
    editor.destroy()
  })
})

describe('번호 초기화', () => {
  it('챕터마다 소제목 ①부터, 소제목마다 작은 제목 1)부터', () => {
    const el = document.createElement('div')
    const editor = createEditor({ element: el, content: textToDoc('# A\n## a\n### x\n### y\n## b\n### z\n# B\n## c\n### w\n'), getMeta: () => ({}), isSymbolsOn: () => true, onPasteFiles() {} })
    const nums = computeNumbers(editor.state.doc, {}).map((n) => n.num)
    expect(nums).toEqual(['01.', '①', '1)', '2)', '②', '1)', '02.', '①', '1)'])
    editor.destroy()
  })
})

describe('박스·표 크기', () => {
  const mk = (content) => {
    const el = document.createElement('div')
    return createEditor({ element: el, content, getMeta: () => ({}), isSymbolsOn: () => true, onPasteFiles() {} })
  }

  it('박스·표 너비·왼쪽 여백이 저장되고 다시 읽힘', () => {
    const editor = mk(textToDoc('[box] 머리\n내용\n[/box]\n| a | b |\n|---|---|\n| 1 | 2 |\n'))
    const tr = editor.state.tr
    editor.state.doc.forEach((n, pos) => {
      if (n.type.name === 'box' || n.type.name === 'table') tr.setNodeMarkup(pos, undefined, { ...n.attrs, width: 60, offset: 20 })
    })
    editor.view.dispatch(tr)
    const again = mk(editor.getHTML())
    const got = []
    again.state.doc.forEach((n) => {
      if (n.type.name === 'box' || n.type.name === 'table') got.push([n.type.name, n.attrs.width, n.attrs.offset])
    })
    expect(got).toEqual([['box', 60, 20], ['table', 60, 20]])
    editor.destroy()
    again.destroy()
  })

  it('열 너비는 모든 열이 정해졌을 때만 비율로', () => {
    const editor = mk(textToDoc('| a | b | c |\n|---|---|---|\n| 1 | 2 | 3 |\n'))
    const findTable = () => {
      let found
      editor.state.doc.forEach((n, pos) => {
        if (n.type.name === 'table') found = { n, pos }
      })
      return found
    }
    let { n: table, pos } = findTable()
    expect(columnWidths(table)).toBeNull()
    const tr = editor.state.tr
    table.forEach((row, ro) => row.forEach((cell, co, i) => tr.setNodeMarkup(pos + 1 + ro + 1 + co, undefined, { ...cell.attrs, colwidth: [[200, 100, 100][i]] })))
    editor.view.dispatch(tr)
    expect(columnWidths(findTable().n)).toEqual([200, 100, 100])
    editor.destroy()
  })

  it('박스 안 Shift+Enter: 지금 줄 아래에 새 머리줄, 아래 줄은 새 머리줄 밑으로', () => {
    const editor = mk(textToDoc('[box] 머리\n하나\n둘\n[/box]\n'))
    let pos
    editor.state.doc.descendants((n, p) => {
      if (pos == null && n.type.name === 'paragraph' && n.textContent === '하나') pos = p + 3
    })
    editor.commands.setTextSelection(pos)
    expect(editor.commands.newBoxHead()).toBe(true)
    editor.commands.insertContent('새')
    const secs = []
    editor.state.doc.firstChild.forEach((sec) => {
      const lines = []
      sec.forEach((c) => lines.push((c.type.name === 'boxHead' ? 'H:' : '') + c.textContent))
      secs.push(lines)
    })
    expect(secs).toEqual([['H:머리', '하나'], ['H:새', '둘']])
    // 박스 밖에서는 아무 일도 안 함 (기본 줄바꿈)
    editor.commands.setTextSelection(editor.state.doc.content.size - 1)
    expect(editor.commands.newBoxHead()).toBe(false)
    editor.destroy()
  })

  it('그림에는 번호가 붙지 않음', () => {
    const editor = mk(textToDoc('# 장\n![](data:image/png;base64,AAAA)\n'))
    expect(computeNumbers(editor.state.doc, {}).map((n) => n.num)).toEqual(['01.'])
    editor.destroy()
  })
})

describe('편집기 입력 규칙', () => {
  let editor
  beforeEach(() => {
    editor?.destroy()
    const el = document.createElement('div')
    document.body.append(el)
    editor = createEditor({ element: el, content: '<p></p>', getMeta: () => ({}), isSymbolsOn: () => true, onPasteFiles() {} })
  })

  // 한 글자씩 입력 (handleTextInput 경로)
  const type = (text) => {
    for (const ch of text) {
      const { from, to } = editor.state.selection
      const handled = editor.view.someProp('handleTextInput', (f) => f(editor.view, from, to, ch))
      if (!handled) editor.view.dispatch(editor.state.tr.insertText(ch, from, to))
    }
  }
  const key = (name) => editor.view.someProp('handleKeyDown', (f) => f(editor.view, new KeyboardEvent('keydown', { key: name })))
  const first = () => editor.state.doc.firstChild

  it('## → 소제목', () => {
    type('## 제목')
    expect(first().type.name).toBe('heading')
    expect(first().attrs.level).toBe(2)
    expect(first().textContent).toBe('제목')
  })
  it('[box] → 박스, ### → 새 머리줄, Enter 세 번 → 나가기', () => {
    type('[box] Image')
    expect(first().type.name).toBe('box')
    key('Enter')
    type('내용')
    key('Enter')
    key('Enter') // 빈 줄 → 새 머리줄
    expect(first().childCount).toBe(2)
    key('Enter') // 빈 머리줄 → 나가기
    expect(first().childCount).toBe(1)
    expect(editor.state.selection.$from.depth).toBe(1)
  })
  it('기호 변환과 Cmd+Z 되돌리기', () => {
    type('P (+)')
    expect(first().textContent).toBe('P ⊕')
    editor.commands.undoInputRule()
    expect(first().textContent).toBe('P (+)')
  })
  it('형광펜·글자색·굵게', () => {
    type('a =g=정의== {r:중요} **굵게**')
    const marks = []
    first().forEach((n) => marks.push([n.text, n.marks.map((m) => m.type.name + (m.attrs.color ? ':' + m.attrs.color : '')).join()]))
    expect(marks).toEqual([['a ', ''], ['정의', 'highlight:g'], [' ', ''], ['중요', 'textColor:r'], [' ', ''], ['굵게', 'bold']])
  })
  it('$수식$ → 문장 안 수식', () => {
    type('식 $O(n)$')
    expect(first().lastChild.type.name).toBe('mathInline')
    expect(first().lastChild.attrs.latex).toBe('O(n)')
  })
  it('목록과 Tab', () => {
    type('* 항목')
    expect(first().attrs.marker).toBe('bullet')
    key('Tab')
    expect(first().attrs).toMatchObject({ marker: 'dash', indent: 1 })
  })
  it('파이프 표', () => {
    type('| a | b |')
    key('Enter')
    expect(first().type.name).toBe('table')
  })
  it('---page', () => {
    type('---page')
    expect(first().type.name).toBe('pageBreak')
  })
})

describe('제목 붙여 두기', () => {
  const geo = pageGeometry('a4-2', 'narrow')
  it('제목 + 다음 박스 전체가 안 들어가면 같이 다음 단으로', () => {
    const { pos } = computeLayout([{ h: geo.contentH - 120 }, { h: 30, keepNext: true }, { h: 150 }], geo, 0)
    expect(pos[1].col).toBe(1)
    expect(pos[2].col).toBe(1)
  })
  it('챕터 → 소제목 → 박스 연쇄', () => {
    const { pos } = computeLayout([{ h: geo.contentH - 100 }, { h: 40, keepNext: true }, { h: 30, keepNext: true }, { h: 60 }], geo, 0)
    expect([pos[1].col, pos[2].col, pos[3].col]).toEqual([1, 1, 1])
  })
})

describe('긴 박스·표 나누기', () => {
  const geo = pageGeometry('a4-2', 'narrow')
  const box = (n, h = 20) => {
    const u = [{ h: 30, keepNext: true, head: true, group: 0, kind: 'box', first: true }]
    for (let i = 0; i < n; i++) u.push({ h, group: 0, kind: 'box' })
    u[u.length - 1].last = true
    return u
  }
  it('단보다 긴 박스는 다음 단으로 이어지고 머리줄을 반복', () => {
    const units = box(60)
    const { pos, frames } = computeLayout(units, geo, 0)
    expect(pos.some((p) => p.overflow)).toBe(false)
    expect(frames).toHaveLength(2)
    expect(frames[1].repeat).toBe(0)
    const firstInCol2 = pos.findIndex((p) => p.col === 1)
    expect(pos[firstInCol2].y).toBeCloseTo(frames[1].y + 30)
    // 첫 영역은 단 높이를 넘지 않음
    expect(frames[0].h).toBeLessThanOrEqual(geo.contentH + 0.5)
  })
  it('머리줄은 단 맨 아래에 혼자 남지 않음', () => {
    const units = [{ h: geo.contentH - 40 }, ...box(3).map((u) => ({ ...u }))]
    const { pos } = computeLayout(units, geo, 0)
    expect(pos[1].col).toBe(pos[2].col)
  })
  it('표는 제목 행을 반복', () => {
    const rows = [{ h: 24, keepNext: true, head: true, group: 0, kind: 'table', first: true }]
    for (let i = 0; i < 70; i++) rows.push({ h: 24, group: 0, kind: 'table' })
    rows[rows.length - 1].last = true
    const { frames } = computeLayout(rows, geo, 0)
    expect(frames.length).toBeGreaterThan(1)
    expect(frames.slice(1).every((f) => f.repeat === 0)).toBe(true)
  })
})

import { truthTable, compileExpr } from '../src/editor/truth.js'
describe('진리표', () => {
  it('XOR·AND', () => {
    expect(truthTable('[truth] A B | A⊕B, A∧B')).toEqual([
      ['A', 'B', 'A⊕B', 'A∧B'],
      ['0', '0', '0', '0'],
      ['0', '1', '1', '0'],
      ['1', '0', '1', '0'],
      ['1', '1', '0', '1'],
    ])
  })
  it('연산자 우선순위와 표기', () => {
    const v = ['A', 'B', 'C']
    const f = (s) => [0, 1, 2, 3, 4, 5, 6, 7].map((k) => +compileExpr(s, v)({ A: !!(k & 4), B: !!(k & 2), C: !!(k & 1) })).join('')
    expect(f('AB + C')).toBe(f('(A∧B)∨C'))
    expect(f("(AB)'")).toBe(f('¬(A and B)'))
    expect(f('A → B')).toBe(f('¬A ∨ B'))
    expect(f('A ↔ B')).toBe(f('¬(A ⊕ B)'))
    expect(f('A + B ⊕ C')).toBe(f('A ∨ (B ⊕ C)'))
  })
  it('잘못된 식은 오류', () => {
    expect(() => truthTable('[truth] A | A ∧ Z')).toThrow()
  })
  it('편집기에서 Enter 로 표', () => {
    const el = document.createElement('div')
    const editor = createEditor({ element: el, content: '<p>[truth] A B | A⊕B</p>', getMeta: () => ({}), isSymbolsOn: () => true, onPasteFiles() {} })
    editor.commands.focus('end')
    editor.view.someProp('handleKeyDown', (f) => f(editor.view, new KeyboardEvent('keydown', { key: 'Enter' })))
    const t = editor.state.doc.firstChild
    expect(t.type.name).toBe('table')
    expect(t.childCount).toBe(5)
    expect(t.child(2).child(2).textContent).toBe('1')
    editor.destroy()
  })
})

import { findSlashQuery, slashItems } from '../src/editor/slash.js'
import { findCoverRanges, coverKey } from '../src/editor/cover.js'
describe('\\ 검색', () => {
  it('명령 찾기', () => {
    expect(findSlashQuery('글 \\xor')).toMatchObject({ cmd: 'xor', arg: null })
    expect(findSlashQuery('\\bin 10')).toMatchObject({ cmd: 'bin', arg: '10' })
    expect(findSlashQuery('$\\frac')).toBeNull()
    expect(findSlashQuery('a\\b')).toBeNull()
  })
  it('도우미 명령', () => {
    expect(slashItems('bin', '10')[0].insert.text).toBe('1010₍₂₎')
    expect(slashItems('hex', '255')[0].insert.text).toBe('0xFF')
    expect(slashItems('enc', null)[0].insert.math).toBe('E_K(M)')
    expect(slashItems('xor', null).some((i) => i.insert?.text === '⊕')).toBe(true)
    expect(slashItems('동그라미', null).length).toBeGreaterThan(0)
  })
  it('공식함', () => {
    localStorage.setItem('a4note:formulas', JSON.stringify([{ name: 'RSA', latex: 'c = m^e \\bmod n' }]))
    expect(slashItems('공식', 'rs')[0]).toMatchObject({ label: 'RSA', insert: { math: 'c = m^e \\bmod n' } })
  })
})
describe('가리기 모드', () => {
  it('빨간 글씨만 가림', () => {
    const el = document.createElement('div')
    const editor = createEditor({ element: el, content: textToDoc('a {r:암기} b {r:필수}'), getMeta: () => ({}), isSymbolsOn: () => true, onPasteFiles() {} })
    expect(findCoverRanges(editor.state.doc)).toHaveLength(2)
    editor.commands.setCoverMode(true)
    expect(coverKey.getState(editor.state).decos.find().length).toBe(2)
    expect(el.querySelectorAll('.cover-hidden').length).toBe(2)
    editor.commands.revealAllCovers(true)
    expect(el.querySelectorAll('.cover-shown').length).toBe(2)
    editor.commands.setCoverMode(false)
    expect(el.querySelectorAll('.cover-hidden, .cover-shown').length).toBe(0)
    editor.destroy()
  })
})

import { docToText } from '../src/editor/exportText.js'
describe('.md 내보내기', () => {
  it('다시 불러오면 같은 문서', () => {
    const src = [
      '#3 네트워크',
      '## 암호',
      '* 대칭키 **AES** ==빠름== {r:암기}',
      '  - 하위 =g=초록== __밑줄__ *기울임*',
      '-> 결과 $O(n)$',
      '1. 번호',
      '> 강조 줄',
      '%% 메모',
      '[box:b] 개념',
      '- 안쪽',
      '### 둘째',
      '- 둘째 안쪽',
      '[/box]',
      '$$ E = mc^2 $$',
      '| A | B |',
      '|---|---|',
      '| 1 | 2 |',
      '---page',
      '![그림 설명](data:image/png;base64,AAAA){50%}',
      '`(1) 그대로`',
    ].join('\n')
    const doc = textToDoc(src)
    const again = textToDoc(docToText(doc))
    expect(again).toEqual(doc)
    expect(doc.content.find((n) => n.type === 'figure').attrs.width).toBe(50)
  })
})
