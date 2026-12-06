// 내 공식함: 이름 붙인 수식 (앱 전체에서 공유, 이 Mac 에 저장)
const KEY = 'a4note:formulas'

export function listFormulas() {
  try {
    return JSON.parse(localStorage.getItem(KEY) || '[]')
  } catch {
    return []
  }
}

export function saveFormula(name, latex) {
  const list = listFormulas().filter((f) => f.name !== name)
  list.unshift({ name, latex })
  localStorage.setItem(KEY, JSON.stringify(list.slice(0, 200)))
}

export function deleteFormula(name) {
  localStorage.setItem(KEY, JSON.stringify(listFormulas().filter((f) => f.name !== name)))
}
