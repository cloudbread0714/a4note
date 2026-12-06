// 기호 자동 변환 규칙과 기호 팔레트 데이터

const CIRCLED_NUM = '①②③④⑤⑥⑦⑧⑨⑩⑪⑫⑬⑭⑮⑯⑰⑱⑲⑳㉑㉒㉓㉔㉕㉖㉗㉘㉙㉚㉛㉜㉝㉞㉟㊱㊲㊳㊴㊵㊶㊷㊸㊹㊺㊻㊼㊽㊾㊿'
const CIRCLED_LATIN = 'ⓐⓑⓒⓓⓔⓕⓖⓗⓘⓙⓚⓛⓜⓝⓞⓟⓠⓡⓢⓣⓤⓥⓦⓧⓨⓩ'
const CIRCLED_JAMO = { ㄱ: '㉠', ㄴ: '㉡', ㄷ: '㉢', ㄹ: '㉣', ㅁ: '㉤', ㅂ: '㉥', ㅅ: '㉦', ㅇ: '㉧', ㅈ: '㉨', ㅊ: '㉩', ㅋ: '㉪', ㅌ: '㉫', ㅍ: '㉬', ㅎ: '㉭' }
const CIRCLED_SYLLABLE = { 가: '㉮', 나: '㉯', 다: '㉰', 라: '㉱', 마: '㉲', 바: '㉳', 사: '㉴', 아: '㉵', 자: '㉶', 차: '㉷', 카: '㉸', 타: '㉹', 파: '㉺', 하: '㉻' }

/** 1 → ①, 50 → ㊿, 범위 밖이면 (n) */
export function circled(n) {
  return n >= 1 && n <= 50 ? [...CIRCLED_NUM][n - 1] : `(${n})`
}

const SUPERSCRIPT = { 0: '⁰', 1: '¹', 2: '²', 3: '³', 4: '⁴', 5: '⁵', 6: '⁶', 7: '⁷', 8: '⁸', 9: '⁹', n: 'ⁿ' }

// 괄호 안 표시 (특수 기호가 원문자보다 먼저)
const PAREN_SPECIAL = {
  '+': '⊕', x: '⊗', '.': '∘',
  o: '○', X: '×', '@': '◎', '*': '●', '^': '△', '#': '□', v: '✓', '!': '※',
}

// 단순 치환: 입력 끝이 from 이면 to 로 바꿈. 긴 것을 먼저 검사한다.
const PLAIN = [
  ['←>', '↔'], // <-> : <- 가 먼저 ← 로 바뀐 뒤 > 가 들어옴
  ['≤>', '⇔'], // <=> : <= 가 먼저 ≤ 로 바뀐 뒤 > 가 들어옴
  ['^-1', '⁻¹'],
  ['...', '…'],
  ['->', '→'],
  ['<-', '←'],
  ['=>', '⇒'],
  ['!=', '≠'],
  ['<=', '≤'],
  ['>=', '≥'],
  ['~=', '≈'],
  ['||', '‖'],
]

function esc(s) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

/** 자동 변환 규칙 목록. 각 규칙: { find: 끝에 고정된 RegExp, to(match) → 바꿀 글자 또는 null } */
export function buildSymbolRules() {
  const rules = []
  for (const [from, to] of PLAIN) {
    rules.push({ id: from, find: new RegExp(esc(from) + '$'), to: () => to })
  }
  // 위첨자 x^2 → x²  (^ 앞에 글자가 있어야 함)
  rules.push({ id: '^n', find: /(?<=\S)\^([0-9n])$/, to: (m) => SUPERSCRIPT[m[1]] })
  // 괄호 표시: 앞 글자가 영문·숫자가 아닐 때만 (f(1) 같은 식은 그대로)
  rules.push({
    id: 'paren',
    find: /(?<![A-Za-z0-9_])\(([^()\s]{1,2})\)$/,
    to: (m) => {
      const v = m[1]
      if (PAREN_SPECIAL[v]) return PAREN_SPECIAL[v]
      if (/^\d{1,2}$/.test(v)) {
        const n = Number(v)
        return n >= 1 && n <= 50 ? circled(n) : null
      }
      if (/^[a-z]$/.test(v)) return [...CIRCLED_LATIN][v.charCodeAt(0) - 97]
      return CIRCLED_JAMO[v] || CIRCLED_SYLLABLE[v] || null
    },
  })
  return rules
}

const DEFAULT_RULES = buildSymbolRules()

/** 문자열 끝에서 변환할 것을 찾아 {index, length, text, source} 반환. 없으면 null */
export function matchSymbol(textBefore, rules = DEFAULT_RULES) {
  for (const r of rules) {
    const m = r.find.exec(textBefore)
    if (!m) continue
    const text = r.to(m)
    if (!text) continue
    return { index: m.index, length: m[0].length, text, source: m[0] }
  }
  return null
}

// ───────── 기호 팔레트 ─────────
const S = (ch, name, ...keys) => ({ ch, name, keys: [name, ...keys].join(' ').toLowerCase() })

export const PALETTE = [
  {
    id: 'logic', name: '암호·논리', items: [
      S('⊕', 'XOR · 배타적 논리합', 'xor', 'oplus', '(+)', '배타'),
      S('⊗', '텐서곱 · 곱', 'otimes', '(x)', '곱'),
      S('‖', '연결 (concat)', 'concat', '연결', '||'),
      S('∘', '합성', 'circ', '(.)'),
      S('≡', '합동 · 동치', 'equiv', 'mod'),
      S('∧', 'AND · 논리곱', 'and', 'wedge', '그리고'),
      S('∨', 'OR · 논리합', 'or', 'vee', '또는'),
      S('¬', 'NOT · 부정', 'not', 'neg'),
      S('⇒', '함의', 'implies', '=>', '이면'),
      S('⇔', '동치', 'iff', '<=>', '필요충분'),
      S('φ', '오일러 파이', 'phi'),
      S('⁻¹', '역원', 'inverse', '^-1', '역'),
    ],
  },
  {
    id: 'circled', name: '원문자', items: [
      ...[...CIRCLED_NUM].map((c, i) => S(c, `원문자 ${i + 1}`, `(${i + 1})`, '동그라미', '숫자')),
      ...[...CIRCLED_LATIN].map((c, i) => S(c, `원문자 ${String.fromCharCode(97 + i)}`, `(${String.fromCharCode(97 + i)})`, '동그라미', '영문')),
      ...Object.entries(CIRCLED_JAMO).map(([k, c]) => S(c, `원문자 ${k}`, `(${k})`, '동그라미', '한글')),
      ...Object.entries(CIRCLED_SYLLABLE).map(([k, c]) => S(c, `원문자 ${k}`, `(${k})`, '동그라미', '한글')),
    ],
  },
  {
    id: 'shape', name: '도형', items: [
      S('○', '동그라미', 'circle', '(o)', '맞음'), S('●', '검은 동그라미', 'bullet', '(*)'),
      S('◎', '이중 동그라미', '(@)'), S('△', '세모', 'triangle', '(^)'), S('▲', '검은 세모'),
      S('□', '네모', 'square', '(#)'), S('■', '검은 네모'), S('◇', '마름모'), S('◆', '검은 마름모'),
      S('✓', '체크', 'check', '(v)', '확인'), S('✗', '엑스 표시', 'cross', '틀림'), S('×', '곱하기 · 틀림', 'times', '(X)'),
      S('★', '검은 별', 'star', '중요'), S('☆', '별', 'star'), S('※', '참고표', 'note', '(!)', '주의'), S('☞', '손가락', 'point'),
    ],
  },
  {
    id: 'arrow', name: '화살표', items: [
      S('→', '오른쪽 화살표', 'right', '->'), S('←', '왼쪽 화살표', 'left', '<-'), S('↑', '위 화살표', 'up', '증가'),
      S('↓', '아래 화살표', 'down', '감소'), S('↔', '양쪽 화살표', '<->'), S('⇒', '이중 화살표', '=>'),
      S('⇐', '왼쪽 이중 화살표'), S('⇔', '양쪽 이중 화살표', '<=>'), S('↗', '오른쪽 위'), S('↘', '오른쪽 아래'), S('⟶', '긴 화살표'),
    ],
  },
  {
    id: 'math', name: '수학', items: [
      S('±', '플러스마이너스', 'pm'), S('×', '곱하기', 'times'), S('÷', '나누기', 'div'), S('≠', '같지 않음', '!=', 'neq'),
      S('≤', '작거나 같음', '<=', 'le'), S('≥', '크거나 같음', '>=', 'ge'), S('≈', '근사', '~=', 'approx'), S('∞', '무한대', 'infinity'),
      S('∴', '그러므로', 'therefore'), S('∵', '왜냐하면', 'because'), S('∈', '원소', 'in', '속함'), S('∉', '원소 아님', 'notin'),
      S('⊂', '부분집합', 'subset'), S('⊆', '부분집합 같음', 'subseteq'), S('∪', '합집합', 'cup', 'union'), S('∩', '교집합', 'cap'),
      S('∅', '공집합', 'empty'), S('∀', '모든', 'forall'), S('∃', '존재', 'exists'), S('√', '루트', 'sqrt'),
      S('Σ', '시그마 합', 'sum'), S('∏', '곱 기호', 'prod'), S('∫', '적분', 'int'), S('⌈', '올림 왼쪽', 'ceil'), S('⌉', '올림 오른쪽', 'ceil'),
      S('⌊', '내림 왼쪽', 'floor'), S('⌋', '내림 오른쪽', 'floor'), S('²', '제곱', '^2'), S('ⁿ', 'n제곱', '^n'), S('…', '말줄임', '...'),
    ],
  },
  {
    id: 'greek', name: '그리스', items: 'α alpha 알파,β beta 베타,γ gamma 감마,δ delta 델타,ε epsilon 엡실론,θ theta 세타,λ lambda 람다,μ mu 뮤,π pi 파이,σ sigma 시그마,φ phi 파이,ω omega 오메가,Δ Delta 델타,Σ Sigma 시그마,Ω Omega 오메가,Θ Theta 세타'
      .split(',').map((s) => { const [c, e, k] = s.split(' '); return S(c, `${k} (${e})`, e) }),
  },
  {
    id: 'unit', name: '단위', items: [
      S('℃', '섭씨', 'celsius', '도'), S('㎡', '제곱미터', 'm2'), S('㎏', '킬로그램', 'kg'), S('㎳', '밀리초', 'ms'),
      S('㎲', '마이크로초', 'us'), S('㎐', '헤르츠', 'hz'), S('㎒', '메가헤르츠', 'mhz'), S('㎓', '기가헤르츠', 'ghz'),
    ],
  },
]

/** 검색: 한글·영어·입력 문법 모두 */
export function searchSymbols(q) {
  const query = q.trim().toLowerCase()
  if (!query) return []
  const out = []
  const seen = new Set()
  for (const cat of PALETTE) {
    for (const it of cat.items) {
      if (seen.has(it.ch)) continue
      if (it.ch === query || it.keys.includes(query)) {
        seen.add(it.ch)
        out.push(it)
      }
    }
  }
  return out
}

export function findSymbolInfo(ch) {
  for (const cat of PALETTE) for (const it of cat.items) if (it.ch === ch) return it
  return null
}
