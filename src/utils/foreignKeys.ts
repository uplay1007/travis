import type { Column, Table } from '../types/schema'

// A single member of a composite primary key need not be unique.
export function isForeignKeyTarget(table: Table, column: Column): boolean {
  return Boolean(column.unique || (column.primaryKey && !table.columns.some(c => c !== column && c.primaryKey)))
}
