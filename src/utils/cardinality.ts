import { isForeignKeyTarget } from './foreignKeys'
import type { Cardinality, Column, Ends, Table } from '../types/schema'

export type Notation = 'simple' | 'crow' | 'minmax'

// Source is the referencing table, regardless of DSL arrow direction.
// A junction has two physical FKs. Neither is itself a many-to-many edge.
export function inferEnds(table: Table, column: Column): Ends {
  const unique = isForeignKeyTarget(table, column)
  return {
    source: unique ? '0..1' : '0..N',
    target: column.nullable && !column.primaryKey ? '0..1' : '1..1',
  }
}

export function simpleEnds({ source, target }: Ends) {
  const left = source.endsWith('N') ? 'n' : '1'
  const right = target.endsWith('N') ? (left === 'n' ? 'm' : 'n') : '1'
  return { source: left, target: right }
}

function shorthand(value?: Cardinality) {
  if (!value) return 'auto'
  if (value === '1..1') return '1'
  return value === '0..N' ? 'n' : value
}

export function relationSuffix(ends?: Partial<Ends>) {
  if (!ends?.source && !ends?.target) return ''
  const left = shorthand(ends.source)
  const right = shorthand(ends.target)
  return ' ' + left + ':' + (left === 'n' && right === 'n' ? 'm' : right)
}

const END = '(auto|1|n|m|[01]\\.\\.[1nm])'
const PAIR = new RegExp('^' + END + '\\s*:\\s*' + END + '$', 'i')

export function parseEnds(text?: string): Partial<Ends> | undefined | null {
  if (!text || /^auto$/i.test(text)) return undefined
  const match = PAIR.exec(text)
  if (!match) return null
  const ends: Partial<Ends> = {}
  for (const [key, token] of [['source', match[1]], ['target', match[2]]] as const) {
    const value = token.toUpperCase().replace('M', 'N')
    if (value !== 'AUTO') ends[key] = value === '1' ? '1..1' : value === 'N' ? '0..N' : value as Cardinality
  }
  return ends.source || ends.target ? ends : undefined
}

const symbols: Record<Cardinality, string> = {
  '0..1': '0', '1..1': '1', '0..N': '*', '1..N': '+',
}
const ranges = new Map(Object.entries(symbols).map(([range, symbol]) => [symbol, range as Cardinality]))

export function formatOperator({ source, target }: Ends) {
  return symbols[source] + '--' + symbols[target]
}

export function parseOperator(operator: string): Ends | null {
  const source = ranges.get(operator[0])
  const target = ranges.get(operator[3])
  return source && target && operator.length === 4 && operator.slice(1, 3) === '--'
    ? { source, target } : null
}
