import type { Column, Ends, ForeignKey, Schema, Table } from '../types/schema'
import { inferEnds, parseEnds, relationSuffix } from './cardinality'

function swap(ends: Partial<Ends>) {
  return { ...(ends.target && { source: ends.target }), ...(ends.source && { target: ends.source }) }
}

export function parseRelation(text: string) {
  const match = /^(\w+)\.(\w+)\s*([<>])\s*(\w+)\.(\w+)(?:\s+(.+))?$/.exec(text.trim())
  if (!match) return
  const [, a, b, operator, c, d, suffix] = match
  const reversed = operator === '<'
  const ends = parseEnds(suffix)
  const [sT, sC, tT, tC] = reversed ? [c, d, a, b] : [a, b, c, d]
  return { sT, sC, tT, tC, reversed, suffix, ends: reversed && ends ? swap(ends) : ends }
}

export function formatRelation(table: string, column: string, fk: ForeignKey) {
  const source = table + '.' + column
  const target = fk.table + '.' + fk.column
  return fk.reversed
    ? target + ' < ' + source + relationSuffix(fk.ends && swap(fk.ends))
    : source + ' > ' + target + relationSuffix(fk.ends)
}

export interface RelationWarning {
  key: string
  message: string
  fix?: string
}

function constraints(table: Table, column: Column) {
  return [
    column.primaryKey && (table.columns.filter(c => c.primaryKey).length > 1 ? 'compositePK' : 'PK'),
    column.unique && 'unique', column.nullable ? 'nullable' : 'required',
  ].filter(Boolean).join('+')
}

export function checkRelation(src: Table, col: Column, target: Table, parent: Column) {
  const fk = col.foreignKey!
  const inferred = inferEnds(src, col)
  const ends = { ...inferred, ...fk.ends }
  const warnings: RelationWarning[] = []
  const identity = [formatRelation(src.name, col.name, { ...fk, reversed: false }),
    constraints(src, col), constraints(target, parent)].join(' | ')
  const add = (rule: string, message: string, fix?: string) =>
    warnings.push({ key: rule + ' | ' + identity, message, fix })
  function resetEnd(side: keyof Ends) {
    const next = { ...fk.ends }
    delete next[side]
    return formatRelation(src.name, col.name, { ...fk, ends: next })
  }
  if (ends.target.endsWith('N')) {
    add('many-target', ends.source.endsWith('N')
      ? 'A single FK cannot enforce many-to-many. Usually a junction table is needed.'
      : 'One FK value can reference at most one parent row.', resetEnd('target'))
  }
  if (ends.source.endsWith('1') !== inferred.source.endsWith('1')) {
    add('unique', ends.source.endsWith('1')
      ? 'The FK is not unique. Multiple rows can reference the same parent.'
      : 'The FK is unique. At most one row can reference each parent.', resetEnd('source'))
  }
  if (ends.target[0] !== inferred.target[0] && !ends.target.endsWith('N')) {
    add('nullable', inferred.target === '0..1'
      ? 'The FK allows NULL, so the parent is optional.'
      : 'The FK is required, so the parent cannot be missing.', resetEnd('target'))
  }
  if (ends.source.startsWith('1')) {
    add('required-child', 'The FK alone cannot require every parent to have a child row.', resetEnd('source'))
  }
  // A shared primary key is legitimate. Only flag a strong naming mismatch.
  const owner = src.name.toLowerCase().replace(/s$/, '')
  if (col.name.toLowerCase() === 'id' && parent.name.toLowerCase() === owner + '_id') {
    add('direction', 'The referenced column looks like a reference back to this table. Check the arrow.',
      !parent.foreignKey && (col.unique || col.primaryKey) && !fk.ends
        ? formatRelation(src.name, col.name, fk).replace(/[<>]/, fk.reversed ? '>' : '<') : undefined)
  }
  return warnings
}

// Retire acknowledgements on a changed constraint, endpoint, or cardinality.
export function currentIgnores(schema: Schema) {
  if (!schema.ignoredWarnings?.length) return []
  const tables = new Map(schema.tables.map(t => [t.name, t]))
  const keys = new Set<string>()
  for (const table of schema.tables) for (const col of table.columns) {
    const fk = col.foreignKey
    if (!fk) continue
    const target = tables.get(fk.table)
    const parent = target?.columns.find(c => c.name === fk.column)
    if (target && parent) for (const w of checkRelation(table, col, target, parent)) keys.add(w.key)
  }
  return schema.ignoredWarnings.filter(key => keys.has(key))
}
