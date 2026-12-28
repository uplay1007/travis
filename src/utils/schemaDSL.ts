import { validateSchema, checkPositions } from './schemaValidation'
import { checkRelation, formatRelation, parseRelation, type RelationWarning } from './relationChecks'
import { inferEnds } from './cardinality'
import type { Schema, Table, Column, Layout } from '../types/schema'
import { dslName, identifierToken, readIdentifier } from './identifiers'
import { TABLE_TYPES } from './tableTypes'

const tableLine = new RegExp('^Table\\s+(' + identifierToken + ')\\s*(?:\\{\\s*(\\})?)?$','i')
const columnLine = new RegExp('^(' + identifierToken + ')(?:\\s+(.+))?$')
const positionLine = new RegExp('^(' + identifierToken + ')\\s+(-?\\d+(?:\\.\\d+)?)\\s+(-?\\d+(?:\\.\\d+)?)$')

// recognised column types (base name, before any length like varchar(255))
const KNOWN_TYPES = new Set([
  // integers
  'int', 'integer', 'int2', 'int4', 'int8', 'smallint', 'bigint', 'tinyint', 'mediumint',
  'serial', 'bigserial', 'smallserial', 'serial2', 'serial4', 'serial8',
  // numeric
  'decimal', 'numeric', 'real', 'double', 'float', 'float4', 'float8', 'money', 'number',
  // string
  'varchar', 'char', 'character', 'varying', 'text', 'tinytext', 'mediumtext', 'longtext',
  'string', 'nvarchar', 'nchar', 'citext',
  'character varying', 'char varying', 'national character', 'national character varying',
  // boolean
  'boolean', 'bool', 'bit',
  // date / time
  'date', 'datetime', 'timestamp', 'timestamptz', 'time', 'timetz', 'year', 'interval',
  'timestamp with time zone', 'timestamp without time zone',
  'time with time zone', 'time without time zone', 'double precision', 'bit varying',
  // uuid / json / xml
  'uuid', 'json', 'jsonb', 'xml',
  // binary
  'binary', 'varbinary', 'blob', 'tinyblob', 'mediumblob', 'longblob', 'bytea', 'clob',
  // misc
  'enum', 'set', 'array', 'inet', 'cidr', 'macaddr', 'point', 'geometry', 'geography', 'hstore',
])

const CHARACTER_LENGTH_TYPES = new Set([
  'varchar', 'char', 'character', 'nvarchar', 'nchar',
  'character varying', 'char varying', 'national character', 'national character varying',
])
const NUMERIC_PRECISION_TYPES = new Set(['numeric', 'decimal', 'number'])
const MAX_CHARACTER_LENGTH = 10 * 1024 * 1024
const MAX_NUMERIC_PRECISION = 1000
const MAX_NUMERIC_SCALE = 1000

function columnTypeError(type: string): string | undefined {
  const baseType = type.replace(/\([^)]*\)|\[\s*\d*\s*\]/g, '').trim().replace(/\s+/g, ' ').toLowerCase()
  if (!KNOWN_TYPES.has(baseType)) return `Unknown type "${type}"`

  const hasCharacterLength = CHARACTER_LENGTH_TYPES.has(baseType)
  if (!hasCharacterLength && !NUMERIC_PRECISION_TYPES.has(baseType)) return

  const scalarType = type.replace(/(?:\s*\[\s*\d*\s*\])+$/, '')
  const declaration = /^[a-z]+(?:\s+[a-z]+)*\s*(?:\(([^()]*)\))?$/i.exec(scalarType)
  if (!declaration) return `Invalid type declaration "${type}"`

  const parameters = declaration[1]?.trim()
  if (parameters === undefined) return

  if (hasCharacterLength) {
    const length = Number(parameters)
    if (!/^\d+$/.test(parameters) || length < 1 || length > MAX_CHARACTER_LENGTH) {
      return `Invalid length in "${type}" (expected an integer from 1 to ${MAX_CHARACTER_LENGTH})`
    }
    return
  }

  const numeric = /^(\d+)\s*(?:,\s*(-?\d+))?$/.exec(parameters)
  if (!numeric) return `Invalid parameters in "${type}" (expected a precision and an optional scale)`
  const precision = Number(numeric[1])
  const scale = Number(numeric[2] ?? 0)
  if (precision < 1 || precision > MAX_NUMERIC_PRECISION) {
    return `Invalid precision in "${type}" (expected an integer from 1 to ${MAX_NUMERIC_PRECISION})`
  }
  if (Math.abs(scale) > MAX_NUMERIC_SCALE) {
    return `Invalid scale in "${type}" (expected an integer from -${MAX_NUMERIC_SCALE} to ${MAX_NUMERIC_SCALE})`
  }
}

export interface DSLDiagnostic { line: number; message: string; fix?: string }
export interface DSLTarget {
  table: string
  relation?: { column: string; target: string }
}

export interface DSLResult {
  navigation: Map<number, DSLTarget>
  warnings: (RelationWarning & { line: number })[]
  updatedRelations: Map<number, string>
  schema: Schema
  diagnostics: DSLDiagnostic[]
  // present only when a Layout "All tables" block was found in the text —
  // its positions live outside schema.layouts (that's the "All tables" view's
  // own master position set, not a named layout)
  masterPositions?: Record<string, { x: number; y: number }>
}

const ALL_TABLES_LAYOUT = 'All tables'

// ── Schema → DSL text ──────────────────────────────────────────────────────
// Table settings and columns share a block. Foreign keys live in Relations.
// Layout blocks hold per-table pixel positions — one implicit "All tables"
// block for the master view, then one per named layout.
export function schemaToDSL(schema: Schema, masterPositions: Record<string, { x: number; y: number }> = {}): string {
  const blocks = schema.tables.map(t => {
    const cols = t.columns.map(c => {
      const parts = [dslName(c.name), c.type]
      if (c.primaryKey) parts.push('pk')
      if (c.unique && (!c.primaryKey || t.columns.some(other => other !== c && other.primaryKey))) parts.push('unique')
      if (c.nullable) parts.push('null')
      if (c.comment) parts.push('comment', JSON.stringify(c.comment))
      return '  ' + parts.join(' ')
    })
    const lines = [`Table ${dslName(t.name)} {`]
    if (t.comment) lines.push(`  comment: ${JSON.stringify(t.comment)}`)
    if (t.type) lines.push(`  type: ${t.type}`)
    if (t.color) lines.push(`  color: ${t.color}`)
    if (t.tags?.length) lines.push(`  tags: ${JSON.stringify(t.tags)}`)
    if (lines.length > 1 && cols.length) lines.push('')
    return [...lines, ...cols, '}'].join('\n')
  })

  const rels: string[] = []
  for (const t of schema.tables) {
    for (const c of t.columns) {
      if (c.foreignKey) rels.push(`  ${formatRelation(t, c, c.foreignKey)}`)
    }
  }

  // Only show positions for tables that actually exist / actually belong to
  // the layout — a layout's .positions can carry stale leftovers (e.g. from a
  // table that was later removed from the layout, or deleted outright) that
  // predate this editor and were never visible anywhere before. Surfacing
  // them here would make the layout look like it has tables it doesn't.
  const tableNames = new Set(schema.tables.map(t => t.name))
  const posLines = (positions: Record<string, { x: number; y: number }>, allowed?: Set<string>) =>
    Object.entries(positions)
      .filter(([name]) => tableNames.has(name) && (!allowed || allowed.has(name)))
      .map(([name, p]) => `  ${dslName(name)} ${Math.round(p.x)} ${Math.round(p.y)}`)
      .join('\n')

  const layoutBlocks = [
    `Layout "${ALL_TABLES_LAYOUT}" {\n${posLines(masterPositions)}\n}`,
    ...(schema.layouts ?? []).map(l => {
      const commentLine = l.comment ? `  comment: ${JSON.stringify(l.comment)}\n` : ''
      const viewLine = l.viewMode && l.viewMode !== 'full' ? `  view ${l.viewMode}\n` : ''
      const lockedLine = l.locked ? `  locked: true\n` : ''
      return `Layout "${l.name}" {\n${commentLine}${viewLine}${lockedLine}${posLines(l.positions, new Set(l.tables))}\n}`
    }),
  ]

  return [...blocks, `Relations {\n${rels.join('\n')}\n}`, ...layoutBlocks].join('\n\n')
}

// ── DSL text → Schema + diagnostics ────────────────────────────────────────
const SETTING_RE = /^([A-Za-z_]\w*)\s*:\s*([\s\S]*)$/

function parseQuotedComment(value: string): string | undefined {
  try {
    const parsed: unknown = JSON.parse(value)
    return typeof parsed === 'string' ? parsed : undefined
  } catch {
    return undefined
  }
}

function applyTableSetting(table: Table, key: string, value: string, previousColor?: string): string | undefined {
  if (key === 'comment') {
    const comment = parseQuotedComment(value)
    if (comment === undefined) return 'Invalid table comment — expected a quoted string'
    if (comment.trim()) table.comment = comment
    return
  }
  if (key === 'type') {
    if (value === 'none') return
    const type = TABLE_TYPES.find(type => type.value === value)
    if (!type) return `Unknown table type "${value}" — expected none or ${TABLE_TYPES.map(type => type.value).join(', ')}`
    table.type = type.value
    return
  }
  if (key === 'color') {
    if (value === 'auto') return
    // Keep an existing imported color round-trippable. New overrides use the
    // six-digit format required by the canvas when it adds an alpha channel.
    if (value !== previousColor && !/^#[0-9a-f]{6}$/i.test(value)) {
      return 'Invalid table color — expected "auto" or a color such as #6366f1'
    }
    table.color = value
    return
  }

  if (key !== 'tags') return `Unknown table setting "${key}" — expected comment, type, color or tags`

  let tags: unknown
  try {
    tags = JSON.parse(value)
  } catch {
    return 'Invalid tags — expected a list of quoted tags such as ["inventory", "purchases"]'
  }
  if (!Array.isArray(tags) || !tags.every(tag => typeof tag === 'string' && tag.trim())) {
    return 'Tags must be a list of non-empty strings'
  }
  if (new Set(tags).size !== tags.length) return 'Duplicate tag in table settings'
  table.tags = tags
}

export function dslToSchema(text: string, prevSchema?: Schema): DSLResult {
  // Previous colors only validate explicitly written legacy overrides.
  // Each table starts with default settings, so omitted properties reset.
  const previous = new Map(prevSchema?.tables.map(t => [t.name, t]))
  const prevLayouts = new Map(prevSchema?.layouts?.map(l => [l.name, l]) ?? [])
  const navigation = new Map<number, DSLTarget>()
  const diagnostics: DSLDiagnostic[] = []
  const tables: Table[] = []
  const byName = new Map<string, Table>()
  const relLines: { line: number; text: string }[] = []
  const layouts: Layout[] = []
  let masterPositions: Record<string, { x: number; y: number }> | undefined
  // deferred like relLines — a layout's position lines reference table names
  // that may be declared later in the text, so they're validated in a second
  // pass once every Table block has been parsed
  const layoutBlocks: { name: string; lines: { line: number; text: string }[] }[] = []

  const lines = text.split('\n')
  let mode: 'none' | 'table' | 'relations' | 'layout' = 'none'
  let blockStart = 0
  let cur: Table | null = null
  let curCols: Set<string> | null = null
  const tableSettings = new Set<string>()
  let curLayoutLines: { line: number; text: string }[] | null = null

  for (let i = 0; i < lines.length; i++) {
    const lineNo = i + 1
    if (cur) navigation.set(lineNo, { table: cur.name })
    const line = lines[i].trim()
    if (!line || line.startsWith('//') || line.startsWith('--')) continue

    if (mode === 'none') {
      blockStart = lineNo
      if (/^Relations\b/i.test(line)) { mode = 'relations'; continue }
      const lm = /^Layout\s+"([^"]*)"\s*\{?\s*$/i.exec(line)
      if (lm) {
        const name = lm[1].trim()
        if (!name) diagnostics.push({ line: lineNo, message: `Layout name cannot be empty` })
        const blockLines: { line: number; text: string }[] = []
        layoutBlocks.push({ name, lines: blockLines })
        curLayoutLines = blockLines
        mode = 'layout'
        continue
      }
      const tm = tableLine.exec(line)
      if (tm) {
        const name = readIdentifier(tm[1])
        navigation.set(lineNo, { table: name })
        if (!name.trim()) diagnostics.push({ line: lineNo, message: "Table name cannot be empty" })
        if (byName.has(name)) diagnostics.push({ line: lineNo, message: `Duplicate table "${name}"` })
        const table: Table = { name, columns: [], tags: [] }
        tables.push(table)
        byName.set(name, table)
        if (tm[2]) continue // An inline empty block is already closed.
        cur = table
        curCols = new Set()
        tableSettings.clear()
        mode = 'table'
        continue
      }
      diagnostics.push({ line: lineNo, message: `Unexpected "${line}" — expected a Table, Relations or Layout block` })
      continue
    }

    if (mode === 'table' && cur && curCols) {
      if (line === '}') { mode = 'none'; cur = null; curCols = null; continue }
      const setting = SETTING_RE.exec(line)
      if (setting) {
        const key = setting[1].toLowerCase()
        let value = setting[2]
        if (key === 'tags' && value.startsWith('[')) {
          while (!value.endsWith(']') && /^\s*(?:"|\]|,|$)/.test(lines[i + 1] ?? '}')) {
            value += '\n' + lines[++i].trim()
            navigation.set(i + 1, { table: cur.name })
          }
        }
        const error = tableSettings.has(key)
          ? `Duplicate table setting "${key}"`
          : applyTableSetting(cur, key, value, previous.get(cur.name)?.color)
        if (error) diagnostics.push({ line: lineNo, message: error })
        tableSettings.add(key)
        continue
      }
      const match = columnLine.exec(line)
      if (!match) {
        diagnostics.push({ line: lineNo, message: 'Expected a column name and type. Put names with spaces in double quotes.' })
        continue
      }
      const colName = readIdentifier(match[1])
      const rawDefinition = match[2] ?? ''
      const suffix = /\s+comment\s+("(?:[^"\\]|\\.)*")$/i.exec(rawDefinition)
      const definition = suffix ? rawDefinition.slice(0, suffix.index) : rawDefinition
      const comment = suffix ? parseQuotedComment(suffix[1]) : undefined
      if (suffix && comment === undefined) {
        diagnostics.push({ line: lineNo, message: `Invalid quoted comment for column "${colName}"` })
      }
      if (definition.includes('>')) diagnostics.push({ line: lineNo, message: `Put relations in the Relations { } block, not inside a table` })
      const modifiers = /(?:\s+(?:pk|unique|null))+$/.exec(definition)
      const colType = modifiers ? definition.slice(0, modifiers.index) : definition
      if (!colName.trim()) diagnostics.push({ line: lineNo, message: "Column name cannot be empty" })
      else if (!colType) diagnostics.push({ line: lineNo, message: `Column "${colName}" is missing a type` })
      else {
        const typeError = columnTypeError(colType)
        if (typeError) diagnostics.push({ line: lineNo, message: `${typeError} for column "${colName}"` })
      }
      if (curCols.has(colName)) diagnostics.push({ line: lineNo, message: `Duplicate column "${colName}" in "${cur.name}"` })
      curCols.add(colName)
      const col: Column = { name: colName, type: colType ?? 'varchar' }
      if (comment) col.comment = comment
      for (const f of modifiers?.[0].trim().split(/\s+/) ?? []) {
        if (f === 'pk') col.primaryKey = true
        else if (f === 'unique') col.unique = true
        else if (f === 'null') col.nullable = true
      }
      cur.columns.push(col)
      continue
    }

    if (mode === 'layout') {
      if (line === '}') { mode = 'none'; curLayoutLines = null; continue }
      curLayoutLines!.push({ line: lineNo, text: line })
      continue
    }

    // mode === 'relations'
    if (line === '}') { mode = 'none'; continue }
    relLines.push({ line: lineNo, text: line })
  }

  if (mode !== 'none') {
    diagnostics.push({ line: blockStart, message: `Unclosed ${mode} block — expected "}"` })
  }

  const warnings: DSLResult['warnings'] = []
  const updatedRelations = new Map<number, string>()
  // validate relations against the parsed tables
  for (const { line, text: rel } of relLines) {
    const parsed = parseRelation(rel)
    if (!parsed) { diagnostics.push({ line, message: 'Expected table.column *--1 table.column. Use 0, 1, * or + on each side of --.' }); continue }
    const { sT, sC, tT, tC, compact, reversed } = parsed
    let { ends } = parsed
    navigation.set(line, { table: sT, relation: { column: sC, target: tT } })
    if (ends === null) {
      diagnostics.push({ line, message: 'Invalid cardinality. Use one operator such as *--1 between the columns.' })
      continue
    }
    const src = byName.get(sT)
    if (!src) { diagnostics.push({ line, message: `Unknown table "${sT}"` }); continue }
    const srcCol = src.columns.find(c => c.name === sC)
    if (!srcCol) { diagnostics.push({ line, message: `"${sT}" has no column "${sC}"` }); continue }
    const tgt = byName.get(tT)
    if (!tgt) { diagnostics.push({ line, message: `Unknown table "${tT}"` }); continue }
    const tgtCol = tgt.columns.find(c => c.name === tC)
    if (!tgtCol) { diagnostics.push({ line, message: `"${tT}" has no column "${tC}"` }); continue }
    const existing = srcCol.foreignKey
    if (existing) {
      const source = `${sT}.${sC}`
      const target = `${tT}.${tC}`
      const previousTarget = `${existing.table}.${existing.column}`
      const message = target === previousTarget
        ? `Duplicate relation from ${source} to ${target}`
        : `"${source}" already references "${previousTarget}"`
      diagnostics.push({ line, message })
      continue
    }
    // The text displays resolved cardinalities. Preserve Auto on unchanged
    // ends when applying an unrelated edit, even if the FK constraints changed.
    const oldTable = previous.get(sT)
    const oldColumn = oldTable?.columns.find(c => c.name === sC)
    const oldKey = oldColumn?.foreignKey
    if (compact && ends && oldTable && oldColumn && oldKey?.table === tT && oldKey.column === tC) {
      const inferred = inferEnds(oldTable, oldColumn)
      for (const side of ['source', 'target'] as const) {
        if (!oldKey.ends?.[side] && ends[side] === inferred[side]) delete ends[side]
      }
      if (!ends.source && !ends.target) ends = undefined
    }
    srcCol.foreignKey = { table: tT, column: tC, ...(ends && { ends }), ...(reversed && { reversed }) }
    const canonical = formatRelation(src, srcCol, srcCol.foreignKey)
    if (canonical !== rel) updatedRelations.set(line, canonical)
    for (const w of checkRelation(src, srcCol, tgt, tgtCol)) warnings.push({ ...w, line })
  }

  // validate layout position lines against the parsed tables
  for (const block of layoutBlocks) {
    const positions: Record<string, { x: number; y: number }> = Object.create(null)
    let view: Layout['viewMode'] | undefined
    let locked = false
    let comment: string | undefined
    let hasComment = false
    for (const { line, text: raw } of block.lines) {
      const setting = SETTING_RE.exec(raw)
      if (setting?.[1].toLowerCase() === 'comment') {
        if (block.name === ALL_TABLES_LAYOUT) {
          diagnostics.push({ line, message: 'Comments are only available on named layouts' })
        } else if (hasComment) {
          diagnostics.push({ line, message: 'Duplicate layout setting "comment"' })
        } else {
          comment = parseQuotedComment(setting[2])
          if (comment === undefined) diagnostics.push({ line, message: 'Invalid layout comment — expected a quoted string' })
        }
        hasComment = true
        continue
      }
      const vm = /^view\s+(full|compact|collapsed|extended)\s*$/i.exec(raw)
      if (vm) { view = vm[1].toLowerCase() as Layout['viewMode']; continue }
      // `locked: true` rather than a bare `locked` keyword — a bare reserved
      // word would share the line-namespace with the "<table> x y" position
      // lines, so a table actually named `locked` could be read as the flag.
      const lm = /^locked\s*:\s*(true|false)\s*$/i.exec(raw)
      if (lm) { locked = lm[1].toLowerCase() === 'true'; continue }
      const pm = positionLine.exec(raw)
      if (pm) {
        const [, token, xs, ys] = pm
        const tblName = readIdentifier(token)
        navigation.set(line, { table: tblName })
        if (!byName.has(tblName)) diagnostics.push({ line, message: `Unknown table "${tblName}" in layout "${block.name}"` })
        else positions[tblName] = { x: parseFloat(xs), y: parseFloat(ys) }
        continue
      }
      diagnostics.push({ line, message: 'Invalid line in layout block — expected "table x y", "view <full|compact|collapsed|extended>", "locked: true" or a quoted comment setting' })
    }
    if (!block.name) continue
    if (block.name === ALL_TABLES_LAYOUT) {
      masterPositions = positions
    } else {
      const prev = prevLayouts.get(block.name)
      layouts.push({
        id: prev?.id ?? crypto.randomUUID(),
        name: block.name,
        tables: Object.keys(positions),
        positions,
        ...(comment?.trim() ? { comment } : {}),
        ...(view ? { viewMode: view } : {}),
        ...(locked ? { locked: true } : {}),
      })
    }
  }

  const schema: Schema = { tables }
  if (layouts.length) schema.layouts = layouts
  const ignored = prevSchema?.ignoredWarnings?.filter(key => warnings.some(w => w.key === key))
  if (ignored?.length) schema.ignoredWarnings = ignored
  if (!diagnostics.length) {
    try {
      validateSchema(schema)
      if (masterPositions) checkPositions(masterPositions, new Set(byName.keys()))
    } catch (error) {
      diagnostics.push({ line: 1, message: error instanceof Error ? error.message : 'Invalid schema' })
    }
  }
  return { schema, diagnostics, masterPositions, updatedRelations, warnings, navigation }
}
