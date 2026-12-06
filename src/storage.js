// 저장소: Mac 앱에서는 window.a4(파일), 브라우저 미리보기에서는 localStorage 로 흉내
const KEY = 'a4note:mem-library'

function memStore() {
  const load = () => JSON.parse(localStorage.getItem(KEY) || '{"folders":{}}')
  const save = (s) => localStorage.setItem(KEY, JSON.stringify(s))
  const split = (p) => {
    const [, folder, name] = p.match(/^mem:\/\/([^/]+)\/(.+)\.note$/)
    return { folder, name }
  }
  const unique = (obj, base) => {
    let n = base
    for (let i = 2; n in obj; i++) n = `${base} ${i}`
    return n
  }
  const sortKo = (a, b) => a.localeCompare(b, 'ko', { numeric: true })
  return {
    isApp: false,
    async listLibrary() {
      const s = load()
      return {
        root: 'mem://',
        folders: Object.keys(s.folders).sort(sortKo).map((f) => ({
          name: f,
          notes: Object.keys(s.folders[f]).sort(sortKo).map((n) => ({ name: n, path: `mem://${f}/${n}.note`, mtime: 0 })),
        })),
      }
    },
    async readNote(p) {
      const { folder, name } = split(p)
      return structuredClone(load().folders[folder][name])
    },
    async writeNote(p, data) {
      const s = load()
      const { folder, name } = split(p)
      s.folders[folder][name] = data
      save(s)
      return { mtime: Date.now() }
    },
    async createNote(folder, name, data) {
      const s = load()
      s.folders[folder] ||= {}
      const n = unique(s.folders[folder], name)
      s.folders[folder][n] = data
      save(s)
      return `mem://${folder}/${n}.note`
    },
    async renameNote(p, newName) {
      const s = load()
      const { folder, name } = split(p)
      if (name === newName) return p
      const n = unique(s.folders[folder], newName)
      s.folders[folder][n] = s.folders[folder][name]
      delete s.folders[folder][name]
      save(s)
      return `mem://${folder}/${n}.note`
    },
    async deleteNote(p) {
      const s = load()
      const { folder, name } = split(p)
      delete s.folders[folder][name]
      save(s)
    },
    async createFolder(name) {
      const s = load()
      const n = unique(s.folders, name)
      s.folders[n] = {}
      save(s)
      return n
    },
    async renameFolder(oldName, name) {
      const s = load()
      const n = unique(s.folders, name)
      s.folders[n] = s.folders[oldName]
      delete s.folders[oldName]
      save(s)
      return n
    },
    async deleteFolder(name) {
      const s = load()
      delete s.folders[name]
      save(s)
    },
    async saveVersion(id, data, reason) {
      const k = `a4note:versions:${id}`
      const list = JSON.parse(localStorage.getItem(k) || '[]')
      const t = Date.now()
      list.unshift({ time: t, reason, data })
      try {
        localStorage.setItem(k, JSON.stringify(list.slice(0, 20)))
      } catch {}
      return t
    },
    async listVersions(id) {
      return JSON.parse(localStorage.getItem(`a4note:versions:${id}`) || '[]').map(({ time, reason }) => ({ time, reason }))
    },
    async readVersion(id, time) {
      return JSON.parse(localStorage.getItem(`a4note:versions:${id}`) || '[]').find((v) => v.time === time)?.data
    },
    async exportText(text, suggested) {
      const a = document.createElement('a')
      a.href = URL.createObjectURL(new Blob([text], { type: 'text/markdown' }))
      a.download = `${suggested}.md`
      a.click()
      return a.download
    },
    async exportPNG() {
      throw new Error('PNG 내보내기는 Mac 앱에서만 돼요')
    },
    async exportPNGTo() {
      return null
    },
    async exportNote(data, suggested) {
      const a = document.createElement('a')
      a.href = URL.createObjectURL(new Blob([JSON.stringify(data)], { type: 'application/json' }))
      a.download = `${suggested}.note`
      a.click()
      return a.download
    },
    async openFile() {
      return new Promise((resolve) => {
        const input = document.createElement('input')
        input.type = 'file'
        input.accept = '.note,.md,.txt'
        input.onchange = async () => {
          const f = input.files[0]
          if (!f) return resolve(null)
          const ext = f.name.slice(f.name.lastIndexOf('.')).toLowerCase()
          resolve({ path: f.name, name: f.name.slice(0, -ext.length), ext, text: await f.text(), inLibrary: false })
        }
        input.click()
      })
    },
    readExternal: async () => null,
    async printPDF() {
      window.print()
      return null
    },
    printPDFTo: async () => null,
    async print() {
      window.print()
      return { ok: true }
    },
    revealLibrary: async () => {},
    onMenu: () => {},
    onOpenPath: () => {},
    flushed: () => {},
  }
}

export const store = window.a4 ? { ...window.a4, isApp: true } : memStore()
