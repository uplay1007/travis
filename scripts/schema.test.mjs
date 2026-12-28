import { after, test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, existsSync } from 'node:fs'
import { createServer } from 'vite'

// Use the app's TypeScript loader without opening a network port.
const vite = await createServer({
  configFile: false,
  server: { middlewareMode: true, ws: false, watch: null },
  optimizeDeps: { noDiscovery: true },
})
after(() => vite.close())
const { schemaToDSL, dslToSchema } = await vite.ssrLoadModule('/src/utils/schemaDSL.ts')
const { schemaToStructured, structuredToSchema } = await vite.ssrLoadModule('/src/utils/structuredJSON.ts')
const { parseSQL, exportSQL } = await vite.ssrLoadModule('/src/utils/parsers/sql.ts')
const { exportDrawio } = await vite.ssrLoadModule('/src/utils/drawioExport.ts')
const { tableAccent } = await vite.ssrLoadModule('/src/utils/colors.ts')
const { demoSchemas, openDemoSchema } = await vite.ssrLoadModule('/src/utils/demoSchemas.ts')

const { parseSchema, detectParser } = await vite.ssrLoadModule('/src/utils/parsers/index.ts')
const { WARNING_THRESHOLDS, largeSchemaStats, validateSchema } = await vite.ssrLoadModule('/src/utils/schemaValidation.ts')

const example = `Table orders {
  customer_id integer
}
Table customers {
  id integer pk
}
Relations {
  orders.customer_id *--1 customers.id
}`
const fk = schema => schema.tables[0].columns[0].foreignKey
const valid = (text, previous) => {
  const result = dslToSchema(text, previous)
  assert.deepEqual(result.diagnostics, [])
  return result
}

test('all 16 operators keep the FK on the left through DSL and JSON', () => {
  const values = { 0: '0..1', 1: '1..1', '*': '0..N', '+': '1..N' }
  for (const [a, source] of Object.entries(values)) for (const [b, target] of Object.entries(values)) {
    const input = example.replace('*--1', a + '--' + b)
    const { schema } = valid(input)
    assert.deepEqual(fk(schema), { table: 'customers', column: 'id', ends: { source, target } })
    const restored = structuredToSchema(schemaToStructured(schema))
    assert.deepEqual(fk(restored), fk(schema))
    assert.ok(schemaToDSL(restored).includes('orders.customer_id ' + a + '--' + b + ' customers.id\n'))
  }
  for (const bad of ['*--2', '1--', '1--1 customers.id n:1 >']) {
    assert.ok(dslToSchema(example.replace('*--1', bad)).diagnostics.length)
  }
})

test('old arrows normalize to FK first, Auto follows constraints and manual ends persist', () => {
  const old = example.replace('orders.customer_id *--1 customers.id', 'customers.id < orders.customer_id auto:n')
  const { schema } = valid(old)
  assert.deepEqual(fk(schema).ends, { source: '0..N' })
  const canonical = schemaToDSL(schema)
  assert.match(canonical, /orders.customer_id \*--1 customers.id/)
  const edited = valid(canonical.replace('customer_id integer', 'customer_id integer unique null'), schema)
  assert.deepEqual(fk(edited.schema).ends, { source: '0..N' })
  assert.deepEqual([...edited.updatedRelations.values()], ['orders.customer_id *--0 customers.id'])
  const automatic = valid(example.replace('*--1', '>')).schema
  const next = valid(schemaToDSL(automatic).replace('customer_id integer', 'customer_id integer unique null'), automatic)
  assert.equal(fk(next.schema).ends, undefined)
  assert.match(schemaToDSL(next.schema), /orders.customer_id 0--0 customers.id/)
})

test('non-unique targets warn, survive JSON and are commented out in SQL', () => {
  for (const target of ['id integer', 'id integer pk\n  part integer pk']) {
    const { schema, warnings } = valid(example.replace('id integer pk', target))
    assert.equal(warnings.length, 1)
    assert.match(warnings[0].key, /^non-unique-target/)
    schema.ignoredWarnings = [warnings[0].key]
    const restored = structuredToSchema(schemaToStructured(schema))
    assert.deepEqual(restored.ignoredWarnings, schema.ignoredWarnings)
    assert.deepEqual(fk(restored), fk(schema))
    const sql = exportSQL(restored)
    assert.match(sql, /^-- .*ALTER TABLE "orders" ADD FOREIGN KEY .* REFERENCES "customers" \("id"\);$/m)
    assert.doesNotMatch(sql, /^ALTER TABLE/m)
    const fixed = valid(example, restored)
    assert.equal(fixed.schema.ignoredWarnings, undefined)
    assert.match(exportSQL(fixed.schema), /^ALTER TABLE/m)
  }
  assert.ok(dslToSchema(example.replace('customers.id', 'customers.missing')).diagnostics.length)
  assert.ok(dslToSchema(example.replace('\n  orders.', '\n  orders.customer_id > customers.id\n  orders.')).diagnostics.length)
})

test('quoted names in SQL, DSL, JSON, comments, positions and navigation', () => {
  const input = `Table "Заказы A" {
  "supplier_id k" integer comment "Unicode и пробел"
}
Table "A ""quoted"" name" {
  "ID -- (A),B" integer pk
}
Relations {
  "Заказы A"."supplier_id k" *--1 "A ""quoted"" name"."ID -- (A),B"
}
Layout "All tables" {
  "Заказы A" 1 2
}`
  const result = valid(input)
  assert.deepEqual(result.navigation.get(8), { table: 'Заказы A', relation: { column: 'supplier_id k', target: 'A "quoted" name' } })
  assert.deepEqual(result.masterPositions['Заказы A'], { x: 1, y: 2 })
  const restored = structuredToSchema(schemaToStructured(result.schema, result.masterPositions))
  const sql = exportSQL(restored)
  const parsed = parseSQL(sql)
  assert.equal(fk(parsed).column, 'ID -- (A),B')
  assert.equal(fk(parsed).table, 'A "quoted" name')
  assert.equal(parsed.tables[0].columns[0].comment, 'Unicode и пробел')
  assert.equal(schemaToDSL(parsed, result.masterPositions).trim(), schemaToDSL(result.schema, result.masterPositions).trim())
  const inline = parseSQL('CREATE TABLE a ("my key" integer REFERENCES "my table" ("my id"));')
  assert.deepEqual(fk(inline), { table: 'my table', column: 'my id' })
})

test('each draw.io page uses the manual, tag or default header colour and a neutral body', () => {
  const tables = [{ color: '#123456' }, { tags: ['sales'] }, {}].map((props, i) => ({ ...props, name: 't' + i, columns: [] }))
  const xml = exportDrawio(['Main', 'Other'].map(name => ({ name, tables, positions: {} })))
  for (const table of tables) assert.equal(xml.split('fillColor=' + tableAccent(table) + ';').length - 1, 2)
  assert.equal(xml.split('swimlaneFillColor=#ffffff;').length - 1, 6)
})

test('all built-in examples round-trip through the editor with Auto preserved', () => {
  for (const demo of demoSchemas) {
    const { schema, positions } = openDemoSchema(demo, 'en')
    const text = schemaToDSL(schema, positions)
    const next = valid(text, schema)
    assert.equal(next.updatedRelations.size, 0)
    assert.deepEqual(schemaToStructured(next.schema).Relations, schemaToStructured(schema).Relations)
  }
})

test('README snippets work as pasted and local links resolve', () => {
  const markdown = readFileSync('README.md', 'utf8')
  const examples = [...markdown.matchAll(/```text\n([\s\S]*?)\n```/g)]
  assert.ok(examples.length >= 2)
  for (const [, text] of examples) assert.deepEqual(valid(text).warnings, [])
  for (const [, link] of markdown.matchAll(/\]\((?!https?:|#)([^)]+)\)/g)) {
    assert.ok(existsSync(link), link)
  }
})

test('the example project round-trips through JSON and matches its draw.io export', () => {
  const json = JSON.parse(readFileSync('examples/order-tracking.json', 'utf8'))
  const { tables, layouts: [overview, ...layouts] } = structuredToSchema(json)
  assert.deepEqual(schemaToStructured({ tables, layouts }, overview.positions), json)
  const pages = [overview, ...layouts].map(layout => ({
    name: layout.name,
    positions: layout.positions,
    tables: tables.filter(table => layout.tables.includes(table.name)),
  }))
  const diagram = readFileSync('examples/order-tracking.drawio', 'utf8')
  assert.ok(exportDrawio(pages) === diagram, 'Regenerate the draw.io example from order-tracking.json')
})

const project = () => JSON.parse(readFileSync('examples/order-tracking.json', 'utf8'))
const asJSON = data => parseSchema(JSON.stringify(data), 'json')

test('each supported file format reaches schema validation', () => {
  const sources = [
    ['test.sql', 'CREATE TABLE items (id integer PRIMARY KEY);'],
    ['test.prisma', 'model items {\n id Int @id\n}'],
    ['test.ts', '@Entity()\nexport class items {\n @Column()\n id: number;\n}'],
    ['test.py', 'from django.db import models\nclass items(models.Model):\n    id = models.IntegerField(primary_key=True)\n'],
    ['test.py', 'from sqlalchemy import Column\nclass items(Base):\n    id = Column(Integer, primary_key=True)\n'],
  ]
  for (const [file, text] of sources) {
    const format = detectParser(file, text)
    const result = parseSchema(text, format)
    assert.equal(result.tables[0].columns[0].name, 'id', format)
    assert.throws(() => parseSchema(text + '\n' + text, format), /Duplicate table/, format)
  }
  assert.equal(asJSON(project()).tables.length, 6)
  assert.throws(() => detectParser('file.pdf'), /Supported formats/)
})

test('large schemas remain valid and exportable above each performance threshold', () => {
  const limits = WARNING_THRESHOLDS
  const tables = Array.from({ length: limits.tables }, (_, i) => ({ name: 't' + i, columns: [] }))
  assert.equal(largeSchemaStats(tables), undefined)
  tables.push({ name: 'extra', columns: [] })
  assert.equal(largeSchemaStats(tables).tables, limits.tables + 1)
  assert.equal(asJSON(schemaToStructured({ tables })).tables.length, tables.length)
  assert.match(exportSQL({ tables }), /CREATE TABLE "extra"/)
  assert.deepEqual(dslToSchema(schemaToDSL({ tables }, {})).diagnostics, [])

  const columns = Array.from({ length: limits.columns }, (_, i) => ({ name: 'c' + i, type: 'int' }))
  const schema = { tables: [{ name: 'items', columns }] }
  assert.equal(largeSchemaStats(schema.tables), undefined)
  columns.push({ name: 'last', type: 'int' })
  validateSchema(schema)
  assert.equal(largeSchemaStats(schema.tables).columns, limits.columns + 1)
  columns.length = limits.relations + 2
  for (const c of columns.slice(2)) c.foreignKey = { table: 'items', column: 'c0' }
  assert.equal(largeSchemaStats(schema.tables), undefined)
  columns[1].foreignKey = { table: 'items', column: 'c0' }
  validateSchema(schema)
  assert.equal(largeSchemaStats(schema.tables).relations, limits.relations + 1)
})

test('structured JSON rejects invalid flags, roles, positions, colours and groups', () => {
  for (const change of [
    p => { p.Tables[0].columns[0].pk = 'false' },
    p => { p.Tables[0].columns[0].type = 13 },
    p => { p.Tables[0].color = 'blue' },
    p => { p.Tables[0].type = 'unknown' },
    p => { p.Tables[0].columns.push(p.Tables[0].columns[0]) },
    p => { p.Layouts[0].parameters.view = 'invalid' },
    p => { p.Layouts[0].positions.customers.x = '42' },
    p => { p.Layouts[0].parameters.locked = 'yes' },
    p => { p.Groups[0].tables = ['absent'] },
    p => { p.IgnoredWarnings = [4] },
  ]) {
    const p = project()
    change(p)
    assert.throws(() => asJSON(p), Error, String(change))
  }
})

test('both JSON formats check foreign key endpoints and duplicate sources', () => {
  const p = project()
  const original = asJSON(p)
  assert.equal(asJSON(original).tables.length, 6)
  original.tables[1].columns[1].foreignKey.column = 'absent'
  assert.throws(() => asJSON(original), /Unknown target/)
  p.Relations.push(p.Relations[0])
  assert.throws(() => asJSON(p), /Duplicate relationship/)
  p.Relations = ['orders.unknown *--1 customers.id']
  assert.throws(() => asJSON(p), /Unknown source/)
  p.Relations = ['orders.customer_id *--1 customers.unknown']
  assert.throws(() => asJSON(p), /Unknown target/)
})

test('SQL export preserves PostgreSQL types and rejects invalid type declarations and tags', () => {
  const schema = valid(example).schema
  const col = schema.tables[0].columns[0]
  for (const type of ['numeric(12, 2)', 'double precision', 'timestamp(3) with time zone', 'uuid[]', 'inventory.status', '"Sales"."Order State"[]']) {
    col.type = type
    assert.ok(exportSQL(schema).includes(type.includes('"') ? type : type.toUpperCase()))
  }
  for (const type of ['varchar(unlimited)', 'integer,', 'decimal(4,2) extra']) {
    col.type = type
    assert.throws(() => exportSQL(schema), /Unsupported SQL type/)
  }
  col.type = 'int'
  schema.tables[0].tags = ['two\nlines']
  assert.throws(() => exportSQL(schema), /tags/)
})

test('all built-in schemas pass validation and SQL export', () => {
  for (const demo of demoSchemas) {
    const { schema, positions } = openDemoSchema(demo, 'en')
    const restored = asJSON(schemaToStructured(schema, positions))
    assert.match(exportSQL(restored), /CREATE TABLE/)
  }
})

test('draw.io escapes XML and HTML for labels and page names', () => {
  const tables = [{ name: 'A & B', columns: [{ name: 'A < B', type: 'int' }] }]
  const xml = exportDrawio([{ name: 'A & B', tables, positions: {} }])
  assert.match(xml, /name="A &amp; B"/)
  assert.match(xml, /A &amp;amp; B/)
  assert.match(xml, /A &amp;lt; B/)
})
