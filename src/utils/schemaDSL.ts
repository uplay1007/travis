import type { Schema, Table, Column, Layout } from '../types/schema'
import { isForeignKeyTarget } from './foreignKeys'
import { TABLE_TYPES } from './tableTypes'

export const IDENT = /^[A-Za-z_][A-Za-z0-9_]*$/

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

export interface DSLDiagnostic { line: number; message: string }
export interface DSLResult {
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
      const parts = [c.name, c.type]
      if (c.primaryKey) parts.push('pk')
      if (c.unique && !c.primaryKey) parts.push('unique')
      if (c.nullable) parts.push('null')
      if (c.comment) parts.push('comment', JSON.stringify(c.comment))
      return '  ' + parts.join(' ')
    })
    const settings = [
      `  type: ${t.type ?? 'none'}`,
      `  color: ${t.color ?? 'auto'}`,
      `  tags: ${JSON.stringify(t.tags ?? [])}`,
    ]
    return [`Table ${t.name} {`, ...settings, ...(cols.length ? ['', ...cols] : []), '}'].join('\n')
  })

  const rels: string[] = []
  for (const t of schema.tables) {
    for (const c of t.columns) {
      if (c.foreignKey) rels.push(`  ${t.name}.${c.name} > ${c.foreignKey.table}.${c.foreignKey.column}`)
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
      .map(([name, p]) => `  ${name} ${Math.round(p.x)} ${Math.round(p.y)}`)
      .join('\n')

  const layoutBlocks = [
    `Layout "${ALL_TABLES_LAYOUT}" {\n${posLines(masterPositions)}\n}`,
    ...(schema.layouts ?? []).map(l => {
      const viewLine = l.viewMode && l.viewMode !== 'full' ? `  view ${l.viewMode}\n` : ''
      const lockedLine = l.locked ? `  locked: true\n` : ''
      return `Layout "${l.name}" {\n${viewLine}${lockedLine}${posLines(l.positions, new Set(l.tables))}\n}`
    }),
  ]

  return [...blocks, `Relations {\n${rels.join('\n')}\n}`, ...layoutBlocks].join('\n\n')
}

// ── DSL text → Schema + diagnostics ────────────────────────────────────────
const REL_RE = /^([A-Za-z_]\w*)\.([A-Za-z_]\w*)\s*>\s*([A-Za-z_]\w*)\.([A-Za-z_]\w*)$/
const TABLE_SETTING_RE = /^(type|color|tags)\s*:\s*(.*)$/i

function applyTableSetting(table: Table, key: string, value: string): string | undefined {
  if (key === 'type') {
    if (value === 'none') {
      delete table.type
      return
    }
    const type = TABLE_TYPES.find(type => type.value === value)
    if (!type) return `Unknown table type "${value}" — expected none or ${TABLE_TYPES.map(type => type.value).join(', ')}`
    table.type = type.value
    return
  }
  if (key === 'color') {
    if (value === 'auto') {
      delete table.color
      return
    }
    // Keep an existing imported color round-trippable. New overrides use the
    // six-digit format required by the canvas when it adds an alpha channel.
    if (value !== table.color && !/^#[0-9a-f]{6}$/i.test(value)) {
      return 'Invalid table color — expected "auto" or a color such as #6366f1'
    }
    table.color = value
    return
  }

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
  // Older drafts can omit table settings. Explicit values override metadata
  // from the pre-edit schema, including the defaults that clear a value.
  const prevMeta = new Map(prevSchema?.tables.map(t => [t.name, t]) ?? [])
  const prevLayouts = new Map(prevSchema?.layouts?.map(l => [l.name, l]) ?? [])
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
  let separatorLines = 0
  let curLayoutLines: { line: number; text: string }[] | null = null

  for (let i = 0; i < lines.length; i++) {
    const lineNo = i + 1
    const line = lines[i].trim()
    if (!line) {
      if (mode === 'table' && tableSettings.size && !curCols?.size) separatorLines++
      continue
    }
    if (line.startsWith('//') || line.startsWith('--')) continue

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
      const tm = /^Table\s+(.+?)\s*\{?\s*$/i.exec(line)
      if (tm) {
        const name = tm[1].trim()
        if (!IDENT.test(name)) diagnostics.push({ line: lineNo, message: `Invalid table name "${name}" — latin letters, digits and _ only` })
        if (byName.has(name)) diagnostics.push({ line: lineNo, message: `Duplicate table "${name}"` })
        const prev = prevMeta.get(name)
        cur = { name, columns: [], tags: prev?.tags ?? [] }
        if (prev?.type) cur.type = prev.type
        if (prev?.color) cur.color = prev.color
        tables.push(cur); byName.set(name, cur)
        curCols = new Set()
        tableSettings.clear()
        separatorLines = 0
        mode = 'table'
        continue
      }
      diagnostics.push({ line: lineNo, message: `Unexpected "${line}" — expected a Table, Relations or Layout block` })
      continue
    }

    if (mode === 'table' && cur && curCols) {
      if (line === '}') { mode = 'none'; cur = null; curCols = null; continue }
      const setting = TABLE_SETTING_RE.exec(line)
      if (setting) {
        const key = setting[1].toLowerCase()
        let value = setting[2]
        if (key === 'tags' && value.startsWith('[')) {
          while (!value.endsWith(']') && /^\s*(?:"|\]|,|$)/.test(lines[i + 1] ?? '}')) {
            value += '\n' + lines[++i].trim()
          }
        }
        const error = curCols.size
          ? 'Put table settings before the columns'
          : tableSettings.has(key)
            ? `Duplicate table setting "${key}"`
            : applyTableSetting(cur, key, value)
        if (error) diagnostics.push({ line: lineNo, message: error })
        tableSettings.add(key)
        separatorLines = 0
        continue
      }
      if (!curCols.size && tableSettings.size && separatorLines !== 1) {
        diagnostics.push({ line: lineNo, message: 'Leave exactly one blank line between table settings and columns' })
      }
      const [, colName, rawDefinition = ''] = /^(\S+)(?:\s+(.+))?$/.exec(line)!
      const suffix = /\s+comment\s+("(?:[^"\\]|\\.)*")$/i.exec(rawDefinition)
      const definition = suffix ? rawDefinition.slice(0, suffix.index) : rawDefinition
      let comment: string | undefined
      if (suffix) {
        try {
          comment = JSON.parse(suffix[1])
        } catch {
          diagnostics.push({ line: lineNo, message: `Invalid quoted comment for column "${colName}"` })
        }
      }
      if (definition.includes('>')) diagnostics.push({ line: lineNo, message: `Put relations in the Relations { } block, not inside a table` })
      const modifiers = /(?:\s+(?:pk|unique|null))+$/.exec(definition)
      const colType = modifiers ? definition.slice(0, modifiers.index) : definition
      if (!IDENT.test(colName)) diagnostics.push({ line: lineNo, message: `Invalid column name "${colName}" — latin letters, digits and _ only` })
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

  // validate relations against the parsed tables
  for (const { line, text: rel } of relLines) {
    const m = REL_RE.exec(rel)
    if (!m) { diagnostics.push({ line, message: `Invalid relation — expected "table.column > table.column"` }); continue }
    const [, sT, sC, tT, tC] = m
    const src = byName.get(sT)
    if (!src) { diagnostics.push({ line, message: `Unknown table "${sT}"` }); continue }
    const srcCol = src.columns.find(c => c.name === sC)
    if (!srcCol) { diagnostics.push({ line, message: `"${sT}" has no column "${sC}"` }); continue }
    const tgt = byName.get(tT)
    if (!tgt) { diagnostics.push({ line, message: `Unknown table "${tT}"` }); continue }
    const tgtCol = tgt.columns.find(c => c.name === tC)
    if (!tgtCol) { diagnostics.push({ line, message: `"${tT}" has no column "${tC}"` }); continue }
    // a source column being a primary key is NOT an error on its own — it's
    // exactly the shape of a composite-PK junction table (product_tags.tag_id
    // is both PK and FK) or a 1:1 extension table (child.id PK referencing
    // parent.id), both legitimate, common patterns.
    if (!isForeignKeyTarget(tgtCol)) { diagnostics.push({ line, message: `"${tT}.${tC}" must be a primary key or unique to be referenced` }); continue }
    const existing = srcCol.foreignKey
    if (existing) {
      const source = `${sT}.${sC}`
      const target = `${tT}.${tC}`
      const previousTarget = `${existing.table}.${existing.column}`
      const message = target === previousTarget
        ? `Duplicate relation "${source} > ${target}"`
        : `"${source}" already references "${previousTarget}"`
      diagnostics.push({ line, message })
      continue
    }
    srcCol.foreignKey = { table: tT, column: tC }
  }

  // validate layout position lines against the parsed tables
  for (const block of layoutBlocks) {
    const positions: Record<string, { x: number; y: number }> = {}
    let view: Layout['viewMode'] | undefined
    let locked = false
    for (const { line, text: raw } of block.lines) {
      const vm = /^view\s+(full|compact|collapsed|extended)\s*$/i.exec(raw)
      if (vm) { view = vm[1].toLowerCase() as Layout['viewMode']; continue }
      // `locked: true` rather than a bare `locked` keyword — a bare reserved
      // word would share the line-namespace with the "<table> x y" position
      // lines, so a table actually named `locked` could be read as the flag.
      const lm = /^locked\s*:\s*(true|false)\s*$/i.exec(raw)
      if (lm) { locked = lm[1].toLowerCase() === 'true'; continue }
      const pm = /^([A-Za-z_]\w*)\s+(-?\d+(?:\.\d+)?)\s+(-?\d+(?:\.\d+)?)\s*$/.exec(raw)
      if (pm) {
        const [, tblName, xs, ys] = pm
        if (!byName.has(tblName)) diagnostics.push({ line, message: `Unknown table "${tblName}" in layout "${block.name}"` })
        else positions[tblName] = { x: parseFloat(xs), y: parseFloat(ys) }
        continue
      }
      diagnostics.push({ line, message: `Invalid line in layout block — expected "table x y", "view <full|compact|collapsed|extended>" or "locked: true"` })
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
        ...(view ? { viewMode: view } : {}),
        ...(locked ? { locked: true } : {}),
      })
    }
  }

  const schema: Schema = { tables }
  if (layouts.length) schema.layouts = layouts
  return { schema, diagnostics, masterPositions }
}
