import { check, checkColor, checkComment, checkCount, checkFlags, isName, isRecord, validateSchema } from './schemaValidation'
import { storedRelation, parseRelation, currentIgnores } from './relationChecks'
import type { Schema, Table, Column, Layout, TableType, ViewMode } from '../types/schema'
import { tagColor } from './colors'

// ── Public JSON format ─────────────────────────────────────────────────────
// A human-readable structure with four sections and optional IgnoredWarnings. Foreign keys live only
// in Relations (not duplicated on columns); groups are derived from tags.

export interface StructuredColumn {
  name: string
  type: string
  pk?: boolean
  unique?: boolean
  nullable?: boolean
  comment?: string
}
export interface StructuredTable {
  name: string
  comment?: string
  type?: TableType
  color?: string
  columns: StructuredColumn[]
}
export interface StructuredLayout {
  name: string
  comment?: string
  parameters: { view: ViewMode; locked?: boolean }
  positions: Record<string, { x: number; y: number }>
}
export interface StructuredGroup {
  tag: string
  color: string
  tables: string[]
}
export interface StructuredSchema {
  Tables: StructuredTable[]
  Relations: string[]
  IgnoredWarnings?: string[]
  Layouts: StructuredLayout[]
  Groups: StructuredGroup[]
}

// distinguishes the public format ("Tables") from the legacy internal one ("tables")
export function isStructuredSchema(raw: unknown): raw is StructuredSchema {
  const o = raw as Record<string, unknown>
  return !!o && (Array.isArray(o.Tables) || Array.isArray(o.Relations))
}

export function schemaToStructured(schema: Schema, masterPositions: Record<string, { x: number; y: number }> = {}): StructuredSchema {
  const Tables: StructuredTable[] = schema.tables.map(t => ({
    name: t.name,
    ...(t.comment ? { comment: t.comment } : {}),
    ...(t.type ? { type: t.type } : {}),
    ...(t.color ? { color: t.color } : {}),
    columns: t.columns.map(c => {
      const col: StructuredColumn = { name: c.name, type: c.type }
      if (c.primaryKey) col.pk = true
      if (c.unique) col.unique = true
      if (c.nullable) col.nullable = true
      if (c.comment) col.comment = c.comment
      return col
    }),
  }))

  const Relations: string[] = []
  for (const t of schema.tables) {
    for (const c of t.columns) {
      if (c.foreignKey) Relations.push(storedRelation(t.name, c.name, c.foreignKey))
    }
  }

  // Only export positions for tables that actually exist / actually belong to
  // the layout — a layout's positions can carry stale leftovers (e.g. a table
  // later removed from the layout, or deleted outright) that were never
  // visible anywhere before; exporting them would make the layout look like
  // it has tables it doesn't (and re-importing derives membership from
  // position keys, so they'd wrongly become real members again).
  const tableNames = new Set(schema.tables.map(t => t.name))
  const filterPositions = (positions: Record<string, { x: number; y: number }>, allowed?: Set<string>) =>
    Object.fromEntries(
      Object.entries(positions).filter(([name]) => tableNames.has(name) && (!allowed || allowed.has(name)))
    )

  // "All tables" always comes first — it's the base view's own positions,
  // kept alongside (not merged into) any named layouts below it.
  const Layouts: StructuredLayout[] = [
    { name: 'All tables', parameters: { view: 'full' }, positions: filterPositions(masterPositions) },
    ...(schema.layouts ?? []).map(l => ({
      name: l.name,
      ...(l.comment ? { comment: l.comment } : {}),
      parameters: { view: l.viewMode ?? 'full', ...(l.locked ? { locked: true } : {}) },
      positions: filterPositions(l.positions, new Set(l.tables)),
    })),
  ]

  const tagTables = new Map<string, string[]>()
  for (const t of schema.tables) {
    for (const tag of (t.tags ?? [])) {
      if (!tagTables.has(tag)) tagTables.set(tag, [])
      tagTables.get(tag)!.push(t.name)
    }
  }
  const Groups: StructuredGroup[] = [...tagTables.entries()].map(([tag, tables]) => ({
    tag,
    color: tagColor([tag]),
    tables,
  }))

  const ignored = currentIgnores(schema)
  return { Tables, Relations, Layouts, Groups, ...(ignored.length && { IgnoredWarnings: ignored }) }
}


export function structuredToSchema(raw: StructuredSchema): Schema {
  if (!Array.isArray(raw.Tables)) throw new Error('Expected a "Tables" array')

  checkCount('tables', raw.Tables.length)
  for (const list of [raw.Relations, raw.Groups, raw.Layouts, raw.IgnoredWarnings]) {
    check(list === undefined || Array.isArray(list), 'Expected JSON lists for relations, groups, layouts and warnings')
  }
  checkCount('relations', raw.Relations?.length ?? 0)
  let columnCount = 0
  const tables: Table[] = raw.Tables.map(t => {
    check(t && typeof t === 'object', 'Invalid table')
    checkComment(t.comment)
    checkColor(t.color)
    if (typeof t.name !== 'string' || !t.name) throw new Error('Table missing name')
    if (!Array.isArray(t.columns)) throw new Error(`Table "${t.name}" missing columns array`)
    columnCount += t.columns.length
    checkCount('columns', columnCount)
    const columns: Column[] = t.columns.map(c => {
      check(c && typeof c === 'object', 'Invalid column')
      checkFlags(c.pk, c.unique, c.nullable)
      checkComment(c.comment)
      check(c.type === undefined || isName(c.type), 'Invalid column type')
      if (typeof c.name !== 'string' || !c.name) throw new Error(`Column in "${t.name}" missing name`)
      const col: Column = { name: c.name, type: c.type || 'varchar', nullable: c.nullable ?? false }
      if (c.pk) col.primaryKey = true
      if (c.unique) col.unique = true
      if (typeof c.comment === 'string' && c.comment) col.comment = c.comment
      return col
    })
    const table: Table = { name: t.name, columns, tags: [] }
    if (typeof t.comment === 'string' && t.comment.trim()) table.comment = t.comment
    if (t.type !== undefined) table.type = t.type
    if (t.color) table.color = t.color
    return table
  })

  const byName = new Map(tables.map(t => [t.name, t]))

  const lookup = new Map(tables.map(t => [t.name, new Map(t.columns.map(c => [c.name, c]))]))
  for (const rel of (raw.Relations ?? [])) {
    check(typeof rel === 'string', 'Expected a relationship string')
    const parsed = parseRelation(rel)
    if (!parsed || parsed.ends === null) throw new Error('Invalid relation: ' + rel)
    const { sT, sC, tT, tC, ends, reversed } = parsed
    const col = lookup.get(sT)?.get(sC)
    check(col, `Unknown source: ${sT}.${sC}`)
    check(!col.foreignKey, `Duplicate relationship: ${sT}.${sC}`)
    col.foreignKey = { table: tT, column: tC, ...(ends && { ends }), ...(reversed && { reversed }) }
  }

  for (const g of (raw.Groups ?? [])) {
    check(g && isName(g.tag) && Array.isArray(g.tables), 'Invalid group')
    checkColor(g.color)
    for (const tblName of (g.tables ?? [])) {
      const t = byName.get(tblName)
      check(t, 'Unknown table in group')
      if (!t.tags!.includes(g.tag)) t.tags!.push(g.tag)
    }
  }

  for (const l of raw.Layouts ?? []) {
    check(l && isName(l.name) && isRecord(l.positions), 'Invalid layout')
    check(l.parameters === undefined || isRecord(l.parameters), 'Invalid layout parameters')
    checkFlags(l.parameters?.locked)
    checkComment(l.comment)
  }
  const layouts: Layout[] = (raw.Layouts ?? []).map(l => ({
    id: crypto.randomUUID(),
    name: l.name,
    tables: Object.keys(l.positions),
    positions: l.positions,
    viewMode: l.parameters?.view,
    ...(typeof l.comment === 'string' && l.comment.trim() ? { comment: l.comment } : {}),
    ...(l.parameters?.locked ? { locked: true } : {}),
  }))

  const schema: Schema = { tables }
  if (layouts.length) schema.layouts = layouts
  if (raw.IgnoredWarnings) schema.ignoredWarnings = raw.IgnoredWarnings
  validateSchema(schema)
  if (schema.ignoredWarnings) schema.ignoredWarnings = currentIgnores(schema)
  return schema
}
