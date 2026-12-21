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

Open the local address printed by Vite. Run `npm run build` to type-check the project and generate the static site in `dist/`.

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

Use **Edit table** to change columns, keys and relationships. In the **Foreign Key** column, choose a table and a primary or unique key, then set the cardinality at each end. **Back** returns to the picker. **Confirm** updates the form, and **Save changes** applies the table. Click a line on the canvas to edit an existing relationship directly.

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
  orders.customer_id > customers.id n:1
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
- **Relations** holds the foreign keys. The arrow points to the referenced key. The example above can also be written as `customers.id < orders.customer_id 1:n`. Use one direction per link. The two values always follow the written order.
- **Layout** stores one `table x y` line per card. The reserved name `"All tables"` holds the overview positions. Named layouts can also set a comment, `locked: true` and a view of `full`, `compact`, `collapsed` or `extended`.

### Cardinality and validation

Omit the suffix to infer both ends from the keys and nullability. The grey `· auto` hint is generated by the editor. To override one end, write a pair such as `auto:0..1`. Each end accepts `auto`, `0..1`, `1..1`, `0..N` or `1..N`. The shorthand `1` means exactly one, while `n` and `m` mean zero or more. Overrides affect the diagram only. SQL export uses the actual column constraints.

Valid edits update the canvas automatically. An **error** in a draft keeps the last valid diagram visible and blocks applying that draft. Select the error to jump to its line. For example, referencing a column without `pk` or `unique` produces an error.

A **warning** allows editing to continue. For example, a one-to-one relationship on a non-unique foreign key can allow more rows than the diagram suggests. Open the warning count to review the line. **Fix** applies the displayed replacement, **Ignore** acknowledges that check, and **Restore** brings it back. Errors cannot be ignored.

## TraVis DB JSON export

Export JSON to share an editable project, including layout positions and acknowledged warnings. The example below describes the same project as the DSL above.

| Field | Contents |
| --- | --- |
| `Tables` | Table and column definitions. Optional settings include types, colours, comments, `pk`, `unique` and `nullable`. |
| `Relations` | One DSL relationship string per foreign key, including any manual cardinality. |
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
- **draw.io (`.drawio`)** exports an editable diagram. The file contains an overview page and one page per named layout. Each table includes all rows. TraVis DB moves overlapping cards down on the exported page without changing saved positions.

## Local storage

TraVis DB restores the current session from browser storage. **Save** adds or updates a named entry under **Recent projects** in the same browser. Export the project as TraVis DB JSON to keep a file copy or move it to another browser.

## Implementation

The application is built with React, TypeScript and Vite. React Flow renders the canvas, ELK calculates automatic table positions, and CodeMirror provides the DSL editor. Parsing, editing and export run in the browser.

Schema conversion starts in [schemaToFlow.ts](src/diagram/schemaToFlow.ts). The [layout modules](src/diagram/layout) calculate table positions. The [edge modules](src/diagram/edges) choose connection points, route lines around cards and render them as SVG.

## License and credits

The [TraVis DB license](LICENSE) allows free personal and internal business use. You keep your rights to your own schemas and exports. Modifying, distributing or reselling the editor, or running a hosted copy for others, requires written permission.

Open **Licenses** on the start screen or choose **File → Licenses** in the editor. The page includes the full terms, third-party notices and a downloadable archive of Eclipse component sources. See [Third-party notices](THIRD_PARTY_NOTICES.md) for the source versions and build checks.

TraVis DB is an independent project by [Ilya Levashov](https://github.com/uplay1007). It is not affiliated with or endorsed by Travis CI. [drawDB](https://github.com/drawdb-io/drawdb) was an inspiration for the schema editor.

The theme switch is adapted from work by [Madflows on Uiverse](https://uiverse.io/Madflows/fresh-fireant-15).
