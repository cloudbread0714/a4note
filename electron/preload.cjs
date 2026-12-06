// 화면(renderer)에 열어 주는 기능만 모아 둔 다리
const { contextBridge, ipcRenderer } = require('electron')

const call = (ch) => (...args) => ipcRenderer.invoke(ch, ...args)

contextBridge.exposeInMainWorld('a4', {
  listLibrary: call('lib:list'),
  revealLibrary: call('lib:reveal'),
  readNote: call('note:read'),
  writeNote: call('note:write'),
  createNote: call('note:create'),
  renameNote: call('note:rename'),
  deleteNote: call('note:delete'),
  createFolder: call('folder:create'),
  renameFolder: call('folder:rename'),
  deleteFolder: call('folder:delete'),
  exportNote: call('file:export'),
  exportText: call('file:exportText'),
  exportPNG: call('print:png'),
  exportPNGTo: call('print:pngTo'),
  openFile: call('file:open'),
  readExternal: call('file:readExternal'),
  printPDF: call('print:pdf'),
  printPDFTo: call('print:pdfTo'),
  print: call('print:print'),
  saveVersion: call('versions:save'),
  listVersions: call('versions:list'),
  readVersion: call('versions:read'),
  onMenu: (cb) => ipcRenderer.on('menu', (_e, cmd) => cb(cmd)),
  onOpenPath: (cb) => ipcRenderer.on('open-path', (_e, p) => cb(p)),
  flushed: () => ipcRenderer.send('flushed'),
})
