// 진리표: "[truth] A B | A⊕B, A∧B" → 변수 조합마다 식의 값을 계산
// 연산자 (우선순위 높은 순): ¬ ! ~ (앞), ' (뒤) > ∧ & · * 그리고 붙여 쓰기(AB) > ⊕ ^ xor > ∨ + | or > → ⇒ => > ↔ ⇔ <-> ≡

const OPS = [
  { re: /^(↔|⇔|<->|<=>|≡|iff\b)/i, op: 'iff' },
  { re: /^(→|⇒|=>|->|implies\b)/i, op: 'imp' },
  { re: /^(∨|\+|\||or\b)/i, op: 'or' },
  { re: /^(⊕|\^|xor\b)/i, op: 'xor' },
  { re: /^(∧|&|·|\*|and\b)/i, op: 'and' },
  { re: /^(¬|!|~|not\b)/i, op: 'not' },
]

export function parseTruthSpec(line) {
  const m = line.trim().match(/^\[truth\]\s*(.+)$/i)
  if (!m) return null
  const [left, ...rest] = m[1].split('|')
  const vars = left.trim().split(/[\s,]+/).filter(Boolean)
  const exprs = rest.join('|').split(',').map((s) => s.trim()).filter(Boolean)
  if (!vars.length) throw new Error('변수를 적어 주세요. 예: [truth] A B | A⊕B')
  if (vars.length > 5) throw new Error('변수는 5개까지 넣을 수 있어요')
  if (new Set(vars).size !== vars.length) throw new Error('같은 변수가 두 번 있어요')
  for (const v of vars) if (!/^[A-Za-z가-힣][A-Za-z0-9가-힣_]*$/.test(v)) throw new Error(`변수 이름 ‘${v}’을 쓸 수 없어요`)
  return { vars, exprs }
}

function tokenize(src, vars) {
  const sorted = [...vars].sort((a, b) => b.length - a.length)
  const out = []
  let s = src
  while (s.length) {
    const ws = s.match(/^\s+/)
    if (ws) {
      s = s.slice(ws[0].length)
      continue
    }
    if (s[0] === '(' || s[0] === ')') {
      out.push({ t: s[0] })
      s = s.slice(1)
      continue
    }
    if (s[0] === "'" || s[0] === '’') {
      out.push({ t: 'postnot' })
      s = s.slice(1)
      continue
    }
    if (s[0] === '0' || s[0] === '1') {
      out.push({ t: 'val', v: s[0] === '1' })
      s = s.slice(1)
      continue
    }
    const v = sorted.find((name) => s.startsWith(name))
    if (v) {
      out.push({ t: 'var', name: v })
      s = s.slice(v.length)
      continue
    }
    const op = OPS.find((o) => o.re.test(s))
    if (op) {
      out.push({ t: 'op', op: op.op })
      s = s.slice(s.match(op.re)[0].length)
      continue
    }
    throw new Error(`식을 읽지 못했어요: ‘${s.slice(0, 6)}’`)
  }
  return out
}

/** 식 → (변수값) => boolean 함수 */
export function compileExpr(src, vars) {
  const toks = tokenize(src, vars)
  let i = 0
  const peek = () => toks[i]
  const isOp = (op) => peek()?.t === 'op' && peek().op === op
  const startsOperand = () => {
    const t = peek()
    return !!t && (t.t === 'var' || t.t === 'val' || t.t === '(' || (t.t === 'op' && t.op === 'not'))
  }
  const primary = () => {
    const t = toks[i++]
    if (!t) throw new Error('식이 끝나지 않았어요')
    let node
    if (t.t === 'var') node = (env) => env[t.name]
    else if (t.t === 'val') node = () => t.v
    else if (t.t === '(') {
      node = parseIff()
      if (toks[i++]?.t !== ')') throw new Error('괄호가 닫히지 않았어요')
    } else if (t.t === 'op' && t.op === 'not') {
      const inner = primary()
      node = (env) => !inner(env)
    } else throw new Error('식을 읽지 못했어요')
    while (peek()?.t === 'postnot') {
      i++
      const inner = node
      node = (env) => !inner(env)
    }
    return node
  }
  const bin = (next, op, fn) => () => {
    let left = next()
    for (;;) {
      if (isOp(op)) {
        i++
        const r = next()
        const l = left
        left = (env) => fn(l(env), r(env))
      } else if (op === 'and' && startsOperand()) {
        // AB 처럼 붙여 쓰면 AND
        const r = next()
        const l = left
        left = (env) => l(env) && r(env)
      } else return left
    }
  }
  const parseAnd = bin(primary, 'and', (a, b) => a && b)
  const parseXor = bin(parseAnd, 'xor', (a, b) => a !== b)
  const parseOr = bin(parseXor, 'or', (a, b) => a || b)
  const parseImp = () => {
    const left = parseOr()
    if (isOp('imp')) {
      i++
      const right = parseImp()
      return (env) => !left(env) || right(env)
    }
    return left
  }
  function parseIff() {
    let left = parseImp()
    while (isOp('iff')) {
      i++
      const r = parseImp()
      const l = left
      left = (env) => l(env) === r(env)
    }
    return left
  }
  const fn = parseIff()
  if (i < toks.length) throw new Error('식을 끝까지 읽지 못했어요')
  return fn
}

/** 진리표 행렬: [머리 행, ...값 행] (값은 '0'/'1'). 변수 순서대로 00…0 → 11…1 */
export function truthTable(spec) {
  const { vars, exprs } = typeof spec === 'string' ? parseTruthSpec(spec) : spec
  const fns = exprs.map((e) => compileExpr(e, vars))
  const rows = [[...vars, ...exprs]]
  const n = vars.length
  for (let k = 0; k < 1 << n; k++) {
    const env = {}
    vars.forEach((v, j) => (env[v] = !!(k & (1 << (n - 1 - j)))))
    rows.push([...vars.map((v) => (env[v] ? '1' : '0')), ...fns.map((f) => (f(env) ? '1' : '0'))])
  }
  return rows
}
