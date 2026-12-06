// a4note 메인 프로세스: 창, 메뉴, 노트 파일 저장소, PDF
const { app, BrowserWindow, Menu, ipcMain, dialog, shell } = require('electron')
const path = require('node:path')
const fs = require('node:fs/promises')
const fsSync = require('node:fs')
const fssync = require('node:fs')

const isDev = !!process.env.VITE_DEV_SERVER_URL
const NOTE_EXT = '.note'
let win = null
let pendingOpen = [] // 앱이 뜨기 전에 Finder 에서 연 파일

// ───────── 노트 보관함 (~/Documents/a4note) ─────────
const libraryRoot = () => process.env.A4NOTE_LIBRARY || path.join(app.getPath('documents'), 'a4note')
const trashRoot = () => path.join(libraryRoot(), '.휴지통')

function safeName(name) {
  return String(name).replace(/[\/\\:*?"<>|]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 80) || '제목 없음'
}

/** 보관함 안 경로인지 */
function inLibrary(p) {
  const rel = path.relative(libraryRoot(), path.resolve(p))
  return !!rel && !rel.startsWith('..') && !path.isAbsolute(rel)
}
function assertLibrary(p) {
  if (!inLibrary(p)) throw new Error('보관함 밖 경로는 쓸 수 없어요')
}

function uniquePath(dir, base, ext) {
  let p = path.join(dir, base + ext)
  for (let i = 2; fssync.existsSync(p); i++) p = path.join(dir, `${base} ${i}${ext}`)
  return p
}

async function writeAtomic(file, text) {
  const tmp = `${file}.tmp-${process.pid}`
  await fs.writeFile(tmp, text, 'utf8')
  await fs.rename(tmp, file)
}

async function cleanTrash() {
  // 30일 지난 휴지통 항목 삭제
  try {
    const items = await fs.readdir(trashRoot())
    const limit = Date.now() - 30 * 24 * 3600 * 1000
    for (const it of items) {
      const p = path.join(trashRoot(), it)
      const st = await fs.stat(p)
      if (st.mtimeMs < limit) await fs.rm(p, { recursive: true, force: true })
    }
  } catch {}
}

async function moveToTrash(p) {
  await fs.mkdir(trashRoot(), { recursive: true })
  const stamp = new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-')
  const dest = path.join(trashRoot(), `${stamp} ${path.basename(p)}`)
  await fs.rename(p, dest)
  const now = new Date()
  await fs.utimes(dest, now, now)
}

async function listLibrary() {
  const root = libraryRoot()
  await fs.mkdir(root, { recursive: true })
  const entries = await fs.readdir(root, { withFileTypes: true })
  const folders = []
  for (const e of entries) {
    if (!e.isDirectory() || e.name.startsWith('.')) continue
    const dir = path.join(root, e.name)
    const files = await fs.readdir(dir)
    const notes = []
    for (const f of files) {
      if (!f.endsWith(NOTE_EXT)) continue
      const p = path.join(dir, f)
      const st = await fs.stat(p)
      notes.push({ name: f.slice(0, -NOTE_EXT.length), path: p, mtime: st.mtimeMs })
    }
    notes.sort((a, b) => a.name.localeCompare(b.name, 'ko', { numeric: true }))
    folders.push({ name: e.name, notes })
  }
  folders.sort((a, b) => a.name.localeCompare(b.name, 'ko', { numeric: true }))
  return { root, folders }
}

// ───────── IPC ─────────
function registerIpc() {
  ipcMain.handle('lib:list', () => listLibrary())

  ipcMain.handle('note:read', async (_e, p) => JSON.parse(await fs.readFile(p, 'utf8')))

  ipcMain.handle('note:write', async (_e, p, data) => {
    assertLibrary(p)
    await writeAtomic(p, JSON.stringify(data))
    return { mtime: Date.now() }
  })

  ipcMain.handle('note:create', async (_e, folder, name, data) => {
    const dir = path.join(libraryRoot(), safeName(folder))
    assertLibrary(dir)
    await fs.mkdir(dir, { recursive: true })
    const p = uniquePath(dir, safeName(name), NOTE_EXT)
    await writeAtomic(p, JSON.stringify(data))
    return p
  })

  ipcMain.handle('note:rename', async (_e, p, name) => {
    assertLibrary(p)
    if (path.basename(p, NOTE_EXT) === safeName(name)) return p
    const dest = uniquePath(path.dirname(p), safeName(name), NOTE_EXT)
    await fs.rename(p, dest)
    return dest
  })

  ipcMain.handle('note:delete', async (_e, p) => {
    assertLibrary(p)
    await moveToTrash(p)
  })

  ipcMain.handle('folder:create', async (_e, name) => {
    const dir = uniquePath(libraryRoot(), safeName(name), '')
    await fs.mkdir(dir, { recursive: true })
    return path.basename(dir)
  })

  ipcMain.handle('folder:rename', async (_e, oldName, name) => {
    const src = path.join(libraryRoot(), safeName(oldName))
    assertLibrary(src)
    const dest = uniquePath(libraryRoot(), safeName(name), '')
    await fs.rename(src, dest)
    return path.basename(dest)
  })

  ipcMain.handle('folder:delete', async (_e, name) => {
    const dir = path.join(libraryRoot(), safeName(name))
    assertLibrary(dir)
    await moveToTrash(dir)
  })

  ipcMain.handle('file:export', async (_e, data, suggested) => {
    const r = await dialog.showSaveDialog(win, {
      title: '노트 파일로 저장',
      defaultPath: path.join(app.getPath('desktop'), safeName(suggested) + NOTE_EXT),
      filters: [{ name: 'a4note 노트', extensions: ['note'] }],
    })
    if (r.canceled || !r.filePath) return null
    await writeAtomic(r.filePath, JSON.stringify(data))
    return r.filePath
  })

  ipcMain.handle('file:exportText', async (_e, text, suggested) => {
    const r = await dialog.showSaveDialog(win, {
      title: 'Markdown(.md)으로 내보내기',
      defaultPath: path.join(app.getPath('desktop'), safeName(suggested) + '.md'),
      filters: [{ name: 'Markdown', extensions: ['md'] }],
    })
    if (r.canceled || !r.filePath) return null
    await writeAtomic(r.filePath, String(text))
    return r.filePath
  })

  // 쪽마다 PNG: 인쇄 화면으로 바꾼 뒤 쪽 영역을 고해상도로 찍는다
  async function capturePages(dir, base, scale = 3) {
    const dbg = win.webContents.debugger
    const attached = dbg.isAttached()
    if (!attached) dbg.attach('1.3')
    const files = []
    try {
      await dbg.sendCommand('Emulation.setEmulatedMedia', { media: 'print' })
      const { result } = await dbg.sendCommand('Runtime.evaluate', {
        expression: `JSON.stringify([...document.querySelectorAll('#pages .page')].map((p) => { const r = p.getBoundingClientRect(); return [r.left + scrollX, r.top + scrollY, r.width, r.height] }))`,
        returnByValue: true,
      })
      const rects = JSON.parse(result.value)
      const pad = String(rects.length).length
      for (let i = 0; i < rects.length; i++) {
        const [x, y, width, height] = rects[i]
        const shot = await dbg.sendCommand('Page.captureScreenshot', { format: 'png', captureBeyondViewport: true, fromSurface: true, clip: { x, y, width, height, scale } })
        const f = path.join(dir, `${base} ${String(i + 1).padStart(pad, '0')}쪽.png`)
        await fs.writeFile(f, Buffer.from(shot.data, 'base64'))
        files.push(f)
      }
    } finally {
      await dbg.sendCommand('Emulation.setEmulatedMedia', { media: '' }).catch(() => {})
      if (!attached) dbg.detach()
    }
    return files
  }

  ipcMain.handle('print:png', async (_e, { suggested }) => {
    const r = await dialog.showOpenDialog(win, {
      title: 'PNG를 저장할 폴더 고르기',
      defaultPath: app.getPath('desktop'),
      buttonLabel: '여기에 저장',
      properties: ['openDirectory', 'createDirectory'],
    })
    if (r.canceled || !r.filePaths[0]) return null
    const files = await capturePages(r.filePaths[0], safeName(suggested))
    if (files[0]) shell.showItemInFolder(files[0])
    return files
  })

  // 자동 점검용: A4NOTE_PNG_OUT 폴더가 있을 때만
  ipcMain.handle('print:pngTo', async (_e, { suggested }) => {
    const dir = process.env.A4NOTE_PNG_OUT
    if (!dir) return null
    await fs.mkdir(dir, { recursive: true })
    return capturePages(dir, safeName(suggested))
  })

  ipcMain.handle('file:open', async () => {
    const r = await dialog.showOpenDialog(win, {
      title: '노트 열기',
      properties: ['openFile'],
      filters: [{ name: '노트', extensions: ['note', 'md', 'txt'] }],
    })
    if (r.canceled || !r.filePaths[0]) return null
    return readExternal(r.filePaths[0])
  })

  ipcMain.handle('file:readExternal', (_e, p) => readExternal(p))

  const pdfOptions = (pageSize) => ({ pageSize, printBackground: true, preferCSSPageSize: true, margins: { marginType: 'none' } })

  ipcMain.handle('print:pdf', async (_e, { pageSize, suggested }) => {
    const r = await dialog.showSaveDialog(win, {
      title: 'PDF로 저장',
      defaultPath: path.join(app.getPath('desktop'), safeName(suggested) + '.pdf'),
      filters: [{ name: 'PDF', extensions: ['pdf'] }],
    })
    if (r.canceled || !r.filePath) return null
    await fs.writeFile(r.filePath, await win.webContents.printToPDF(pdfOptions(pageSize)))
    shell.openPath(r.filePath)
    return r.filePath
  })

  // 자동 점검용: A4NOTE_PDF_OUT 이 있을 때만 대화상자 없이 저장
  ipcMain.handle('print:pdfTo', async (_e, { pageSize }) => {
    const out = process.env.A4NOTE_PDF_OUT
    if (!out) return null
    await fs.writeFile(out, await win.webContents.printToPDF(pdfOptions(pageSize)))
    return out
  })

  ipcMain.handle(
    'print:print',
    () => new Promise((resolve) => win.webContents.print({ printBackground: true, margins: { marginType: 'none' } }, (ok, reason) => resolve({ ok, reason }))),
  )

  // 버전 기록: 라이브러리/.버전/<노트 id>/<시각>.json (노트마다 최근 50개)
  const versionDir = (id) => {
    if (!/^[A-Za-z0-9-]{8,64}$/.test(String(id))) throw new Error('bad id')
    return path.join(libraryRoot(), '.버전', id)
  }
  ipcMain.handle('versions:save', async (_e, id, data, reason) => {
    const dir = versionDir(id)
    await fs.mkdir(dir, { recursive: true })
    let t = Date.now()
    while (fsSync.existsSync(path.join(dir, `${t}.json`))) t++
    await writeAtomic(path.join(dir, `${t}.json`), JSON.stringify({ time: t, reason, data }))
    const files = (await fs.readdir(dir)).filter((f) => /^\d+\.json$/.test(f)).sort((a, b) => parseInt(b) - parseInt(a))
    for (const f of files.slice(50)) await fs.rm(path.join(dir, f), { force: true })
    return t
  })
  ipcMain.handle('versions:list', async (_e, id) => {
    const dir = versionDir(id)
    let files = []
    try {
      files = (await fs.readdir(dir)).filter((f) => /^\d+\.json$/.test(f))
    } catch {
      return []
    }
    const out = []
    for (const f of files) {
      try {
        const v = JSON.parse(await fs.readFile(path.join(dir, f), 'utf8'))
        out.push({ time: v.time, reason: v.reason })
      } catch {}
    }
    return out.sort((a, b) => b.time - a.time)
  })
  ipcMain.handle('versions:read', async (_e, id, time) => {
    const v = JSON.parse(await fs.readFile(path.join(versionDir(id), `${Number(time)}.json`), 'utf8'))
    return v.data
  })

  ipcMain.handle('lib:reveal', (_e, p) => shell.showItemInFolder(p || libraryRoot()))
}

async function readExternal(p) {
  const text = await fs.readFile(p, 'utf8')
  const ext = path.extname(p).toLowerCase()
  return { path: p, name: path.basename(p, ext), ext, text, inLibrary: inLibrary(p) }
}

// ───────── 메뉴 ─────────
function send(cmd) {
  win?.webContents.send('menu', cmd)
}

function buildMenu() {
  // 편집기에서 직접 처리하는 단축키(⌘Z, ⌘H, ⌘M 등)는 시스템에 등록하지 않고 표시만 한다
  const shown = (label, accelerator, cmd) => ({ label, accelerator, registerAccelerator: false, click: () => send(cmd) })
  const template = [
    {
      label: 'a4note',
      submenu: [
        { role: 'about', label: 'a4note 정보' },
        { type: 'separator' },
        { label: '노트 폴더 열기', click: () => shell.openPath(libraryRoot()) },
        { type: 'separator' },
        { label: 'a4note 가리기', click: () => app.hide() }, // ⌘H 는 형광펜에 씀
        { role: 'hideOthers', label: '기타 가리기' },
        { type: 'separator' },
        { role: 'quit', label: 'a4note 종료' },
      ],
    },
    {
      label: '파일',
      submenu: [
        { label: '새 노트', accelerator: 'Cmd+N', click: () => send('new') },
        { label: '열기…', accelerator: 'Cmd+O', click: () => send('open') },
        { type: 'separator' },
        { label: '저장', accelerator: 'Cmd+S', click: () => send('save') },
        { label: '노트 파일로 내보내기…', accelerator: 'Cmd+Shift+S', click: () => send('export') },
        { label: 'Markdown(.md)으로 내보내기…', click: () => send('exportMd') },
        { label: '쪽마다 PNG로 내보내기…', click: () => send('exportPng') },
        { type: 'separator' },
        { label: 'PDF로 저장…', accelerator: 'Cmd+Shift+E', click: () => send('pdf') },
        { label: '인쇄…', accelerator: 'Cmd+P', click: () => send('print') },
      ],
    },
    {
      label: '편집',
      submenu: [
        shown('실행 취소', 'Cmd+Z', 'undo'),
        shown('다시 실행', 'Cmd+Shift+Z', 'redo'),
        { type: 'separator' },
        { role: 'cut', label: '오려두기' },
        { role: 'copy', label: '복사' },
        { role: 'paste', label: '붙여넣기' },
        { role: 'selectAll', label: '전체 선택' },
      ],
    },
    {
      label: '서식',
      submenu: [
        shown('굵게', 'Cmd+B', 'bold'),
        shown('밑줄', 'Cmd+U', 'underline'),
        shown('형광펜', 'Cmd+H', 'highlight'),
        shown('수식', 'Cmd+M', 'math'),
        shown('박스', 'Cmd+Shift+B', 'box'),
        shown('기호 검색', 'Cmd+.', 'symbols'),
        { type: 'separator' },
        shown('문법 요약', 'Cmd+/', 'cheatsheet'),
      ],
    },
    {
      label: '보기',
      submenu: [
        { label: '노트 목록 보이기/숨기기', accelerator: 'Cmd+Alt+L', click: () => send('toggleSidebar') },
        { label: '기호 팔레트 보이기/숨기기', accelerator: 'Cmd+Alt+K', click: () => send('togglePalette') },
        { label: '가리기 모드 (빨간 글씨)', accelerator: 'Cmd+Shift+H', click: () => send('cover') },
        { label: '버전 기록…', click: () => send('versions') },
        { type: 'separator' },
        { role: 'togglefullscreen', label: '전체 화면' },
        ...(isDev ? [{ type: 'separator' }, { role: 'toggleDevTools' }, { role: 'reload' }] : []),
      ],
    },
    {
      label: '윈도우',
      role: 'window',
      submenu: [{ label: '최소화', click: () => win?.minimize() }, { role: 'zoom', label: '확대/축소' }, { role: 'close', label: '닫기' }],
    },
  ]
  Menu.setApplicationMenu(Menu.buildFromTemplate(template))
}

// ───────── 창 ─────────
function createWindow() {
  win = new BrowserWindow({
    width: 1440,
    height: 960,
    minWidth: 900,
    minHeight: 600,
    title: 'a4note',
    titleBarStyle: 'hiddenInset',
    backgroundColor: '#E6E4DF',
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      spellcheck: false,
    },
  })
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:/.test(url)) shell.openExternal(url)
    return { action: 'deny' }
  })
  win.webContents.on('will-navigate', (e) => e.preventDefault())

  if (isDev) win.loadURL(process.env.VITE_DEV_SERVER_URL)
  else win.loadFile(path.join(__dirname, '..', 'dist', 'index.html'))

  win.webContents.on('did-finish-load', () => {
    for (const p of pendingOpen) win.webContents.send('open-path', p)
    pendingOpen = []
    if (process.env.A4NOTE_SELFTEST) selfTest()
  })
  // 닫기 전에 저장 마무리
  let closing = false
  win.on('close', (e) => {
    if (closing) return
    e.preventDefault()
    closing = true
    const done = () => win && !win.isDestroyed() && win.destroy()
    ipcMain.once('flushed', done)
    setTimeout(done, 2000)
    send('flush')
  })
  win.on('closed', () => (win = null))
}

// 자동 점검: 화면 캡처 + PDF 출력 후 종료 (A4NOTE_SELFTEST=1, A4NOTE_PDF_OUT, A4NOTE_SHOT)
async function selfTest() {
  await new Promise((r) => setTimeout(r, 2500))
  try {
    if (process.env.A4NOTE_SHOT) await fs.writeFile(process.env.A4NOTE_SHOT, (await win.webContents.capturePage()).toPNG())
    const r = await win.webContents.executeJavaScript('window.__a4selfTest ? window.__a4selfTest() : "no hook"')
    console.log('SELFTEST', JSON.stringify(r))
  } catch (e) {
    console.log('SELFTEST-ERROR', e.message)
  }
  app.exit(0)
}

app.on('open-file', (e, p) => {
  e.preventDefault()
  if (win && !win.webContents.isLoading()) win.webContents.send('open-path', p)
  else pendingOpen.push(p)
})

app.setName('a4note')
app.whenReady().then(() => {
  registerIpc()
  buildMenu()
  createWindow()
  cleanTrash()
  app.on('activate', () => {
    if (!BrowserWindow.getAllWindows().length) createWindow()
  })
})

app.on('window-all-closed', () => app.quit())
