import type { Schema } from '../types/schema'
import { TABLE_TYPES } from './tableTypes'

// Performance guidance only. Schema validity does not depend on these counts.
export const WARNING_THRESHOLDS = { tables: 1000, columns: 30000, relations: 10000 }

export function largeSchemaStats(tables: Schema['tables']) {
  let columns = 0
  let relations = 0
  for (const table of tables) {
    columns += table.columns.length
    for (const col of table.columns) if (col.foreignKey) relations++
  }
  if (tables.length > WARNING_THRESHOLDS.tables || columns > WARNING_THRESHOLDS.columns ||
      relations > WARNING_THRESHOLDS.relations) {
    return { tables: tables.length, columns, relations }
  }
}

export function check(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message)
}

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

export function isName(value: unknown): value is string {
  return typeof value === 'string' && !!value.trim() && !/[\x00-\x1f\x7f]/.test(value)
}

export function checkColor(value: unknown) {
  check(value === undefined || (typeof value === 'string' && /^#[\da-f]{6}$/i.test(value)), 'Expected a #RRGGBB colour')
}

export function checkFlags(...values: unknown[]) {
  check(values.every(v => v === undefined || typeof v === 'boolean'), 'Expected a boolean flag')
}

export function checkComment(value: unknown) {
  check(value === undefined || (typeof value === 'string' && !value.includes('\0')), 'Invalid comment')
}

export function checkPositions(positions: unknown, names: Set<string>) {
  check(isRecord(positions), 'Invalid layout positions')
  for (const [table, p] of Object.entries(positions)) {
    check(names.has(table), `Unknown table in layout: ${table}`)
    check(isRecord(p) && Number.isFinite(p.x) && Number.isFinite(p.y), `Invalid position for ${table}`)
  }
}

// Shared by file parsers and the text editor. Check shape before resolving
// references so forward references and cycles work regardless of table order.
export function validateSchema(schema: Schema) {
  check(isRecord(schema) && Array.isArray(schema.tables), 'Expected a list of tables')
  const columns = new Map<string, Set<string>>()
  for (const table of schema.tables) {
    check(table && isName(table.name) && Array.isArray(table.columns), 'Invalid table or missing columns')
    check(!columns.has(table.name), `Duplicate table: ${table.name}`)
    const names = new Set<string>()
    columns.set(table.name, names)
    checkColor(table.color)
    checkComment(table.comment)
    check(table.type === undefined || TABLE_TYPES.some(t => t.value === table.type), 'Invalid table role')
    check(table.tags === undefined || (Array.isArray(table.tags) && table.tags.every(isName)), 'Invalid table tags')
    for (const col of table.columns) {
      check(col && isName(col.name) && isName(col.type), `Invalid column in ${table.name}`)
      check(!names.has(col.name), `Duplicate column: ${table.name}.${col.name}`)
      names.add(col.name)
      checkFlags(col.primaryKey, col.unique, col.nullable)
      checkComment(col.comment)
      if (col.foreignKey !== undefined) {
        const fk = col.foreignKey
        check(fk && isName(fk.table) && isName(fk.column), 'Invalid foreign key')
        checkFlags(fk.reversed)
        if (fk.ends !== undefined) {
          check(isRecord(fk.ends) && Object.entries(fk.ends).every(([end, value]) =>
            (end === 'source' || end === 'target') && ['0..1', '1..1', '0..N', '1..N'].includes(value)), 'Invalid cardinality')
        }
      }
    }
  }
  for (const table of schema.tables) {
    for (const col of table.columns) {
      const fk = col.foreignKey
      if (fk) check(columns.get(fk.table)?.has(fk.column), `Unknown target: ${fk.table}.${fk.column}`)
    }
  }
  check(schema.layouts === undefined || Array.isArray(schema.layouts), 'Invalid layouts')
  const ids = new Set<string>()
  const layouts = new Set<string>()
  for (const layout of schema.layouts ?? []) {
    check(layout && isName(layout.id) && isName(layout.name), 'Invalid layout')
    check(!ids.has(layout.id) && !layouts.has(layout.name), `Duplicate layout: ${layout.name}`)
    ids.add(layout.id)
    layouts.add(layout.name)
    checkFlags(layout.locked)
    checkComment(layout.comment)
    check(layout.viewMode === undefined || ['collapsed', 'compact', 'full', 'extended'].includes(layout.viewMode), 'Invalid layout view')
    check(Array.isArray(layout.tables) && layout.tables.every(t => columns.has(t)), 'Invalid layout tables')
    const members = new Set(layout.tables)
    check(members.size === layout.tables.length, 'Duplicate table in layout')
    checkPositions(layout.positions, members)
  }
  const ignored = schema.ignoredWarnings
  check(ignored === undefined || (Array.isArray(ignored) && ignored.every(v => typeof v === 'string')), 'Invalid warning list')
  return schema
}
