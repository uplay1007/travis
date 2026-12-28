import { validateSchema } from '../schemaValidation'
import type { Schema, Table, Column } from '../../types/schema'
import { quoteIdentifier, readIdentifier } from '../identifiers'
import { isForeignKeyTarget } from '../foreignKeys'

// Reuse the same identifier grammar in declarations, comments and references.
function withNames(pattern: RegExp) {
  const name = /(?:"(?:[^"]|"")*"|`(?:[^`]|``)*`|'(?:[^']|'')*'|\w+)/
  return new RegExp(pattern.source.replace(/NAME/g, name.source), pattern.flags)
}

function sqlName(value: string) {
  const token = value.trim()
  const quote = token[0]
  if (quote === '`' || quote === "'") return token.slice(1, -1).split(quote + quote).join(quote)
  return readIdentifier(token)
}

// Split column lists and definitions without cutting through type parameters
// or quoted values (including comma-separated enum labels).
function splitTopLevel(s: string, separator: RegExp): string[] {
  const parts: string[] = []
  let depth = 0, start = 0
  let quote = ''
  for (let i = 0; i < s.length; i++) {
    const char = s[i]
    if (quote) {
      if (char === quote) quote = ''
      else if (quote === "'" && char === '\\') i++
    } else if (char === "'" || char === '"' || char === '`') quote = char
    else if (char === '(') depth++
    else if (char === ')') depth--
    else if (depth === 0 && separator.test(char)) {
      parts.push(s.slice(start, i))
      start = i + 1
    }
  }
  parts.push(s.slice(start))
  return parts
}

const COLUMN_CONSTRAINT = /^(?:not|null|default|primary|unique|references|check|constraint|collate|generated|auto_increment|comment|on|unsigned|zerofill)(?:$|\()/i
const COMMENT_ESCAPES: Record<string, string> = { b: '\b', f: '\f', n: '\n', r: '\r', t: '\t' }

export function parseSQL(text: string): Schema {
  const tables: Table[] = []

  // Extract @tags comments before stripping: map tableName → tags[]
  const tagsMap = new Map<string, string[]>()
  // Matches -- @tags: x, y followed by optional comments/newlines then CREATE TABLE name
  const tagsLineRegex = withNames(/--\s*@tags:\s*([^\n]+)\s*(?:--[^\n]*\s*|\/\*[\s\S]*?\*\/\s*)*CREATE\s+TABLE\s+(?:IF\s+NOT\s+EXISTS\s+)?(NAME)/gi)
  let tm: RegExpExecArray | null
  while ((tm = tagsLineRegex.exec(text)) !== null) {
    const tags = tm[1].split(',').map(t => t.trim()).filter(Boolean)
    tagsMap.set(sqlName(tm[2]), tags)
  }

  // Preserve quoted SQL values while stripping source-code comments.
  const clean = text.replace(/"(?:[^"]|"")*"|\x60[^\x60]*\x60|\bE'(?:\\[\s\S]|''|[^'\\])*'|'(?:''|[^'])*'|\/\*[\s\S]*?\*\/|--[^\n]*/gi,
    token => token.startsWith('/*') || token.startsWith('--') ? ' ' : token)

  const comments: { table: string; column?: string; text?: string }[] = []
  const definitions = clean.replace(withNames(/(^|;)\s*COMMENT\s+ON\s+(?:TABLE\s+(NAME)|COLUMN\s+(NAME)\s*\.\s*(NAME))\s+IS\s+(?:E'((?:\\[\s\S]|''|[^'\\])*)'|'((?:''|[^'])*)'|NULL)\s*(?=;|$)/gi),
    (_statement, prefix: string, table: string | undefined, columnTable: string, column?: string, escaped?: string, literal?: string) => {
      const value = escaped === undefined
        ? literal?.replace(/''/g, "'")
        : escaped.replace(/''|\\([\s\S])/g, (part, char: string) =>
          part === "''" ? "'" : (COMMENT_ESCAPES[char] ?? char))
      comments.push({ table: sqlName(table ?? columnTable), column: column && sqlName(column), text: value || undefined })
      return prefix
    })

  const createRegex = withNames(/CREATE\s+TABLE\s+(?:IF\s+NOT\s+EXISTS\s+)?(NAME)\s*\(((?:"(?:[^"]|"")*"|'(?:[^']|'')*'|[^;"'])+)\)/gi)
  const columnPattern = withNames(/^(NAME)\s+(.+)$/s)
  const referencePattern = withNames(/REFERENCES\s+(NAME)\s*\(\s*(NAME)\s*\)/i)
  const foreignPattern = withNames(/FOREIGN\s+KEY\s*\(\s*(NAME)\s*\)\s*REFERENCES\s+(NAME)\s*\(\s*(NAME)\s*\)/i)
  const uniquePattern = withNames(/UNIQUE\s*\(\s*(NAME)\s*\)/i)
  let m: RegExpExecArray | null

  while ((m = createRegex.exec(definitions)) !== null) {
    const name = sqlName(m[1])
    const columns: Column[] = []
    const fkMap = new Map<string, { table: string; column: string }>()
    const pkInline = new Set<string>()
    const unique = new Set<string>()
    const lines = splitTopLevel(m[2], /,/).map(line => line.trim())
    for (const line of lines) {
      if (!/^(?:PRIMARY|FOREIGN|CONSTRAINT|UNIQUE)\b/i.test(line)) continue
      const fk = line.match(foreignPattern)
      if (fk) fkMap.set(sqlName(fk[1]), { table: sqlName(fk[2]), column: sqlName(fk[3]) })
      const pk = line.match(/PRIMARY\s+KEY\s*\((.*)\)/is)
      if (pk) splitTopLevel(pk[1], /,/).forEach(c => pkInline.add(sqlName(c)))
      const uq = line.match(uniquePattern)
      if (uq) unique.add(sqlName(uq[1]))
    }

    for (const line of lines) {
      if (!line || /^(PRIMARY|FOREIGN|UNIQUE|KEY|INDEX|CONSTRAINT)\b/i.test(line)) continue
      const colMatch = line.match(columnPattern)
      if (!colMatch) continue

      const colName = sqlName(colMatch[1])
      const definition = colMatch[2]
      const tokens = splitTopLevel(definition, /\s/).filter(Boolean)
      const constraintIndex = tokens.findIndex((token, index) => index > 0 && COLUMN_CONSTRAINT.test(token))
      const typeTokens = constraintIndex < 0 ? tokens : tokens.slice(0, constraintIndex)
      const constraints = constraintIndex < 0 ? '' : tokens.slice(constraintIndex).join(' ')
      const colType = typeTokens.join(' ').replace(/^[\w ]+/, name => name.toLowerCase())

      // inline REFERENCES: col_name TYPE REFERENCES other_table(other_col)
      const inlineRef = constraints.match(referencePattern)
      if (inlineRef) fkMap.set(colName, { table: sqlName(inlineRef[1]), column: sqlName(inlineRef[2]) })

      const isPK = /\bPRIMARY KEY\b/i.test(constraints) || pkInline.has(colName)
      const col: Column = {
        name: colName,
        type: colType,
        primaryKey: isPK,
        nullable: !isPK && !/\bNOT NULL\b/i.test(constraints),
        unique: unique.has(colName) || /\bUNIQUE\b/i.test(constraints),
        foreignKey: fkMap.get(colName),
      }
      columns.push(col)
    }

    const entry: Table = { name, columns }
    if (tagsMap.has(name)) entry.tags = tagsMap.get(name)
    tables.push(entry)
  }

  // ALTER TABLE ... ADD [CONSTRAINT ...] FOREIGN KEY (...) REFERENCES ...(...)
  const tableByName = new Map(tables.map(t => [t.name, t]))
  const alterRe = withNames(/ALTER\s+TABLE\s+(NAME)\s+ADD\s+(?:CONSTRAINT\s+NAME\s+)?FOREIGN\s+KEY\s*\(\s*(NAME)\s*\)\s*REFERENCES\s+(NAME)\s*\(\s*(NAME)\s*\)/gi)
  let a: RegExpExecArray | null
  while ((a = alterRe.exec(definitions)) !== null) {
    const colName = sqlName(a[2])
    const col = tableByName.get(sqlName(a[1]))?.columns.find(c => c.name === colName)
    if (col) col.foreignKey = { table: sqlName(a[3]), column: sqlName(a[4]) }
  }

  for (const { table, column, text } of comments) {
    const target = tableByName.get(table)
    const annotated = column ? target?.columns.find(c => c.name === column) : target
    if (annotated) annotated.comment = text
  }

  // Sort now that ALTER-added FKs are in place (PK → FK → rest)
  const rank = (c: Column) => c.primaryKey ? 0 : c.foreignKey ? 1 : 2
  for (const t of tables) t.columns.sort((x, y) => rank(x) - rank(y))

  return { tables }
}

// map non-Postgres type names (from MySQL / ORM imports) to Postgres equivalents
const PG_TYPE_MAP: Record<string, string> = {
  datetime: 'timestamp', double: 'double precision', number: 'numeric',
  tinyint: 'smallint', mediumint: 'integer', year: 'integer',
  string: 'text', tinytext: 'text', mediumtext: 'text', longtext: 'text', clob: 'text',
  nvarchar: 'varchar', nchar: 'char',
  blob: 'bytea', binary: 'bytea', varbinary: 'bytea',
  tinyblob: 'bytea', mediumblob: 'bytea', longblob: 'bytea',
  enum: 'text', set: 'text', array: 'text',
  citext: 'text', hstore: 'text', geometry: 'text', geography: 'text',
}
const KEEP_PARAMS = new Set(['numeric', 'varchar', 'char'])

// Render a type declaration, never an arbitrary SQL fragment. Keep quoted
// user-defined names case-sensitive, including schema-qualified enum types.
const typeName = /(?:[a-z_][a-z0-9_$]*|"(?:[^"\x00-\x1f]|"")+")/i.source
const qualifiedType = new RegExp('^' + typeName + '(?:\\.' + typeName + ')?$', 'i')
const compoundType = /^(?:double precision|(?:national )?(?:character|char)(?: varying)?|bit varying)$/i

function pgType(raw: string, location: string): string {
  const type = raw.trim()
  const array = type.match(/(?:\[\d*\])+$/)?.[0] ?? ''
  const scalar = type.slice(0, type.length - array.length).trim()
  if (/^(?:time|timestamp)(?:\(\d+\))? (?:with|without) time zone$/i.test(scalar)) {
    return scalar.toUpperCase() + array
  }
  // MySQL enum and set values are not copied into PostgreSQL output.
  if (/^(?:enum|set)\s*\(/i.test(scalar)) return 'TEXT' + array
  const params = scalar.match(/\(\s*\d+\s*(?:,\s*-?\d+\s*)?\)$/)?.[0] ?? ''
  const name = scalar.slice(0, scalar.length - params.length).trim()
  if (!qualifiedType.test(name) && !compoundType.test(name)) {
    throw new Error('Unsupported SQL type for ' + location + '. Check the column type before export.')
  }
  const base = name.toLowerCase()
  if (Object.prototype.hasOwnProperty.call(PG_TYPE_MAP, base)) {
    const mapped = PG_TYPE_MAP[base]
    return mapped.toUpperCase() + (KEEP_PARAMS.has(mapped) ? params : '') + array
  }
  return (name.includes('"') ? name : name.toUpperCase()) + params + array
}

export function exportSQL(schema: Schema): string {
  validateSchema({ tables: schema.tables })
  const blocks: string[] = []

  for (const table of schema.tables) {
    const parts: string[] = []
    if (table.tags && table.tags.length > 0) {
      parts.push(`-- @tags: ${table.tags.join(', ')}`)
    }

    const colLines: string[] = []
    for (const col of table.columns) {
      let line = `  ${quoteIdentifier(col.name)} ${pgType(col.type, table.name + '.' + col.name)}`
      if (!col.nullable) line += ' NOT NULL'
      if (col.unique && (!col.primaryKey || table.columns.some(c => c !== col && c.primaryKey))) line += ' UNIQUE'
      if (col.primaryKey && !table.columns.some(c => c !== col && c.primaryKey)) {
        line += ' PRIMARY KEY'
      }
      colLines.push(line)
    }

    // composite PK, if more than one PK column
    const pks = table.columns.filter(c => c.primaryKey).map(c => quoteIdentifier(c.name))
    if (pks.length > 1) colLines.push(`  PRIMARY KEY (${pks.join(', ')})`)

    parts.push(colLines.length
      ? `CREATE TABLE ${quoteIdentifier(table.name)} (\n${colLines.join(',\n')}\n);`
      : `CREATE TABLE ${quoteIdentifier(table.name)} ();`)
    blocks.push(parts.join('\n'))
  }

  // Foreign keys as ALTER TABLE after every table exists — valid regardless of
  // declaration order and cyclic references.
  const fks: string[] = []
  const targets = new Map(schema.tables.map(t => [t.name, t]))
  for (const table of schema.tables) {
    for (const col of table.columns) {
      if (col.foreignKey) {
        const fk = col.foreignKey
        const target = targets.get(fk.table)
        const key = target?.columns.find(c => c.name === fk.column)
        const from = quoteIdentifier(table.name) + ' ADD FOREIGN KEY (' + quoteIdentifier(col.name) + ')'
        const to = quoteIdentifier(fk.table) + ' (' + quoteIdentifier(fk.column) + ')'
        const statement = 'ALTER TABLE ' + from + ' REFERENCES ' + to + ';'
        if (target && key && isForeignKeyTarget(target, key)) {
          fks.push(statement)
        } else {
          fks.push('-- Diagram only (missing or non-unique target): ' + statement.replace(/[\r\n]/g, ' '))
        }
      }
    }
  }

  const comments: string[] = []
  const escapeComment = (text: string) => text.replace(/\\/g, '\\\\').replace(/'/g, "''")
  for (const table of schema.tables) {
    const tableName = table.name.replace(/"/g, '""')
    if (table.comment) comments.push(`COMMENT ON TABLE "${tableName}" IS E'${escapeComment(table.comment)}';`)
    for (const col of table.columns) {
      if (!col.comment) continue
      const columnName = col.name.replace(/"/g, '""')
      comments.push(`COMMENT ON COLUMN "${tableName}"."${columnName}" IS E'${escapeComment(col.comment)}';`)
    }
  }
  return [blocks.join('\n\n'), fks.join('\n'), comments.join('\n')].filter(Boolean).join('\n\n') + '\n'
}
