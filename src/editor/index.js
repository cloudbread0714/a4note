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
  return editor
}

/** 노트 설정(시작 번호 등)이 바뀌었을 때 번호 다시 매기기 */
export function refreshNumbering(editor) {
  editor.view.dispatch(editor.state.tr.setMeta(numberingKey, true))
}
