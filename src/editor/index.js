// 편집기 조립
import { Editor } from '@tiptap/core'
import StarterKit from '@tiptap/starter-kit'
import Bold from '@tiptap/extension-bold'
import Italic from '@tiptap/extension-italic'
import Underline from '@tiptap/extension-underline'
import {
  Paragraph, Heading, Box, BoxSection, BoxHead, PageBreak, MathInline, MathBlock, Figure,
  NoteTable, NoteTableCell, NoteTableHeader, TableRow, Highlight, TextColor,
} from './nodes.js'
import { NoteBehavior } from './behavior.js'
import { Numbering, numberingKey } from './numbering.js'
import { TableResize } from './tableResize.js'
import { SlashSearch } from './slash.js'
import { CoverMode } from './cover.js'

// 기본 입력 규칙(__굵게__ 등)은 노트 문법과 겹치므로 끄고, behavior.js 의 규칙을 쓴다
const noRules = { addInputRules: () => [], addPasteRules: () => [] }

export function createEditor({ element, content, getMeta, isSymbolsOn, onPasteFiles }) {
  const editor = new Editor({
    element,
    content,
    extensions: [
      StarterKit.configure({
        paragraph: false,
        heading: false,
        bold: false,
        italic: false,
        underline: false,
        strike: false,
        link: false,
        blockquote: false,
        bulletList: false,
        orderedList: false,
        listItem: false,
        listKeymap: false,
        codeBlock: false,
        horizontalRule: false,
        gapcursor: false,
        dropcursor: { color: '#2F5BD3', width: 2 },
        trailingNode: { node: 'paragraph' },
      }),
      Bold.extend(noRules),
      Italic.extend(noRules),
      Underline.extend(noRules),
      Paragraph,
      Heading,
      Box,
      BoxSection,
      BoxHead,
      PageBreak,
      MathInline,
      MathBlock,
      Figure,
      NoteTable,
      TableRow,
      NoteTableHeader,
      NoteTableCell,
      Highlight,
      TextColor,
      NoteBehavior.configure({ isSymbolsOn }),
      Numbering.configure({ getMeta }),
      TableResize,
      SlashSearch,
      CoverMode,
    ],
    editorProps: {
      attributes: { spellcheck: 'false', class: 'note-body' },
      handlePaste(view, event) {
        const files = [...(event.clipboardData?.files || [])].filter((f) => f.type.startsWith('image/'))
        if (!files.length) return false
        onPasteFiles(files, null)
        return true
      },
      handleDrop(view, event, _slice, moved) {
        if (moved) return false
        const files = [...(event.dataTransfer?.files || [])].filter((f) => f.type.startsWith('image/'))
        if (!files.length) return false
        const at = view.posAtCoords({ left: event.clientX, top: event.clientY })
        onPasteFiles(files, at?.pos ?? null)
        return true
      },
    },
  })
  fixPosAtCoords(editor.view)
  return editor
}

/**
 * 박스·표는 겉 요소 높이가 0 이고 줄들이 쪽 배치 엔진에 의해 절대 위치로 놓인다.
 * ProseMirror 의 posAtCoords 는 겉 요소 사각형을 보고 "박스 아래를 눌렀다"고 판단해
 * 엉뚱한 곳(첫 블록 등)에 커서를 놓으므로, 박스·표 안에서는 브라우저가 찾은 글자 위치를 쓴다.
 */
function fixPosAtCoords(view) {
  const orig = view.posAtCoords.bind(view)
  const caretAt = (x, y) => {
    if (document.caretPositionFromPoint) {
      const c = document.caretPositionFromPoint(x, y)
      return c && { node: c.offsetNode, offset: c.offset }
    }
    const r = document.caretRangeFromPoint?.(x, y)
    return r && { node: r.startContainer, offset: r.startOffset }
  }
  view.posAtCoords = (coords) => {
    const elt = document.elementFromPoint?.(coords.left, coords.top)
    if (!elt || !view.dom.contains(elt) || !elt.closest('.box-sec, .ProseMirror > .tableWrapper td, .ProseMirror > .tableWrapper th')) return orig(coords)
    // 편집 안 되는 부분(수식 등): 그 노드 바로 앞
    if (elt.closest('[contenteditable="false"]')) {
      const desc = view.docView?.nearestDesc(elt, true)
      return desc ? { pos: desc.posBefore, inside: desc.posBefore } : orig(coords)
    }
    const caret = caretAt(coords.left, coords.top)
    if (!caret || !view.dom.contains(caret.node)) return orig(coords)
    try {
      const pos = view.posAtDOM(caret.node, caret.offset)
      const desc = view.docView?.nearestDesc(elt, true)
      return { pos, inside: desc ? desc.posAtStart - desc.border : -1 }
    } catch {
      return orig(coords)
    }
  }
}

/** 노트 설정(시작 번호 등)이 바뀌었을 때 번호 다시 매기기 */
export function refreshNumbering(editor) {
  editor.view.dispatch(editor.state.tr.setMeta(numberingKey, true))
}
