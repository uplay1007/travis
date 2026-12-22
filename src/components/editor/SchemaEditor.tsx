import { useState, useEffect, useRef, useCallback, useMemo, type MutableRefObject } from 'react'
import CodeMirror, { ExternalChange } from '@uiw/react-codemirror'
import { Transaction } from '@codemirror/state'
import { EditorView, type ViewUpdate } from '@codemirror/view'
import { StreamLanguage } from '@codemirror/language'
import { linter, setDiagnostics, type Diagnostic } from '@codemirror/lint'
import { oneDark } from '@codemirror/theme-one-dark'
import { schemaToDSL, dslToSchema, type DSLResult, type DSLTarget, type DSLDiagnostic } from '../../utils/schemaDSL'
import type { Schema } from '../../types/schema'
import styles from './SchemaEditor.module.css'

const KEYWORDS = new Set(['Table', 'Relations', 'Layout'])
const MODIFIERS = new Set(['pk', 'unique', 'null', 'view', 'comment'])

const schemaLang = StreamLanguage.define<Record<string, never>>({
  startState: () => ({}),
  token(stream) {
    if (stream.eatSpace()) return null
    if (stream.match(/"(?:[^"\\]|\\.)*"/)) return 'string'
    if (stream.match(/\/\/[^\n]*/)) return 'comment'
    if (stream.match(/[01*+]--[01*+]/)) return 'number'
    if (stream.match(/--[^\n]*/)) return 'comment'
    if (stream.match(/(?:type|color|tags|comment)(?=\s*:)/i)) return 'keyword'
    if (stream.match(/#[0-9a-f]{6}\b/i)) return 'literal'
    if (stream.eat('{') || stream.eat('}')) return 'bracket'
    if (stream.eat('>') || stream.eat('<')) return 'operator'
    if (stream.match(/(?:auto|[01]\.\.[1nm]|[1nm])\s*:\s*(?:auto|[01]\.\.[1nm]|[1nm])$/i)) return 'number'
    if (stream.match(/[\w]+(?:\([^)]*\))?(?:\.\w+)*/)) {
      const w = stream.current()
      if (KEYWORDS.has(w)) return 'keyword'
      if (MODIFIERS.has(w)) return 'typeName'
      return null
    }
    stream.next()
    return null
  },
  blankLine() {},
  copyState: s => ({ ...s }),
  indent: () => null,
  languageData: {},
  tokenTable: {},
})

const DSL_EXTENSIONS = [schemaLang, linter(null)]

function showDiagnostics(view: EditorView, { diagnostics, warnings }: Validation, ignored?: string[]) {
  const total = view.state.doc.lines
  const markers = diagnostics.map((d): Diagnostic => {
    const line = view.state.doc.line(Math.min(Math.max(d.line, 1), total))
    return { from: line.from, to: line.to, severity: 'error', message: d.message }
  })
  for (const warning of warnings) {
    if (ignored?.includes(warning.key)) continue
    const line = view.state.doc.line(warning.line)
    markers.push({ from: line.from, to: line.to, severity: 'warning', message: warning.message })
  }
  view.dispatch(setDiagnostics(view.state, markers))
}

type Positions = Record<string, { x: number; y: number }>
export type DSLDraftStatus = 'idle' | 'checking' | 'invalid'

interface Validation {
  text: string
  diagnostics: DSLDiagnostic[]
  warnings: DSLResult['warnings']
  navigation: DSLResult['navigation']
}

interface Props {
  theme: 'light' | 'dark'
  schema: Schema
  masterPositions: Positions
  deletionVersion: number
  draftRef: MutableRefObject<string | null>
  onNavigate: (target?: DSLTarget) => void
  onSchemaChange: (schema: Schema, masterPositions?: Positions) => void
  onIgnoreChange: (keys: string[]) => void
  onStatusChange: (status: DSLDraftStatus) => void
  width?: number
}

export function SchemaEditor({ theme, schema, masterPositions, deletionVersion, draftRef, onNavigate, onSchemaChange, onIgnoreChange, onStatusChange, width = 380 }: Props) {
  const fontSize = Math.max(11, Math.min(16, Math.round(13 * width / 380)))
  const schemaRef = useRef(schema)
  schemaRef.current = schema
  const masterPositionsRef = useRef(masterPositions)
  masterPositionsRef.current = masterPositions

  const [text, setText] = useState(() => draftRef.current ?? schemaToDSL(schema, masterPositions))
  const textRef = useRef(text)
  const [warningsOpen, setWarningsOpen] = useState(false)
  const [validation, setValidation] = useState<Validation | null>(null)
  const validationRef = useRef<Validation | null>(null)
  const isFocused = useRef(false)
  const containerRef = useRef<HTMLDivElement>(null)
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const editorViewRef = useRef<EditorView | null>(null)

  // One parser result drives the error list, the editor marks and the canvas.
  const validate = useCallback((value: string, applyDraft: boolean) => {
    const result = dslToSchema(value, schemaRef.current)
    // Resolve legacy arrows and changed Auto ends without replacing the
    // whole document, moving the cursor or adding an extra undo step.
    const view = editorViewRef.current
    if (applyDraft && !result.diagnostics.length && result.updatedRelations.size &&
        view?.state.doc.toString() === value) {
      const changes = Array.from(result.updatedRelations, ([number, insert]) => {
        const line = view.state.doc.line(number)
        return { from: line.from + line.text.length - line.text.trimStart().length, to: line.to, insert }
      })
      view.dispatch({ changes, annotations: [ExternalChange.of(true), Transaction.addToHistory.of(false)] })
      value = view.state.doc.toString()
      textRef.current = value
      setText(value)
    }
    const checked = { text: value, navigation: result.navigation, warnings: result.warnings, diagnostics: result.diagnostics }
    validationRef.current = checked
    setValidation(checked)
    if (result.diagnostics.length) {
      // Errors from an existing schema stay visible without preventing repairs
      // in the visual editor. Only an unapplied text draft locks the canvas.
      onStatusChange(draftRef.current === null ? 'idle' : 'invalid')
      return
    }
    draftRef.current = null
    if (applyDraft) onSchemaChange(result.schema, result.masterPositions)
    onStatusChange('idle')
  }, [draftRef, onSchemaChange, onStatusChange])

  const flushDraft = useCallback(() => {
    if (debounceRef.current === null) return false
    clearTimeout(debounceRef.current)
    debounceRef.current = null
    validate(textRef.current, true)
    return true
  }, [validate])

  useEffect(() => {
    return () => {
      flushDraft()
    }
  }, [flushDraft])

  const [searchQuery, setSearchQuery] = useState('')
  const [searchOpen, setSearchOpen] = useState(false)
  const searchRef = useRef<HTMLInputElement>(null)
  const [selectedIdx, setSelectedIdx] = useState(0)
  const [visibleCount, setVisibleCount] = useState(12)

  const syncFromSchema = useCallback(() => {
    if (debounceRef.current !== null) return
    // Keep the exact uncommitted text, including after hiding and reopening DSL.
    const next = draftRef.current ?? schemaToDSL(schemaRef.current, masterPositionsRef.current)
    if (next === validationRef.current?.text && next === textRef.current) return
    textRef.current = next
    setText(next)
    validate(next, false)
  }, [draftRef, validate])

  useEffect(() => {
    if (!isFocused.current) syncFromSchema()
  }, [schema, masterPositions, syncFromSchema])

  // A timer can finish deleting a table while a clean DSL document is focused.
  useEffect(() => {
    if (draftRef.current === null) syncFromSchema()
  }, [deletionVersion, draftRef, syncFromSchema])

  useEffect(() => {
    const view = editorViewRef.current
    if (view && validation?.text === view.state.doc.toString()) {
      showDiagnostics(view, validation, schema.ignoredWarnings)
    }
  }, [validation, schema.ignoredWarnings])

  // The parser indexes lines once per validation. Coalesce keyboard navigation
  // and ignore cursor movements caused by typing or syncing a new document.
  const navigationTimer = useRef<number>()
  const lastTarget = useRef<string>()
  useEffect(() => () => window.clearTimeout(navigationTimer.current), [])

  const navigate = useCallback((line: number, explicit = false) => {
    window.clearTimeout(navigationTimer.current)
    const checked = validationRef.current
    if (!checked || checked.text !== textRef.current) return
    const target = checked.navigation.get(line)
    const key = target && JSON.stringify(target)
    if (!explicit && key === lastTarget.current) return
    navigationTimer.current = window.setTimeout(() => {
      lastTarget.current = key
      onNavigate(target)
    }, explicit ? 0 : 90)
  }, [onNavigate])

  const handleEditorUpdate = useCallback((update: ViewUpdate) => {
    const checked = validationRef.current
    if (!update.docChanged) {
      if (update.selectionSet && update.view.hasFocus && update.state.selection.main.empty) {
        navigate(update.state.doc.lineAt(update.state.selection.main.head).number)
      }
      return
    }
    window.clearTimeout(navigationTimer.current)
    if (checked?.text !== update.state.doc.toString()) return
    // CodeMirror may apply a document update from a prop after the effect above.
    queueMicrotask(() => {
      const view = editorViewRef.current
      if (view === update.view && view.dom.isConnected && view.state.doc === update.state.doc &&
          checked === validationRef.current) {
        showDiagnostics(view, checked, schemaRef.current.ignoredWarnings)
      }
    })
  }, [navigate])

  const diagnostics = validation?.diagnostics ?? []
  const checking = text !== validation?.text

  const warningLines = useMemo(() => warningsOpen ? validation?.text.split('\n') : undefined, [warningsOpen, validation])
  const warnings = checking ? [] : validation?.warnings ?? []
  const ignored = schema.ignoredWarnings ?? []
  const count = warnings.filter(w => !ignored.includes(w.key)).length

  function fixLine(lineNumber: number, replacement: string) {
    const view = editorViewRef.current
    if (!view || view.state.doc.toString() !== validation?.text) return
    const line = view.state.doc.line(lineNumber)
    const from = line.from + line.text.length - line.text.trimStart().length
    view.dispatch({ changes: { from, to: line.to, insert: replacement },
      selection: { anchor: from, head: from + replacement.length }, scrollIntoView: true })
    view.focus()
  }

  const handleChange = useCallback((value: string) => {
    setText(value)
    textRef.current = value
    draftRef.current = value
    onStatusChange('checking')
    if (debounceRef.current) clearTimeout(debounceRef.current)
    debounceRef.current = setTimeout(() => {
      debounceRef.current = null
      validate(value, true)
    }, 400)
  }, [draftRef, onStatusChange, validate])

  const handleBlur = useCallback((e: React.FocusEvent) => {
    if (!containerRef.current?.contains(e.relatedTarget as Node)) {
      isFocused.current = false
      window.clearTimeout(navigationTimer.current)
      lastTarget.current = undefined
      onNavigate()
      if (!flushDraft()) syncFromSchema()
    }
  }, [flushDraft, syncFromSchema, onNavigate])

  // Chrome's page search only sees the mounted CodeMirror viewport.
  useEffect(() => {
    const find = (event: KeyboardEvent) => {
      if (!(event.metaKey || event.ctrlKey) || event.altKey || event.shiftKey ||
          (event.code !== 'KeyF' && event.key.toLowerCase() !== 'f')) return
      if (document.querySelector('dialog[open], [role="dialog"]')) return
      event.preventDefault()
      event.stopPropagation()
      setSearchOpen(true)
      searchRef.current?.focus()
      searchRef.current?.select()
    }
    window.addEventListener('keydown', find, true)
    return () => window.removeEventListener('keydown', find, true)
  }, [])

  const searchResults = useMemo(() => {
    if (!searchOpen) return []
    const query = searchQuery.trim().toLowerCase()
    const headers = []
    const matches = []
    const lines = text.split('\n')
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i]
      const header = /^\s*(Table|Relations|Layout)\b/i.test(line)
      if (!query && !header) continue
      const index = line.toLowerCase().indexOf(query)
      if (index < 0) continue
      const result = { line: i + 1, index, label: line.trim() }
      if (header) headers.push(result)
      else matches.push(result)
    }
    return [...headers, ...matches]
  }, [searchOpen, searchQuery, text])

  const jumpToMatch = (result: typeof searchResults[number]) => {
    const view = editorViewRef.current
    if (!view) return
    const anchor = view.state.doc.line(result.line).from + result.index
    view.dispatch({
      selection: { anchor, head: anchor + searchQuery.trim().length },
      effects: EditorView.scrollIntoView(anchor, { y: 'start', yMargin: 24 }),
    })
    setSearchOpen(false)
    setSearchQuery('')
    view.focus()
    navigate(result.line, true)
  }

  const scrollToError = (lineNumber: number) => {
    const view = editorViewRef.current
    if (!view) return
    const line = view.state.doc.line(Math.min(lineNumber, view.state.doc.lines))
    view.dispatch({
      selection: { anchor: line.from },
      effects: EditorView.scrollIntoView(line.from, { y: 'center' }),
    })
    view.focus()
    navigate(line.number, true)
  }

  const handleSearchKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Escape') {
      e.stopPropagation()
      setSearchOpen(false)
      setSearchQuery('')
      editorViewRef.current?.focus()
    }
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault()
      const next = Math.max(0, Math.min(selectedIdx + (e.key === 'ArrowDown' ? 1 : -1), searchResults.length - 1))
      setSelectedIdx(next)
      setVisibleCount(count => Math.max(count, next + 1))
      requestAnimationFrame(() => containerRef.current?.querySelector('[aria-current="true"]')?.scrollIntoView({ block: 'nearest' }))
    }
    if (e.key === 'Enter' && searchResults[selectedIdx]) {
      e.preventDefault()
      jumpToMatch(searchResults[selectedIdx])
    }
  }

  useEffect(() => { setSelectedIdx(0); setVisibleCount(12) }, [searchQuery])
  useEffect(() => { if (searchOpen) searchRef.current?.focus() }, [searchOpen])

  return (
    <div
      ref={containerRef}
      className={styles.root}
      onFocus={() => { isFocused.current = true }}
      onBlur={handleBlur}
    >
      <div className={styles.header}>
        <span className={styles.headerLabel}>Schema</span>

        <button
          onClick={() => setSearchOpen(o => !o)}
          title="Search DSL (⌘F / Ctrl+F)"
          className={`${styles.searchBtn} ${searchOpen ? styles.searchBtnActive : ''}`}
        >
          <span>⌕</span>
          <span>Find in DSL</span>
        </button>

        <span role="status" className={`${styles.status} ${checking ? '' : diagnostics.length ? styles.statusError : styles.statusOk}`}>
          {checking ? 'Checking…' : diagnostics.length === 0
            ? '✓ valid'
            : `${diagnostics.length} ${diagnostics.length === 1 ? 'error' : 'errors'}`}
        </span>
        {warnings.length > 0 && <button className={styles.warningToggle}
          aria-expanded={warningsOpen} title="Relationship warnings and ignored checks"
          onClick={() => setWarningsOpen(open => !open)}>
          ⚠ {count}{warnings.length > count && <span> · {warnings.length - count} ignored</span>}
        </button>}
      </div>

      {searchOpen && (
        <div className={styles.searchBar}>
          <input
            ref={searchRef}
            value={searchQuery}
            onChange={e => setSearchQuery(e.target.value)}
            onKeyDown={handleSearchKeyDown}
            placeholder="Search tables, relations, layouts…"
            aria-label="Search DSL"
            className={styles.searchInput}
          />

          {searchResults.length > 0 && (
            <div className={styles.dropdown}>
              {searchResults.slice(0, visibleCount).map((result, i) => (
                <button
                  key={result.line}
                  aria-current={i === selectedIdx}
                  onMouseDown={event => event.preventDefault()}
                  onClick={() => jumpToMatch(result)}
                  onMouseEnter={() => setSelectedIdx(i)}
                  className={`${styles.dropdownItem} ${i === selectedIdx ? styles.dropdownItemSelected : ''}`}
                >
                  <span className={styles.dropdownItemTableLabel}>{result.line}</span>
                  {result.label}
                </button>
              ))}
              {searchResults.length > visibleCount && (
                <div className={styles.dropdownFooter}>
                  <button
                    onMouseDown={e => { e.preventDefault(); setVisibleCount(c => c + 5) }}
                    className={styles.showMoreBtn}
                  >
                    Show +5
                  </button>
                  <span className={styles.showMoreLabel}>
                    +{searchResults.length - visibleCount} more...
                  </span>
                </div>
              )}
            </div>
          )}

          {searchQuery && searchResults.length === 0 && (
            <div className={styles.noResults}>No matches</div>
          )}
        </div>
      )}

      {diagnostics.length > 0 && (
        <ul className={styles.diagnostics} aria-label="Schema errors">
          {diagnostics.map((diagnostic, index) => (
            <li key={index}>
              <button
                type="button"
                className={styles.diagnosticButton}
                onClick={() => scrollToError(diagnostic.line)}
              >
                <span className={styles.diagnosticLine}>Line {diagnostic.line}</span>
                <span className={styles.diagnosticMessage}>{diagnostic.message}</span>
              </button>
              {diagnostic.fix && !checking && <button className={styles.fix}
                onClick={() => fixLine(diagnostic.line, diagnostic.fix!)}>
                Fix → {diagnostic.fix}
              </button>}
            </li>
          ))}
        </ul>
      )}

      {warningsOpen && warnings.length > 0 && (
        <ul className={styles.warnings} aria-label="Relationship warnings">
          {warnings.map(w => {
            const muted = ignored.includes(w.key)
            return <li key={w.key} data-muted={muted}>
              <button className={styles.jump} onClick={() => scrollToError(w.line)}>
                <b>{muted ? 'Ignored' : '⚠'} · Line {w.line}</b>
                <code>{warningLines?.[w.line - 1].trim()}</code>
              </button>
              <p>{w.message}</p>
              <div>
                {!muted && w.fix && <button className={styles.fix} onClick={() => fixLine(w.line, w.fix!)}>
                  Fix → {w.fix}
                </button>}
                <button disabled={draftRef.current !== null} onClick={() =>
                  onIgnoreChange(muted ? ignored.filter(key => key !== w.key) : [...ignored, w.key])}>
                  {muted ? 'Restore' : 'Ignore'}
                </button>
              </div>
            </li>
          })}
        </ul>
      )}

      <div className={styles.editorWrap}>
        <CodeMirror
          value={text}
          onChange={handleChange}
          onUpdate={handleEditorUpdate}
          onCreateEditor={view => { editorViewRef.current = view }}
          extensions={DSL_EXTENSIONS}
          theme={theme === 'light' ? 'light' : oneDark}
          style={{ fontSize }}
          basicSetup={{
            lineNumbers: true,
            foldGutter: false,
            bracketMatching: true,
            closeBrackets: false,
            autocompletion: false,
            highlightActiveLine: true,
          }}
        />
      </div>
    </div>
  )
}
