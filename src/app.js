// a4note 화면: 노트 목록, 자동 저장, 툴바, 인쇄
import '@fontsource/nanum-myeongjo/400.css'
import '@fontsource/nanum-myeongjo/700.css'
import '@fontsource/nanum-myeongjo/800.css'
import 'katex/dist/katex.min.css'
import './styles.css'

import { EditorState } from '@tiptap/pm/state'
import { createEditor, refreshNumbering } from './editor/index.js'
import { PageLayout, PAPERS } from './editor/layout.js'
import { HIGHLIGHTS, TEXT_COLORS } from './editor/nodes.js'
import { textToDoc } from './editor/importText.js'
import { docToText } from './editor/exportText.js'
import { store } from './storage.js'
import { h, modal, askText, confirmBox, toast, convertToast, setupBubble, setupMathEditor, toggleCheatsheet, esc } from './ui/widgets.js'
import { setupSymbolPanel } from './ui/symbolPanel.js'
import { SAMPLE_NOTE } from './sample.js'
import { isCoverOn } from './editor/cover.js'
import { rotateImage, cropImage } from './ui/imageEdit.js'

const $ = (id) => document.getElementById(id)
const UI_KEY = 'a4note:ui'
const DEFAULT_SETTINGS = { paper: 'a4-2', margin: 'narrow', chapterStart: 1, subStart: 1, mono: false, nup: false }

const ui = { sidebar: true, palette: true, symbolsOn: true, lastPath: null, collapsed: {}, ...JSON.parse(localStorage.getItem(UI_KEY) || '{}') }
const saveUi = () => localStorage.setItem(UI_KEY, JSON.stringify(ui))

/** 지금 열린 노트 */
const note = { path: null, id: null, folder: '', name: '', settings: { ...DEFAULT_SETTINGS }, dirty: false, saving: null, lastSnap: 0, snapText: '' }
let library = { folders: [] }

// ───────── 편집기 ─────────
const editor = createEditor({
  element: $('editorHost'),
  content: { type: 'doc', content: [{ type: 'paragraph' }] },
  getMeta: () => note.settings,
  isSymbolsOn: () => ui.symbolsOn,
  onPasteFiles: (files, pos) => insertImages(files, pos),
})
window.__a4editor = editor // 개발·점검용

const layout = new PageLayout({
  view: editor.view,
  stack: $('stack'),
  pagesEl: $('pages'),
  framesEl: $('frames'),
  styleEl: $('layoutStyle'),
  getSettings: () => note.settings,
  onLayout: ({ pages, overflow }) => {
    $('pageCount') && ($('pageCount').textContent = `${pages}쪽`)
    $('overflowWarn').hidden = !overflow
  },
})

let outlineTimer = 0
editor.on('transaction', ({ transaction }) => {
  if (transaction.docChanged) {
    layout.run()
    keepCaretVisible()
    clearTimeout(outlineTimer)
    outlineTimer = setTimeout(renderOutline, 300)
  } else {
    // 열 너비 끌기 미리보기·그림 캡션 보이기 등 높이가 바뀔 수 있음
    layout.schedule()
    if (transaction.selectionSet) keepCaretVisible()
  }
  updateToolbar()
})
editor.on('relayout', () => layout.schedule())
editor.on('update', () => markDirty())
editor.on('autoConvert', ({ from, to }) => convertToast(from, to))
editor.on('symbolSearch', () => {
  setPalette(true)
  symbols.focusSearch()
})
editor.on('cheatsheet', () => toggleCheatsheet())
editor.on('notice', ({ message }) => toast(esc(message)))
editor.on('editImage', async ({ pos, src, action }) => {
  try {
    const out = action === 'rotate' ? await rotateImage(src) : await cropImage(src)
    if (!out) return
    const n = editor.state.doc.nodeAt(pos)
    if (n?.type.name !== 'figure' || n.attrs.src !== src) return
    editor.view.dispatch(editor.state.tr.setNodeMarkup(pos, undefined, { ...n.attrs, src: out }))
  } catch (e) {
    console.error(e)
    toast('이미지를 고치지 못했어요')
  }
})
document.fonts?.addEventListener?.('loadingdone', () => layout.schedule())
document.fonts?.ready.then(() => layout.run())
$('editorHost').addEventListener('load', () => layout.schedule(), true)

function keepCaretVisible() {
  if (!editor.view.hasFocus()) return
  const ws = $('workspace')
  let c
  try {
    c = editor.view.coordsAtPos(editor.state.selection.head)
  } catch {
    return
  }
  const r = ws.getBoundingClientRect()
  if (c.bottom > r.bottom - 30) ws.scrollTop += c.bottom - r.bottom + 90
  else if (c.top < r.top + 10) ws.scrollTop -= r.top - c.top + 90
}

const bubble = setupBubble(editor)
setupMathEditor(editor)
const symbols = setupSymbolPanel($('palette'), editor, { onToggle: (v) => setPalette(v) })

// ───────── 노트 불러오기·저장 ─────────
function noteData() {
  return { format: 'a4note', version: 1, id: note.id, title: note.name, settings: note.settings, doc: editor.getJSON(), updatedAt: new Date().toISOString() }
}

function loadDoc(json) {
  let doc
  try {
    doc = editor.schema.nodeFromJSON(json)
    doc.check()
  } catch (e) {
    console.error(e)
    toast('노트 내용 일부를 읽지 못해 빈 노트로 열었어요')
    doc = editor.schema.nodeFromJSON({ type: 'doc', content: [{ type: 'paragraph' }] })
  }
  const state = EditorState.create({ schema: editor.schema, doc, plugins: editor.state.plugins })
  editor.view.updateState(state)
  refreshNumbering(editor)
  layout.run()
  $('workspace').scrollTop = 0
}

async function openNote(path) {
  if (note.path === path) return
  await flushSave()
  let data
  try {
    data = await store.readNote(path)
  } catch (e) {
    toast('노트를 열지 못했어요')
    console.error(e)
    return
  }
  const entry = findEntry(path)
  note.path = path
  note.folder = entry?.folder ?? ''
  note.name = entry?.name ?? data.title ?? '노트'
  note.settings = { ...DEFAULT_SETTINGS, ...(data.settings || {}) }
  note.id = data.id || newId()
  note.dirty = !data.id
  note.lastSnap = Date.now()
  note.snapText = JSON.stringify(data.doc)
  ui.lastPath = path
  if (note.folder) ui.collapsed[note.folder] = false
  saveUi()
  loadDoc(data.doc)
  renderHeader()
  renderTree()
  renderToolbarState()
  setStatus('saved', data.updatedAt ? new Date(data.updatedAt) : null)
  editor.commands.focus('start')
}

function findEntry(path) {
  for (const f of library.folders) for (const n of f.notes) if (n.path === path) return { folder: f.name, name: n.name }
  return null
}

let saveTimer = null
function markDirty() {
  if (!note.path) return
  note.dirty = true
  setStatus('dirty')
  clearTimeout(saveTimer)
  saveTimer = setTimeout(() => saveNow(), 1000)
}

async function saveNow() {
  clearTimeout(saveTimer)
  if (!note.path || !note.dirty) return
  note.dirty = false
  const path = note.path
  setStatus('saving')
  const p = store.writeNote(path, noteData())
  note.saving = p
  try {
    await p
    if (note.path === path && !note.dirty) setStatus('saved', new Date())
    if (note.path === path && Date.now() - note.lastSnap > 10 * 60 * 1000) snapshot('자동')
  } catch (e) {
    note.dirty = true
    setStatus('error')
    console.error(e)
  } finally {
    note.saving = null
  }
}

async function flushSave() {
  if (note.saving) await note.saving.catch(() => {})
  await saveNow()
}

// ───────── 버전 기록 ─────────
function newId() {
  return crypto.randomUUID?.() || `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`
}

/** 바뀐 내용이 있을 때만 지금 상태를 버전으로 남김 */
async function snapshot(reason, force = false) {
  if (!note.id) return
  const data = noteData()
  const text = JSON.stringify(data.doc)
  note.lastSnap = Date.now()
  if (!force && text === note.snapText) return
  note.snapText = text
  try {
    await store.saveVersion(note.id, data, reason)
  } catch (e) {
    console.error(e)
  }
}

function docPreview(json, max = 60) {
  const lines = []
  const walk = (n) => {
    if (lines.length >= max) return
    if (n.type === 'paragraph' || n.type === 'heading' || n.type === 'boxHead') {
      const t = (n.content || []).map((c) => (c.type === 'text' ? c.text : c.type === 'mathInline' ? `$${c.attrs.latex}$` : '')).join('')
      const pre = n.type === 'heading' ? '#'.repeat(n.attrs.level) + ' ' : n.type === 'boxHead' ? '▣ ' : n.attrs?.marker ? { bullet: '• ', dash: '– ', arrow: '→ ', num: '1) ' }[n.attrs.marker] : ''
      if (t || pre) lines.push(`${'  '.repeat(n.attrs?.indent || 0)}${pre}${t}`)
      return
    }
    if (n.type === 'tableRow') return lines.push((n.content || []).map((c) => (c.content || []).map((p) => (p.content || []).map((x) => x.text || '').join('')).join(' ')).join(' │ '))
    if (n.type === 'mathBlock') return lines.push(`$$ ${n.attrs.latex} $$`)
    if (n.type === 'figure') return lines.push('[그림]')
    for (const c of n.content || []) walk(c)
  }
  walk(json)
  return lines.join('\n')
}

async function openVersions() {
  if (!note.path) return
  await flushSave()
  await snapshot('기록 열기 직전')
  const list = await store.listVersions(note.id)
  const fmt = (t) => {
    const d = new Date(t)
    const today = new Date().toDateString() === d.toDateString()
    return today ? `오늘 ${d.toTimeString().slice(0, 5)}` : `${d.getMonth() + 1}/${d.getDate()} ${d.toTimeString().slice(0, 5)}`
  }
  await modal((box, close) => {
    box.classList.add('versions-modal')
    const preview = h('pre', { class: 'version-preview' }, list.length ? '왼쪽에서 버전을 고르세요' : '아직 버전이 없어요. 10분마다, 그리고 인쇄·PDF 저장 때 자동으로 남아요.')
    const restoreBtn = h('button', { class: 'btn primary', disabled: true }, '이 버전으로 되돌리기')
    let picked = null
    const rows = list.map((v) => {
      const row = h('button', { class: 'version-row' }, h('b', {}, fmt(v.time)), h('span', { class: 'muted' }, v.reason || ''))
      row.onclick = async () => {
        rows.forEach((r) => r.classList.toggle('on', r === row))
        picked = await store.readVersion(note.id, v.time)
        preview.textContent = picked ? docPreview(picked.doc) || '(빈 노트)' : '읽지 못했어요'
        restoreBtn.disabled = !picked
      }
      return row
    })
    restoreBtn.onclick = async () => {
      if (!picked) return
      await snapshot('되돌리기 전', true)
      loadDoc(picked.doc)
      note.settings = { ...DEFAULT_SETTINGS, ...(picked.settings || {}) }
      renderToolbarState()
      layout.run()
      note.dirty = true
      markDirty()
      close(true)
      toast('그 버전으로 되돌렸어요 · 되돌리기 전 상태도 기록에 남아 있어요')
    }
    box.append(
      h('div', { class: 'modal-title' }, '버전 기록'),
      h('div', { class: 'versions' }, h('div', { class: 'version-list' }, ...rows), preview),
      h('div', { class: 'modal-actions' }, h('button', { class: 'btn', onclick: () => close(null) }, '닫기'), restoreBtn),
    )
    const onKey = (e) => e.key === 'Escape' && close(null)
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  })
}

function setStatus(kind, time) {
  const el = $('saveStatus')
  const t = time ? time.toTimeString().slice(0, 5) : ''
  el.className = `save-pill ${kind}`
  el.innerHTML = {
    saved: `<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6"><path d="M5 12l5 5L20 7"/></svg> 자동 저장됨 ${t}`,
    dirty: '입력 중…',
    saving: '저장 중…',
    error: '저장 실패 · ⌘S 로 다시 시도',
  }[kind]
}

// ───────── 노트 목록 ─────────
async function refreshLibrary() {
  library = await store.listLibrary()
  renderTree()
}

const chevron = (open) => h('span', { class: `caret ${open ? 'open' : ''}`, html: '<svg width="10" height="10" viewBox="0 0 10 10"><path d="M3 1.5 6.5 5 3 8.5" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg>' })

function toggleFolder(name) {
  ui.collapsed[name] = !ui.collapsed[name]
  saveUi()
  renderTree()
}

function setAllFolders(collapse) {
  for (const f of library.folders) ui.collapsed[f.name] = collapse
  saveUi()
  renderTree()
}

function renderTree() {
  const tree = $('tree')
  const allCollapsed = library.folders.length > 0 && library.folders.every((f) => ui.collapsed[f.name])
  const btn = $('btnFoldAll')
  if (btn) {
    btn.textContent = allCollapsed ? '모두 펴기' : '모두 접기'
    btn.onclick = () => setAllFolders(!allCollapsed)
    btn.hidden = library.folders.length < 1
  }
  tree.replaceChildren(
    ...library.folders.map((f) => {
      const collapsed = !!ui.collapsed[f.name]
      const hasCurrent = f.notes.some((n) => n.path === note.path)
      const head = h(
        'div',
        { class: `folder ${collapsed && hasCurrent ? 'has-current' : ''}`, onclick: () => toggleFolder(f.name), title: collapsed ? '펴기' : '접기' },
        chevron(!collapsed),
        h('span', { class: 'fname' }, f.name),
        h('span', { class: 'count' }, String(f.notes.length)),
        h('span', { class: 'row-actions' },
          h('button', { class: 'mini', title: '이 과목에 새 노트', onclick: (e) => (e.stopPropagation(), newNote(f.name)) }, '＋'),
          h('button', { class: 'mini', title: '과목 이름 바꾸기', onclick: (e) => (e.stopPropagation(), renameFolder(f.name)) }, '✎'),
          h('button', { class: 'mini', title: '과목 지우기', onclick: (e) => (e.stopPropagation(), deleteFolder(f)) }, '🗑'),
        ),
      )
      const items = f.notes.map((n) => {
        const current = n.path === note.path
        const row = h(
          'div',
          { class: `note-item ${current ? 'on' : ''}`, onclick: () => openNote(n.path), title: n.name },
          current
            ? h('span', { class: 'note-caret', title: ui.outline === false ? '목차 펴기' : '목차 접기', onclick: (e) => (e.stopPropagation(), (ui.outline = ui.outline === false), saveUi(), renderTree()) }, chevron(ui.outline !== false))
            : h('span', { class: 'note-caret' }),
          h('span', { class: 'nname' }, n.name),
          h('span', { class: 'row-actions' },
            h('button', { class: 'mini', title: '이름 바꾸기', onclick: (e) => (e.stopPropagation(), renameNote(n.path, n.name)) }, '✎'),
            h('button', { class: 'mini', title: '노트 지우기', onclick: (e) => (e.stopPropagation(), deleteNote(n)) }, '🗑'),
          ),
        )
        return current ? [row, h('div', { class: 'outline', id: 'outline', hidden: ui.outline === false })] : row
      })
      const list = h('div', { class: `folder-list ${collapsed ? 'collapsed' : ''}` }, h('div', { class: 'folder-inner' }, ...items.flat()))
      return h('div', { class: 'folder-wrap' }, head, list)
    }),
  )
  outlineSig = ''
  renderOutline()
}

// ───────── 열린 노트 목차 (01. 챕터 · ① 소제목) ─────────
let outlineSig = ''
function renderOutline() {
  const el = document.getElementById('outline')
  if (!el) return
  const items = []
  editor.state.doc.forEach((n, pos) => {
    if (n.type.name !== 'heading' || n.attrs.level > 2 || !n.textContent.trim()) return
    const dom = editor.view.nodeDOM(pos)
    items.push({ pos, level: n.attrs.level, num: dom?.dataset?.num || '', text: n.textContent })
  })
  const sig = JSON.stringify(items.map((i) => [i.level, i.num, i.text]))
  if (sig === outlineSig) return
  outlineSig = sig
  el.replaceChildren(
    ...(items.length
      ? items.map((i) =>
          h('div', { class: `ol-item l${i.level}`, title: i.text, onclick: () => jumpTo(i.pos) },
            i.num ? h('span', { class: 'ol-num' }, i.num) : null,
            h('span', { class: 'ol-text' }, i.text),
          ),
        )
      : [h('div', { class: 'ol-empty' }, '# 챕터, ## 소제목을 쓰면 여기 목차가 생겨요')]),
  )
}

function jumpTo(pos) {
  editor.chain().focus().setTextSelection(pos + 1).run()
  const dom = editor.view.nodeDOM(pos)
  if (dom) {
    const ws = $('workspace')
    const r = dom.getBoundingClientRect()
    const w = ws.getBoundingClientRect()
    ws.scrollTo({ top: ws.scrollTop + r.top - w.top - 60, behavior: 'smooth' })
  }
}

function renderHeader() {
  $('crumbFolder').textContent = note.folder
  $('crumbTitle').textContent = note.name || '노트'
  document.title = `${note.name} — a4note`
}

async function newNote(folder) {
  await flushSave()
  folder ||= note.folder || library.folders[0]?.name
  if (!folder) folder = await store.createFolder('기본')
  const name = await askText(`‘${folder}’에 새 노트`, '새 노트', '만들기')
  if (!name) return
  const data = {
    format: 'a4note',
    version: 1,
    title: name,
    settings: { ...DEFAULT_SETTINGS, paper: note.settings.paper, margin: note.settings.margin },
    doc: { type: 'doc', content: [{ type: 'paragraph' }] },
    updatedAt: new Date().toISOString(),
  }
  const path = await store.createNote(folder, name, data)
  ui.collapsed[folder] = false
  await refreshLibrary()
  await openNote(path)
}

async function renameNote(path, oldName) {
  const name = await askText('노트 이름 바꾸기', oldName, '바꾸기')
  if (!name || name === oldName) return
  if (path === note.path) await flushSave()
  const newPath = await store.renameNote(path, name)
  await refreshLibrary()
  if (path === note.path) {
    note.path = newPath
    const e = findEntry(newPath)
    note.name = e?.name ?? name
    ui.lastPath = newPath
    saveUi()
    renderHeader()
    renderTree()
  }
}

async function deleteNote(n) {
  const ok = await confirmBox(`‘${n.name}’ 노트를 지울까요?`, store.isApp ? '노트 폴더의 .휴지통으로 옮기고 30일 뒤에 완전히 지워요.' : '', '지우기', true)
  if (!ok) return
  if (n.path === note.path) {
    clearTimeout(saveTimer)
    note.dirty = false
  }
  await store.deleteNote(n.path)
  await refreshLibrary()
  if (n.path === note.path) {
    note.path = null
    await openFirst()
  }
}

async function addFolder() {
  const name = await askText('새 과목 이름', '새 과목', '만들기')
  if (!name) return
  await store.createFolder(name)
  await refreshLibrary()
}

async function renameFolder(oldName) {
  const name = await askText('과목 이름 바꾸기', oldName, '바꾸기')
  if (!name || name === oldName) return
  await flushSave()
  const inside = note.folder === oldName
  const base = note.path ? note.path.split(/[\\/]/).pop() : null
  const newName = await store.renameFolder(oldName, name)
  await refreshLibrary()
  if (inside && base) {
    const f = library.folders.find((x) => x.name === newName)
    const n = f?.notes.find((x) => x.path.endsWith(base))
    if (n) {
      note.path = n.path
      note.folder = newName
      ui.lastPath = n.path
      saveUi()
      renderHeader()
      renderTree()
    }
  }
}

async function deleteFolder(f) {
  const ok = await confirmBox(`‘${f.name}’ 과목을 지울까요?`, `노트 ${f.notes.length}개가 함께 지워져요.${store.isApp ? ' 노트 폴더의 .휴지통으로 옮기고 30일 뒤에 완전히 지워요.' : ''}`, '지우기', true)
  if (!ok) return
  if (note.folder === f.name) {
    clearTimeout(saveTimer)
    note.dirty = false
    note.path = null
  }
  await store.deleteFolder(f.name)
  await refreshLibrary()
  if (!note.path) await openFirst()
}

async function openFirst() {
  const first = library.folders.flatMap((f) => f.notes)[0]
  if (first) return openNote(first.path)
  // 노트가 하나도 없으면 사용법 노트를 만든다
  const folder = library.folders[0]?.name || (await store.createFolder('시작하기'))
  const path = await store.createNote(folder, 'a4note 사용법', sampleData())
  await refreshLibrary()
  await openNote(path)
}

function sampleData() {
  return { format: 'a4note', version: 1, title: 'a4note 사용법', settings: { ...DEFAULT_SETTINGS }, doc: textToDoc(SAMPLE_NOTE), updatedAt: new Date().toISOString() }
}

// ───────── 열기·내보내기 ─────────
async function openFile() {
  const f = await store.openFile()
  if (f) await importExternal(f)
}

async function importExternal(f) {
  if (!f) return
  await flushSave()
  if (f.ext === '.note') {
    let data
    try {
      data = JSON.parse(f.text)
      if (data.format !== 'a4note') throw new Error('format')
    } catch {
      toast('a4note 노트 파일이 아니에요')
      return
    }
    if (f.inLibrary) {
      await refreshLibrary()
      return openNote(f.path)
    }
    const folder = note.folder || library.folders[0]?.name || (await store.createFolder('가져온 노트'))
    const path = await store.createNote(folder, f.name, data)
    await refreshLibrary()
    await openNote(path)
    toast(`‘${esc(folder)}’ 과목에 복사해서 열었어요`)
  } else {
    const folder = note.folder || library.folders[0]?.name || (await store.createFolder('가져온 노트'))
    const data = { format: 'a4note', version: 1, title: f.name, settings: { ...DEFAULT_SETTINGS }, doc: textToDoc(f.text), updatedAt: new Date().toISOString() }
    const path = await store.createNote(folder, f.name, data)
    await refreshLibrary()
    await openNote(path)
    toast(`${esc(f.ext)} 파일을 노트로 바꿔서 ‘${esc(folder)}’에 넣었어요`)
  }
}

async function exportNote() {
  await flushSave()
  const p = await store.exportNote(noteData(), note.name)
  if (p) toast('노트 파일로 저장했어요')
}

// ───────── 인쇄·PDF ─────────
async function withPrintMode(fn, { single = false } = {}) {
  await flushSave()
  await snapshot('인쇄·PDF')
  const coverWas = isCoverOn(editor.state)
  if (coverWas) setCover(false, true)
  editor.commands.blur()
  bubble.hide()
  const paper = PAPERS[note.settings.paper] || PAPERS['a4-2']
  const nup = !single && note.settings.paper === 'a5' && !!note.settings.nup
  layout.single = single
  $('pageStyle').textContent = nup ? '@page { size: 297mm 210mm; margin: 0 }' : `@page { size: ${paper.w}mm ${paper.h}mm; margin: 0 }`
  document.body.classList.add('printing')
  document.body.classList.toggle('mono', !!note.settings.mono)
  layout.setPrinting(true)
  await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)))
  try {
    return await fn(paper)
  } finally {
    document.body.classList.remove('printing', 'mono')
    layout.single = false
    layout.setPrinting(false)
    if (coverWas) setCover(true, true)
  }
}

async function savePdf() {
  const p = await withPrintMode((paper) => store.printPDF({ pageSize: paper.pageSize, suggested: note.name }))
  if (p) toast('PDF로 저장했어요')
}

async function exportMarkdown() {
  await flushSave()
  const p = await store.exportText(docToText(editor.getJSON()), note.name)
  if (p) toast('Markdown 파일로 저장했어요 · 「열기」로 다시 불러올 수 있어요')
}

async function exportPng() {
  try {
    const files = await withPrintMode(() => store.exportPNG({ suggested: note.name }), { single: true })
    if (files?.length) toast(`PNG ${files.length}장으로 저장했어요`)
  } catch (e) {
    toast(esc(e.message))
  }
}

async function printNote() {
  await withPrintMode(() => store.print())
}

// ───────── 이미지 ─────────
async function compressImage(file) {
  const asDataUrl = (blob) =>
    new Promise((res, rej) => {
      const r = new FileReader()
      r.onload = () => res(r.result)
      r.onerror = rej
      r.readAsDataURL(blob)
    })
  if (file.type === 'image/svg+xml' || (file.type === 'image/gif' && file.size < 3e6)) return asDataUrl(file)
  const bmp = await createImageBitmap(file)
  const scale = Math.min(1, 2000 / Math.max(bmp.width, bmp.height))
  if (scale === 1 && file.size < 1.5e6) return asDataUrl(file)
  const c = document.createElement('canvas')
  c.width = Math.round(bmp.width * scale)
  c.height = Math.round(bmp.height * scale)
  c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height)
  return file.type === 'image/png' ? c.toDataURL('image/png') : c.toDataURL('image/jpeg', 0.88)
}

async function insertImages(files, pos) {
  for (const file of files) {
    try {
      const src = await compressImage(file)
      if (pos != null) {
        editor.commands.setTextSelection(pos)
        pos = null
      }
      editor.commands.insertFigure(src)
    } catch (e) {
      console.error(e)
      toast('이미지를 넣지 못했어요')
    }
  }
}

function pickImage() {
  const input = h('input', { type: 'file', accept: 'image/png,image/jpeg,image/gif,image/webp,image/svg+xml', multiple: true })
  input.onchange = () => insertImages([...input.files], null)
  input.click()
}

// ───────── 툴바 ─────────
const BLOCK_STYLES = [
  ['body', '본문'],
  ['chapter', '챕터 제목 01.'],
  ['sub', '소제목 ①'],
  ['small', '작은 제목 1)'],
  ['quote', '강조 줄 “ ”'],
  ['memo', '메모 (인쇄 안 함)'],
]

let openPop = null
function popover(anchor, content) {
  closePop()
  const el = h('div', { class: 'popover' }, content)
  document.body.append(el)
  const r = anchor.getBoundingClientRect()
  el.style.left = `${Math.min(window.innerWidth - el.offsetWidth - 8, r.left)}px`
  el.style.top = `${r.bottom + 6}px`
  const onDown = (e) => {
    if (!el.contains(e.target) && !anchor.contains(e.target)) closePop()
  }
  setTimeout(() => document.addEventListener('mousedown', onDown))
  openPop = () => {
    el.remove()
    document.removeEventListener('mousedown', onDown)
    openPop = null
  }
}
function closePop() {
  openPop?.()
}

const tb = {}
function tbtn(label, title, run, cls = '') {
  const b = h('button', { class: `tb ${cls}`, title, html: label })
  b.addEventListener('mousedown', (e) => e.preventDefault())
  b.addEventListener('click', run)
  return b
}
const sep = () => h('span', { class: 'sep' })

function buildToolbar() {
  const bar = $('toolbar')
  tb.style = h('select', { class: 'style-select', title: '문단 종류' }, ...BLOCK_STYLES.map(([v, l]) => h('option', { value: v }, l)))
  tb.style.addEventListener('change', () => {
    editor.chain().focus().setBlockStyle(tb.style.value).run()
  })
  tb.bold = tbtn('<b>B</b>', '굵게 (⌘B)', () => editor.chain().focus().toggleBold().run())
  tb.italic = tbtn('<i style="font-family:serif">I</i>', '기울임 (⌘I)', () => editor.chain().focus().toggleItalic().run())
  tb.underline = tbtn('<u>U</u>', '밑줄 (⌘U)', () => editor.chain().focus().toggleUnderline().run())

  tb.color = tbtn('<span class="tc-icon">가</span>', '글자색 (⌘⌥1~5)', () =>
    popover(
      tb.color,
      h('div', { class: 'swatch-list' },
        ...Object.entries(TEXT_COLORS).map(([k, v], i) =>
          h('button', { class: 'swatch-row', onmousedown: (e) => e.preventDefault(), onclick: () => (editor.chain().focus().setTextColorKey(k).run(), closePop()) },
            h('span', { class: 'dot-lg', style: `background:${v.color}` }),
            h('span', { style: `color:${v.color};font-weight:700` }, v.name),
            h('span', { class: 'muted' }, v.meaning),
            h('kbd', {}, `⌘⌥${i + 1}`),
          ),
        ),
        h('button', { class: 'swatch-row', onmousedown: (e) => e.preventDefault(), onclick: () => (editor.chain().focus().unsetMark('textColor').run(), closePop()) }, h('span', { class: 'dot-lg empty' }), '글자색 없애기'),
      ),
    ),
  )
  tb.hl = tbtn('<span class="hl-icon">가</span>', '형광펜 (⌘H, ⌥1~5)', () =>
    popover(
      tb.hl,
      h('div', { class: 'swatch-list' },
        ...Object.entries(HIGHLIGHTS).map(([k, v], i) =>
          h('button', { class: 'swatch-row', onmousedown: (e) => e.preventDefault(), onclick: () => (editor.chain().focus().setHighlightColor(k).run(), closePop()) },
            h('span', { class: 'dot-lg sq', style: `background:${v.color}` }),
            h('span', { style: `background:${v.color};padding:0 4px` }, v.name),
            h('span', { class: 'muted' }, v.meaning),
            h('kbd', {}, `⌥${i + 1}`),
          ),
        ),
        h('button', { class: 'swatch-row', onmousedown: (e) => e.preventDefault(), onclick: () => (editor.chain().focus().unsetMark('highlight').run(), closePop()) }, h('span', { class: 'dot-lg sq empty' }), '형광펜 없애기'),
      ),
    ),
  )

  tb.bullet = tbtn('• 목록', '큰 항목 (줄 맨 앞 * + 스페이스)', () => editor.chain().focus().toggleMarker('bullet').run())
  tb.dash = tbtn('- 하위', '하위 항목 (- + 스페이스)', () => editor.chain().focus().toggleMarker('dash').run())
  tb.arrow = tbtn('→ 화살표 줄', '흐름·결과 줄 (-> + 스페이스)', () => editor.chain().focus().toggleMarker('arrow').run())
  tb.num = tbtn('1) 번호', '번호 목록 (1. + 스페이스)', () => editor.chain().focus().toggleMarker('num').run())

  const icon = (d) => `<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8">${d}</svg>`
  tb.box = tbtn(`${icon('<rect x="3" y="4" width="18" height="16" rx="1.5"/><path d="M3 9h18"/>')} 박스`, '박스 (⌘⇧B, [box] + 스페이스)', () => editor.chain().focus().insertBox().run())
  tb.table = tbtn(`${icon('<rect x="3" y="4" width="18" height="16" rx="1"/><path d="M3 10h18M3 15h18M9 4v16M15 4v16"/>')} 표`, '표 (| a | b | 입력 후 ↵)', () => editor.chain().focus().insertTable().run())
  tb.image = tbtn(`${icon('<rect x="3" y="4" width="18" height="16" rx="1.5"/><circle cx="9" cy="10" r="2"/><path d="M21 17l-5-5-9 8"/>')} 이미지`, '이미지 (붙여넣기·끌어놓기도 돼요)', pickImage)
  tb.math = tbtn('<i style="font-family:serif">∑</i> 수식', '수식 (⌘M, $식$)', () => editor.emit('insertMath', {}))
  tb.sym = tbtn('<span class="sym-ico">⊕</span> 기호', '기호 팔레트 (⌘.)', () => setPalette(!ui.palette))

  tb.papers = h('div', { class: 'seg' }, ...Object.entries(PAPERS).map(([id, p]) => {
    const b = h('button', { class: 'seg-btn', 'data-paper': id }, p.label)
    b.addEventListener('mousedown', (e) => e.preventDefault())
    b.addEventListener('click', () => setSetting('paper', id))
    return b
  }))
  tb.cover = tbtn('<span class="cover-ico">가</span> 가리기', '가리기 모드: 빨간 글씨를 가려요. 눌러서 하나씩 확인 (⌘⇧H)', () => setCover(!isCoverOn(editor.state)))
  tb.settings = tbtn('⚙', '노트 설정', () => openSettings())
  tb.help = tbtn('?', '문법 요약 (⌘/)', () => toggleCheatsheet())
  tb.sidebar = tbtn('☰', '노트 목록 (⌘⌥L)', () => setSidebar(!ui.sidebar))

  bar.append(
    tb.sidebar, sep(), tb.style, sep(), tb.bold, tb.italic, tb.underline, sep(), tb.color, tb.hl, sep(),
    tb.bullet, tb.dash, tb.arrow, tb.num, sep(), tb.box, tb.table, tb.image, tb.math, tb.sym, sep(),
    tb.cover, sep(), tb.papers, tb.settings, tb.help, h('span', { class: 'spacer' }), h('span', { class: 'page-count', id: 'pageCount' }, ''),
  )
}

function currentBlockStyle() {
  const { $from } = editor.state.selection
  const n = $from.parent
  if (n.type.name === 'heading') return { 1: 'chapter', 2: 'sub', 3: 'small' }[n.attrs.level]
  if (n.type.name === 'paragraph') return n.attrs.kind || 'body'
  return 'body'
}

function updateToolbar() {
  if (!tb.style) return
  tb.style.value = currentBlockStyle()
  tb.bold.classList.toggle('on', editor.isActive('bold'))
  tb.italic.classList.toggle('on', editor.isActive('italic'))
  tb.underline.classList.toggle('on', editor.isActive('underline'))
  const p = editor.state.selection.$from.parent
  const marker = p.type.name === 'paragraph' ? p.attrs.marker : null
  for (const m of ['bullet', 'dash', 'arrow', 'num']) tb[m].classList.toggle('on', marker === m)
  tb.sym.classList.toggle('on', ui.palette)
  tb.cover.classList.toggle('on', !!isCoverOn(editor.state))
}

function renderToolbarState() {
  tb.papers.querySelectorAll('[data-paper]').forEach((b) => b.classList.toggle('on', b.dataset.paper === note.settings.paper))
  updateToolbar()
}

function setSetting(key, value) {
  note.settings = { ...note.settings, [key]: value }
  if (key === 'chapterStart' || key === 'subStart') refreshNumbering(editor)
  layout.run()
  renderToolbarState()
  note.dirty = true
  markDirty()
}

function openSettings() {
  const s = note.settings
  const num = (key, label) => {
    const input = h('input', { type: 'number', min: 1, max: 99, value: s[key], class: 'num-input' })
    input.addEventListener('change', () => setSetting(key, Math.max(1, Math.min(99, Number(input.value) || 1))))
    return h('label', { class: 'set-row' }, h('span', {}, label), input)
  }
  const radio = (key, options, label) =>
    h('div', { class: 'set-row' }, h('span', {}, label),
      h('div', { class: 'seg' }, ...options.map(([v, l]) => {
        const b = h('button', { class: `seg-btn ${s[key] === v ? 'on' : ''}` }, l)
        b.onclick = () => {
          setSetting(key, v)
          b.parentElement.querySelectorAll('button').forEach((x) => x.classList.toggle('on', x === b))
        }
        return b
      })),
    )
  const check = (label, get, set) => {
    const input = h('input', { type: 'checkbox' })
    input.checked = get()
    input.onchange = () => set(input.checked)
    return h('label', { class: 'set-row' }, h('span', {}, label), input)
  }
  popover(
    tb.settings,
    h('div', { class: 'settings' },
      h('div', { class: 'set-title' }, '이 노트'),
      radio('margin', [['narrow', '좁게 1.27cm'], ['normal', '보통 2cm']], '여백'),
      num('chapterStart', '챕터 시작 번호 (01.)'),
      num('subStart', '소제목 시작 번호 (①)'),
      check('흑백 인쇄 (형광펜 → 회색, 색 글자 → 굵게)', () => !!note.settings.mono, (v) => setSetting('mono', v)),
      check('A5 ×2 모아찍기 (A5 반절일 때 A4 가로 한 장에 두 쪽)', () => !!note.settings.nup, (v) => setSetting('nup', v)),
      h('div', { class: 'set-title' }, '앱 전체'),
      check('기호 자동 변환 ((+) → ⊕ 등)', () => ui.symbolsOn, (v) => ((ui.symbolsOn = v), saveUi())),
      store.isApp ? h('button', { class: 'btn small', onclick: () => store.revealLibrary() }, 'Finder에서 노트 폴더 보기') : null,
    ),
  )
}

function setCover(on, quiet = false) {
  editor.commands.setCoverMode(on)
  document.body.classList.toggle('covering', on)
  if (on && !quiet) {
    const n = editor.state.doc.textContent && document.querySelectorAll('.cover-hidden').length
    toast(n ? `빨간 글씨 ${n}곳을 가렸어요 · 누르면 보이고, 다시 누르면 가려져요` : '가릴 빨간 글씨가 없어요 · {r:외울 말} 또는 ⌘⌥1 로 빨간 글씨를 만드세요')
  }
  updateToolbar()
}

function setSidebar(v) {
  ui.sidebar = v
  saveUi()
  $('sidebar').hidden = !v
}
function setPalette(v) {
  ui.palette = v
  saveUi()
  $('palette').hidden = !v
  updateToolbar()
}

// ───────── 명령 연결 ─────────
const commands = {
  new: () => newNote(),
  open: () => openFile(),
  save: async () => {
    note.dirty = true
    await flushSave()
    toast('저장했어요', 1200)
  },
  export: () => exportNote(),
  exportMd: () => exportMarkdown(),
  exportPng: () => exportPng(),
  pdf: () => savePdf(),
  print: () => printNote(),
  undo: () => editor.chain().focus().undo().run(),
  redo: () => editor.chain().focus().redo().run(),
  bold: () => editor.chain().focus().toggleBold().run(),
  underline: () => editor.chain().focus().toggleUnderline().run(),
  highlight: () => editor.chain().focus().setHighlightColor(editor.storage.noteBehavior.lastHighlight).run(),
  math: () => editor.emit('insertMath', {}),
  box: () => editor.chain().focus().insertBox().run(),
  symbols: () => editor.emit('symbolSearch', {}),
  cheatsheet: () => toggleCheatsheet(),
  toggleSidebar: () => setSidebar(!ui.sidebar),
  togglePalette: () => setPalette(!ui.palette),
  cover: () => setCover(!isCoverOn(editor.state)),
  versions: () => openVersions(),
  flush: async () => {
    await flushSave().catch(() => {})
    store.flushed()
  },
}
store.onMenu((cmd) => commands[cmd]?.())
store.onOpenPath(async (p) => importExternal(await store.readExternal(p)))

// 브라우저 미리보기에서는 메뉴가 없으므로 직접 단축키 처리
if (!store.isApp) {
  document.addEventListener('keydown', (e) => {
    if (!e.metaKey && !e.ctrlKey) return
    const k = e.key.toLowerCase()
    const map = { s: e.shiftKey ? 'export' : 'save', o: 'open', p: 'print', n: 'new', e: e.shiftKey ? 'pdf' : null }
    const cmd = map[k]
    if (cmd) {
      e.preventDefault()
      commands[cmd]()
    }
  })
}

$('btnOpen').onclick = () => commands.open()
$('btnExport').onclick = () =>
  popover(
    $('btnExport'),
    h('div', { class: 'swatch-list export-menu' },
      ...[
        ['노트 파일 (.note)', 'a4note에서 그대로 다시 열기 · ⌘⇧S', 'export'],
        ['Markdown (.md)', '다른 앱에서 열기 · a4note로 다시 불러오기', 'exportMd'],
        ['쪽마다 PNG', '태블릿 필기 앱에 넣기 (고해상도)', 'exportPng'],
      ].map(([t, d, cmd]) => h('button', { class: 'swatch-row', onclick: () => (closePop(), commands[cmd]()) }, h('b', {}, t), h('span', { class: 'muted' }, d))),
    ),
  )
$('btnPrint').onclick = () => commands.print()
$('btnPdf').onclick = () => commands.pdf()
$('btnVersions').onclick = () => commands.versions()
$('btnNewNote').onclick = () => newNote()
$('btnAddFolder').onclick = () => addFolder()
$('crumbTitle').onclick = () => note.path && renameNote(note.path, note.name)
window.addEventListener('beforeunload', () => {
  if (note.dirty) saveNow()
})

// 종이 바깥 회색 영역을 누르면 편집기로
$('workspace').addEventListener('mousedown', (e) => {
  if (e.target === $('workspace') || e.target === $('stack') || e.target.classList.contains('page')) {
    e.preventDefault()
    editor.commands.focus('end')
  }
})

// 자동 점검용 (Electron 자가 점검에서 호출)
window.__a4selfTest = async () => {
  const out = await withPrintMode((paper) => store.printPDFTo({ pageSize: paper.pageSize }))
  const png = await withPrintMode(() => store.exportPNGTo({ suggested: note.name }), { single: true })
  return { pages: layout.pages, out, png: png?.length ?? null, blocks: editor.view.dom.children.length }
}

// ───────── 시작 ─────────
async function start() {
  buildToolbar()
  setSidebar(ui.sidebar)
  setPalette(ui.palette)
  document.body.classList.toggle('is-app', store.isApp)
  await refreshLibrary()
  const all = library.folders.flatMap((f) => f.notes)
  if (ui.lastPath && all.some((n) => n.path === ui.lastPath)) await openNote(ui.lastPath)
  else await openFirst()
}
start()
