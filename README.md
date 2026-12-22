# TraVis DB (Trace and Visualise)

[Open TraVis DB in your browser](https://uplay1007.github.io/travis/)

TraVis DB is a browser-based editor for relational database schemas. The name combines **Tra**ce and **Vis**ualise. You can trace foreign keys between tables and visualise the whole schema, whether you start from scratch or import an existing database model.

![TraVis DB canvas showing seven tables in an order fulfillment schema](screenshots/canvas.png)

## Run locally

Use Node.js 22 or later with npm.

```sh
git clone https://github.com/uplay1007/travis.git travis-db
cd travis-db
npm ci
npm run dev
```

Open the local address printed by Vite. Run `node --test scripts/schema.test.mjs` to check the schema examples, relationships and exports. Run `npm run build` to type-check the project and generate the static site in `dist/`.

## Start a project

Choose **Create a schema** to start with an empty canvas, then use **New Table** to define the first table. Choose **Open a schema** to browse for a file or drop it onto the card. TraVis DB arranges the imported tables automatically when the file has no saved positions.

To try the editor with a populated schema, choose **Library**, **School**, **Online store**, or **Extra Large**. Extra Large models a marketplace with 70 tables, 97 foreign keys and 10 named layouts covering areas such as inventory, support and loyalty.

![Start screen with four example schemas, from Library to the 70-table Extra Large marketplace](screenshots/start-screen.png)

## Explore and edit a schema

Hover over a table to see its full name, tags and comment. Hover over a relationship to see the columns and cardinality at each end. Drag cards to adjust their positions.

**Organize** runs **Force-directed** on the visible tables. The arrow beside it also offers **By dependencies**, **Around table** and **By table type**. Select one table before choosing **Around table** to use it as the centre.

![Extra Large marketplace after Organize, with all 70 tables visible on the canvas](screenshots/extra-large-organize.png)

Choose **Extended** to read column comments, **Full** to see every column, **Compact** to show primary and foreign keys, or **Collapsed** to work at the table level. **Groups** and **Types** filter the canvas by tag and table role. A named layout can show a subset of the schema and keep its own positions and detail level. For example, a fulfillment layout can include orders, shipments and warehouses while the full model stays available under **All tables**.

To expand a named layout, select one table and click **Add table**. Direct foreign-key neighbours appear first under **Related to**. Search covers both the related and remaining tables.

![Add tables dialog showing four tables related to products above the Other tables section](screenshots/add-related-tables.png)

Use **Edit table** to change columns, keys and relationships. In the **Foreign Key** column, choose a table and any target column. The picker marks primary keys, unique columns and foreign keys. **Back** returns to the picker. **Confirm** updates the form, and **Save changes** applies the table. Click a line on the canvas to edit an existing relationship directly.

The notation menu beside the table view switches between **Simple** (`1`, `n`, `m`), **Crow’s Foot** and **Min–Max**. All three use the same relationship settings.

## Selection and shortcuts

| Gesture | Result |
| --- | --- |
| Click a table | Select the table and highlight its direct neighbours. |
| Cmd-click (macOS) or Ctrl-click | Add a table to the selection or remove it. |
| Shift-click | Select the table and its direct foreign-key neighbours in both directions. |
| Option-click (macOS) or Alt-click | Select the table and neighbours whose only visible partner is that table. |
| Drag from empty space with the left button | Select cards touched by the rectangle. Drag a selected card to move the group. |
| Click empty space or press Esc | Clear the canvas selection. |
| Right-drag or scroll | Pan the canvas. Pinch or use the + and − controls to zoom. |
| Cmd/Ctrl + F with Schema open | Search the whole DSL. Use ↑ and ↓ to choose a result, Enter to jump and Esc to dismiss. |
| Cmd/Ctrl + S | Save the current project. |
| Cmd/Ctrl + Shift + S | Save a JSON copy under a new name. |

## Schema editor

Open **Schema** to edit the diagram as text. Click inside a table block to centre its card. A relationship line frames both tables and highlights the corresponding path. Search results and diagnostic links use the same navigation. The camera keeps the current zoom whenever the objects fit. Navigation respects the active layout and filters.

![TraVis DB split view with the schema language editor and an order fulfillment layout](screenshots/schema-editor.png)

### Example DSL

Paste this into **Schema** in an empty project. It creates two tables and a named layout.

```text
Table customers {
  type: master
  tags: ["sales"]
  id bigint pk
  email varchar(255) unique
}

Table orders {
  comment: "Orders placed by customers"
  type: transaction
  color: #f97316
  tags: ["sales"]
  id bigint pk
  customer_id bigint
  note text null comment "Delivery instructions"
}

Relations {
  orders.customer_id *--1 customers.id
}

Layout "All tables" {
  customers 0 0
  orders 420 0
}

Layout "Checkout" {
  comment: "Order lookup"
  view compact
  locked: true
  customers 0 0
  orders 0 300
}
```

- **Table** defines a name, settings and one column per line. Use `pk` for a primary key, `unique` for a unique column and `null` to allow missing values. Use double quotes for comments. Table roles are `master`, `transaction`, `reference`, `link`, `dimension` and `fact`. Tags set group membership. A hex colour overrides the default accent.
- **Relations** lists each link once. Write the referencing column on the left and the referenced column on the right. The two symbols around `--` describe the respective ends of the line.
- **Layout** stores one `table x y` line per card. The reserved name `"All tables"` holds the overview positions. Named layouts can also set a comment, `locked: true` and a view of `full`, `compact`, `collapsed` or `extended`.

### Reading a relationship

In `orders.customer_id *--1 customers.id`, the `*` beside orders means a customer can have zero or more orders. The `1` beside customers means each order has exactly one customer. If guests can order without an account, allow `null` on `customer_id` and use `*--0` instead.

![The light Schema editor shows orders.customer_id *--1 customers.id alongside its Min–Max diagram](screenshots/relationship-dsl.png)

**Simple** displays only the maximum at each end. Both `*--1` and `*--0` appear as `n:1`. **Min–Max** and **Crow’s Foot** also show whether a related row is required.

| Left end ↓ / Right end → | `0` zero or one | `1` exactly one | `*` zero or more | `+` one or more |
| --- | --- | --- | --- | --- |
| `0` · `0..1` | `0--0` | `0--1` | `0--*` | `0--+` |
| `1` · `1..1` | `1--0` | `1--1` | `1--*` | `1--+` |
| `*` · `0..N` | `*--0` | `*--1` | `*--*` | `*--+` |
| `+` · `1..N` | `+--0` | `+--1` | `+--*` | `+--+` |

In **Edit relationship**, type an operator in the middle of the line or choose values in the two menus. Each menu has an **Auto** option. A unique foreign key limits the left end to one row. A nullable foreign key makes the right end optional. Manual settings change how the diagram reads. SQL export uses column constraints.

![Edit relationship with two Auto menus and an editable *--1 operator between the columns](screenshots/relationship-editor.png)

The DSL also accepts older forms such as `orders.customer_id > customers.id` and `customers.id < orders.customer_id 1:n`. The editor converts them to the compact form with the foreign key first. An arrow without a suffix requests Auto for both ends. In a new relationship, typing a compact operator sets both ends manually. When editing an existing relationship, unchanged Auto ends continue to follow the column constraints.

### Names with spaces

In the table form, enter the actual name, including spaces. In the DSL, put double quotes around each name that contains spaces, punctuation or non-Latin characters. Double a literal quote inside a name, as in `"Order ""reference"""`.

```text
Table orders {
  "supplier_id k" bigint
}
Table "Поставщики" {
  "Supplier ID" bigint pk
}
Relations {
  orders."supplier_id k" *--1 "Поставщики"."Supplier ID"
}
```

### Errors and warnings

Valid edits update the canvas automatically. An **error**, such as a missing column or a duplicate link, keeps the last valid diagram visible and blocks applying the draft. Select the error to jump to its line.

A **warning** allows editing to continue. Linking to a column without its own primary key or unique constraint keeps the relationship on the diagram and in JSON. SQL export includes the corresponding statement as a comment. A single column of a composite primary key needs its own unique constraint to qualify. For a many-to-many relationship, use a junction table with two foreign keys to represent it in SQL.

Open the warning count to review the line. **Fix** applies a suggested replacement when available, **Ignore** acknowledges that check, and **Restore** brings it back.

## TraVis DB JSON export

Export JSON to share an editable project, including layout positions and acknowledged warnings. The example below describes the same project as the DSL above.

| Field | Contents |
| --- | --- |
| `Tables` | Table and column definitions. Optional settings include types, colours, comments, `pk`, `unique` and `nullable`. |
| `Relations` | One string per link. JSON export keeps arrow syntax to preserve Auto and manual settings separately. Import accepts both arrow and compact forms. |
| `Layouts` | The overview followed by named layouts. Each named layout includes the tables listed in its `positions` object. |
| `Groups` | Tags, their colours and the tables carrying each tag. |
| `IgnoredWarnings` | Optional list of acknowledged checks, keyed by rule, relationship and key constraints. |

<details>
<summary>Importable JSON example</summary>

```json
{
  "Tables": [
    {
      "name": "customers",
      "type": "master",
      "columns": [
        { "name": "id", "type": "bigint", "pk": true },
        { "name": "email", "type": "varchar(255)", "unique": true }
      ]
    },
    {
      "name": "orders",
      "comment": "Orders placed by customers",
      "type": "transaction",
      "color": "#f97316",
      "columns": [
        { "name": "id", "type": "bigint", "pk": true },
        { "name": "customer_id", "type": "bigint" },
        { "name": "note", "type": "text", "nullable": true, "comment": "Delivery instructions" }
      ]
    }
  ],
  "Relations": ["orders.customer_id > customers.id n:1"],
  "Layouts": [
    {
      "name": "All tables",
      "parameters": { "view": "full" },
      "positions": { "customers": { "x": 0, "y": 0 }, "orders": { "x": 420, "y": 0 } }
    },
    {
      "name": "Checkout",
      "comment": "Order lookup",
      "parameters": { "view": "compact", "locked": true },
      "positions": { "customers": { "x": 0, "y": 0 }, "orders": { "x": 0, "y": 300 } }
    }
  ],
  "Groups": [
    { "tag": "sales", "color": "#f97316", "tables": ["customers", "orders"] }
  ]
}
```

</details>

**Ignored warnings travel with the JSON file.** The recipient can restore them from the warning panel. TraVis DB checks the relationship again when its endpoints, cardinality or relevant constraints change. Removing a relationship and applying that change also clears its acknowledgements. Copying just the DSL leaves acknowledgements behind.

## File formats

- **SQL (`.sql`)** imports common PostgreSQL and MySQL table definitions. It reads foreign keys declared in `CREATE TABLE` or added with `ALTER TABLE`. SQL export generates PostgreSQL-oriented DDL from the schema model.
- **TraVis DB JSON (`.json`)** supports import and export. It carries table definitions, relationships, groups and saved layouts.
- **Prisma (`.prisma`), TypeORM (`.ts`), Django and SQLAlchemy (`.py`)** support import from model files.
- **draw.io (`.drawio`)** exports an editable diagram. The overview and every named layout include all rows of each visible table. Header colours follow the table's manual colour, first tag or default accent. TraVis DB moves overlapping cards down on the exported page without changing saved positions.

## Local storage

Open TraVis DB in another tab or window to work on a second schema. Each tab autosaves its own diagram, positions and active layout. Reloading restores that tab. Duplicating a tab creates an independent draft. **File → Close schema** clears only the current draft. After closing several tabs, use **Recover a draft** on the start screen to reopen one.

**Recent projects**, theme and notation are shared in the same browser profile. If another window saves or deletes a named project while you are working on it, **Save** offers to keep your version as a separate copy. Export JSON to keep a file backup or move the project to another browser.

## Implementation

The application is built with React, TypeScript and Vite. React Flow renders the canvas, ELK calculates automatic table positions, and CodeMirror provides the DSL editor. Parsing, editing and export run in the browser.

Schema conversion starts in [schemaToFlow.ts](src/diagram/schemaToFlow.ts). The [layout modules](src/diagram/layout) calculate table positions. The [edge modules](src/diagram/edges) choose connection points, route lines around cards and render them as SVG.

## License and credits

The [TraVis DB license](LICENSE) allows free personal and internal business use. You keep your rights to your own schemas and exports. Modifying, distributing or reselling the editor, or running a hosted copy for others, requires written permission.

Open **Licenses** on the start screen or choose **File → Licenses** in the editor. The page includes the full terms, third-party notices and a downloadable archive of Eclipse component sources. See [Third-party notices](THIRD_PARTY_NOTICES.md) for the source versions and build checks.

TraVis DB is an independent project by [Ilya Levashov](https://github.com/uplay1007). It is not affiliated with or endorsed by Travis CI. [drawDB](https://github.com/drawdb-io/drawdb) was an inspiration for the schema editor.

The theme switch is adapted from work by [Madflows on Uiverse](https://uiverse.io/Madflows/fresh-fireant-15).
