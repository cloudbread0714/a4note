// 오른쪽 기호 팔레트: 검색, 최근 사용, 분류 탭, 설명 카드
import { PALETTE, searchSymbols, findSymbolInfo } from '../editor/symbols.js'
import { h } from './widgets.js'

const RECENT_KEY = 'a4note:recent-symbols'

export function setupSymbolPanel(root, editor, { onToggle }) {
  let tab = PALETTE[0].id
  let recent = JSON.parse(localStorage.getItem(RECENT_KEY) || '["⊕","→","①","※","≠","○"]')

  const search = h('input', { class: 'sym-search', placeholder: '검색: xor, 화살표, 동그라미…', spellcheck: 'false' })
  const tabs = h('div', { class: 'sym-tabs' })
  const recentGrid = h('div', { class: 'sym-grid' })
  const grid = h('div', { class: 'sym-grid' })
  const gridTitle = h('div', { class: 'sym-label' })
  const card = h('div', { class: 'sym-card' })
  const closeBtn = h('button', { class: 'icon-btn', title: '닫기 (⌘⌥K)', onclick: () => onToggle(false) }, '✕')

  root.append(
    h('div', { class: 'sym-head' }, h('b', {}, '기호'), closeBtn),
    h('div', { class: 'sym-label' }, '검색 (⌘.)'),
    search,
    tabs,
    h('div', { class: 'sym-label' }, '최근 사용'),
    recentGrid,
    gridTitle,
    grid,
    card,
    h('div', { class: 'sym-foot', html: '종이 위에서 바로 쳐도 돼요<br><code>##</code> 소제목 ① · <code>*</code> 목록<br><code>-></code> → · <code>(1)</code> ① · <code>⌘/</code> 문법 요약' }),
  )

  const insert = (ch) => {
    editor.chain().focus().insertContent(ch).run()
    recent = [ch, ...recent.filter((c) => c !== ch)].slice(0, 12)
    localStorage.setItem(RECENT_KEY, JSON.stringify(recent))
    renderRecent()
  }

  const showCard = (ch) => {
    const info = findSymbolInfo(ch)
    if (!info) {
      card.hidden = true
      return
    }
    card.hidden = false
    const quick = info.keys.split(' ').find((k) => /^[(<\-=!~.|^]/.test(k))
    card.replaceChildren(
      h('div', { class: 'sym-card-head' }, h('span', { class: 'sym-big' }, ch), h('b', {}, info.name)),
      quick ? h('div', { class: 'muted' }, '빠른 입력 ', h('code', {}, quick)) : h('div', { class: 'muted' }, '눌러서 넣기'),
    )
  }

  const cell = (it) => {
    const b = h('button', { class: 'sym', title: it.name }, it.ch)
    b.addEventListener('mousedown', (e) => {
      e.preventDefault()
      insert(it.ch)
    })
    b.addEventListener('mouseenter', () => showCard(it.ch))
    return b
  }

  function renderTabs() {
    tabs.replaceChildren(
      ...PALETTE.map((c) =>
        h('button', { class: `sym-tab ${c.id === tab && !search.value ? 'on' : ''}`, onmousedown: (e) => (e.preventDefault(), (tab = c.id), (search.value = ''), render()) }, c.name),
      ),
    )
  }
  function renderRecent() {
    recentGrid.replaceChildren(...recent.map((ch) => cell(findSymbolInfo(ch) || { ch, name: ch })))
  }
  function render() {
    renderTabs()
    const q = search.value
    if (q.trim()) {
      const found = searchSymbols(q)
      gridTitle.textContent = found.length ? `“${q}” 검색 결과` : `“${q}”에 맞는 기호가 없어요`
      grid.replaceChildren(...found.map(cell))
      if (found[0]) showCard(found[0].ch)
    } else {
      const cat = PALETTE.find((c) => c.id === tab)
      gridTitle.textContent = cat.name
      grid.replaceChildren(...cat.items.map(cell))
    }
  }

  search.addEventListener('input', render)
  search.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault()
      const first = searchSymbols(search.value)[0]
      if (first) {
        insert(first.ch)
        search.value = ''
        render()
      }
    } else if (e.key === 'Escape') {
      e.preventDefault()
      search.value = ''
      render()
      editor.commands.focus()
    }
  })

  renderRecent()
  render()
  card.hidden = true
  showCard('⊕')

  return {
    focusSearch() {
      search.focus()
      search.select()
    },
  }
}
