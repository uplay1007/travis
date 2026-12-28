# TraVis DB

**[Open the editor](https://uplay1007.github.io/travis/)** · [Example project](examples/order-tracking.json) · [draw.io export](examples/order-tracking.drawio) · [Run locally](#run-locally)

TraVis DB (**Tra**ce and **Vis**ualise) lets you design relational databases in your browser. Edit tables on the canvas or in text, trace foreign keys and save several views of one schema. You can work without an account or a database connection.

![Order tracking schema with six tables, from customers and products to shipments and warehouses](screenshots/canvas.png)

[Quick start](#quick-start) · [Tables](#tables) · [Relationships](#relationships) · [Schema language](#schema-language) · [Layouts](#layouts) · [Files and storage](#files-and-storage) · [Shortcuts](#shortcuts)

## Quick start

The hosted editor follows `master`. To try the version on this branch, [run it locally](#run-locally).

1. Download [order-tracking.json](examples/order-tracking.json) using **Download raw file** on GitHub. Choose **Open a schema** or drop the file onto that card.
2. Choose **Layouts → Checkout**. Of the six tables, only `customers` and `orders` stay in view. Switch the notation to **Min–Max**.
3. Open **Schema**, press **Cmd/Ctrl + F** and search for `orders.customer_id`. Press **Enter** to frame both tables and highlight the relationship.
4. Switch to **Shipping** to follow an order to its warehouse. This layout is locked to keep the cards in place. Return to **All tables** to see the full diagram.

![Checkout in light mode with the matching DSL line selected and both ends of the relationship highlighted](screenshots/schema-editor.png)

<details>
<summary>Explore the four built-in examples without downloading a file</summary>

Choose an example on the start screen. Each opens as an editable project.

| Example | Tables | Foreign keys | Named layouts |
| --- | ---: | ---: | ---: |
| Library | 5 | 4 | 0 |
| School | 12 | 13 | 3 |
| Online store | 36 | 49 | 6 |
| Extra Large | 70 | 97 | 10 |

![Start screen with options to create a schema, open a file or try a built-in example](screenshots/start-screen.png)

</details>

## Tables

Choose **Create a schema → New Table** to start from scratch. Use **Edit table** to reorder columns, change constraints, add comments and assign a role or tags. The header uses the table's own colour, then its first tag's colour, then the default accent.

The column switches control the primary key (**PK**), required values (**NN**), uniqueness (**UQ**) and auto-increment (**AI**).

To link two columns, choose **Link** in the **Foreign Key** column. Pick a table and **any target column**, even one without a key. Choose **Confirm**, then **Save changes**. Each source column can have one outgoing link.

![Edit table showing the orders columns, constraints, comments, tags and customer reference](screenshots/table-editor.png)

## Relationships

Hover over a line to highlight its columns. Click it to edit the relationship. Change either menu or type the operator directly between the two names, just as you would in **Schema**.

![Edit relationship showing both Auto values and the editable *--1 operator between columns](screenshots/relationship-editor.png)

Read `orders.customer_id *--1 customers.id` from either end. A customer can have **zero or more orders** (`*`). Each order must have **exactly one customer** (`1`). The referencing column comes first in the text, even when its card is on the right of the canvas.

**Simple** shows the maximum at each end. **Min–Max** and **Crow’s Foot** also show whether a match is required. For example, `*--1` and `*--0` both look like `n:1` in Simple. Only the second allows an order without a customer.

| Simple | Possible operators |
| --- | --- |
| `1:1` | `0--0`, `0--1`, `1--0`, `1--1` |
| `1:n` | `0--*`, `0--+`, `1--*`, `1--+` |
| `n:1` | `*--0`, `*--1`, `+--0`, `+--1` |
| `n:m` | `*--*`, `*--+`, `+--*`, `+--+` |

`0` means zero or one (`0..1`), `1` exactly one (`1..1`), `*` zero or more (`0..N`) and `+` one or more (`1..N`). For example, `0--0` means an optional match on both sides.

### Warnings and errors

Try changing `*--1` to `0--1` in **Checkout**. The diagram now says a customer can have at most one order, but `orders.customer_id` allows duplicates. Open the warning and choose **Fix** to restore `*--1`.

![Warning about a non-unique foreign key with a suggested replacement and Fix and Ignore actions](screenshots/warnings.png)

- **Warnings** let you keep working. If the target column lacks its own primary key or unique constraint, the link stays in the diagram and JSON. SQL export comments out that foreign key. This also applies to a single member of a composite primary key.
- **Ignore** acknowledges a warning. **Restore** brings it back. JSON carries these choices across devices. Changing the link or relevant constraints triggers a fresh check.
- **Errors** such as missing columns and duplicate links keep the last valid diagram on screen. Select a diagnostic to jump to its line.

## Schema language

Open **Schema** in an empty project and paste this example. Valid changes update the diagram automatically. Click a table block to centre its card, or a relationship line to see the two connected tables. Navigation respects the active layout and filters.

```text
Table customers {
  color: #3874da
  id bigint pk
  email varchar(255) unique
  region varchar(40)
}

Table orders {
  color: #0e9488
  id bigint pk
  customer_id bigint
  "Order date" date
  total numeric(12,2)
}

Relations {
  orders.customer_id *--1 customers.id
}

Layout "All tables" {
  customers 0 0
  orders 410 0
}
```

![Two tables generated from the example with the relationship shown in Min–Max notation](screenshots/relationship-dsl.png)

### Names with spaces

Enter the name as written in the table form. In the DSL, quote each table or column name containing spaces, punctuation or non-Latin characters separately. Double a literal quote inside a name, as in `"Order ""reference"""`.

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

<details>
<summary>Table, column and layout settings</summary>

| Where | Syntax | Purpose |
| --- | --- | --- |
| Table | `comment: "Order header"`, `color: #6366f1`, `tags: ["sales"]` | Describe and group a table and set its header colour. |
| Table | `type: transaction` | Choose a role from `master`, `transaction`, `reference`, `link`, `dimension` or `fact`. |
| Column | `id bigint pk`, `email text unique` | Declare a primary key or a unique value. Write one column per line. |
| Column | `note text null comment "Delivery instructions"` | Allow missing values and document the field. |
| Layout | `orders 410 0` | Place a card at `x y`. `"All tables"` holds the overview positions. |
| Named layout | `view compact`, `locked: true`, `comment: "Order lookup"` | Set the detail level, lock positions or describe the view. Put each setting on its own line. |

</details>

## Layouts

A layout stores its own set of tables, positions and detail level. Editing a column updates every layout that shows it. **Delete from layout** keeps the table in the schema. Deleting it from **All tables** removes it everywhere.

1. Select the tables you need and choose **Create layout**. Use **Add to layout** to extend an existing view.
2. Inside a named layout, select one card and choose **Add table**. Direct neighbours appear first. Shift-click to pick several tables.
3. Choose **Organize** to group connected tables. Lock the layout when you're happy with the positions.

![Adding shipments and payments from the list of tables directly connected to orders](screenshots/add-related-tables.png)

<details>
<summary>Working with a large schema</summary>

**Organize** uses **Force-directed** by default. Its menu also offers **By dependencies**, **By table type** and **Around table**. Select one card to use it as the centre.

Use **Groups** to filter by tag and **Types** to filter by table role. Switch between **Extended** for inline comments, **Full** for all columns, **Compact** for primary and foreign keys, and **Collapsed** for headers alone.

![The 70 tables of the Extra Large marketplace in Compact view after automatic arrangement](screenshots/extra-large-organize.png)

</details>

## Files and storage

| Format | Import | Export | What it contains |
| --- | :---: | :---: | --- |
| [TraVis DB JSON](examples/order-tracking.json) | Yes | Yes | Tables, relationships, groups, layout positions and acknowledged warnings. |
| SQL (`.sql`) | Yes | Yes | Common PostgreSQL and MySQL table definitions, including foreign keys in `CREATE TABLE` and `ALTER TABLE`. Export generates PostgreSQL DDL. |
| Prisma (`.prisma`), TypeORM (`.ts`), Django and SQLAlchemy (`.py`) | Yes | — | Table definitions and relationships from model files. |
| [draw.io](examples/order-tracking.drawio) | — | Yes | An editable overview plus a separate page for each named layout. |

File imports run in a separate worker. You can cancel a slow import without closing your current diagram. TraVis DB imposes no file size limit or import timeout. Above 1,000 tables, 30,000 columns or 10,000 relationships, the editor warns that rendering and layout may slow down. You can still open and export the schema. Available browser memory and storage vary by device. Include referenced tables and columns when importing a subset.

**File → Export → SQL** shows the generated PostgreSQL script before you choose a destination. Review it before running it in a database. The exporter checks column type declarations, including quoted names, schema-qualified types and arrays. If a declaration is unsupported, edit the column before exporting.

**File → Export → draw.io** keeps header colours and includes every column, even for compact layouts. The exporter moves overlapping tables down on the page without changing their saved positions. Here is the **Shipping** page from the example.

![Shipping page in draw.io with coloured headers for orders, shipments and warehouses](screenshots/drawio-export.png)

<details>
<summary>Inside a TraVis DB JSON file</summary>

The [example project](examples/order-tracking.json) shows how the parts fit together.

| Field | Contents |
| --- | --- |
| `Tables` | Table and column definitions, constraints, comments and header colours. |
| `Relations` | One string per relationship. |
| `Layouts` | The overview followed by named layouts. Each layout's `positions` keys identify its tables. |
| `Groups` | Tags, colours and the tables carrying each tag. |
| `IgnoredWarnings` | Optional acknowledgements tied to a specific relationship, rule and constraints. Copying the DSL alone omits these. |

</details>

### Working in two windows

Open a second tab or window for another schema. Each tab autosaves its own draft and restores its active layout when you reload. Duplicating a tab gives you an independent copy. **File → Close schema** clears only the current draft. Use **Recover a draft** on the start screen to reopen a previous session when several drafts are available.

**Recent projects**, theme and notation are shared within a browser profile. If another window saves or deletes the same named project, **Save** offers to keep your version as a separate copy.

**Keep a JSON backup** before clearing browser data or switching devices. **Save** can update an open JSON file. When the browser gives TraVis DB direct access to an SQL or ORM file, **Save** downloads a JSON copy and leaves the input intact. Without a file handle, **Save** stores the project in the browser. Use **Save as JSON** to choose a separate file.

## Shortcuts

| Action | Gesture |
| --- | --- |
| Highlight direct neighbours | Click a table |
| Toggle a table in the selection | Cmd/Ctrl-click |
| Select a table and all its direct neighbours | Shift-click |
| Include only neighbours with no other visible partner | Option/Alt-click |
| Select and move a group | Drag from empty space, then drag a selected card |
| Clear the selection | Click empty space or press Esc |
| Pan or zoom | Right-drag or scroll to pan, pinch or use + and − to zoom |
| Find in **Schema** | Cmd/Ctrl + F, then ↑ or ↓ and Enter. Esc closes search. |
| Save the project | Cmd/Ctrl + S |
| Save a JSON copy | Cmd/Ctrl + Shift + S |

## Run locally

Use Node.js 22 or later with npm.

```sh
git clone https://github.com/uplay1007/travis.git travis-db
cd travis-db
npm ci
npm run dev
```

Open the address printed by Vite. Keep the development server local.

### Checks before merge

Pull requests into `master` must pass **TraVis checks**. The workflow uses Node.js 24 and runs these commands in order.

```sh
npm ci --ignore-scripts --no-audit
npm audit --audit-level=high
npm test
npm run build -- --base=./
npm run test:browser
```

The audit blocks high and critical advisories. Tests cover parsers, validation, exports and the examples in this guide. The build checks TypeScript and license notices. Browser tests use an installed Google Chrome and the production files in `dist/` to check saves, SQL previews and import cancellation. Only builds from `master` can publish GitHub Pages.

<details>
<summary>How the editor is built</summary>

TraVis DB uses React, TypeScript and Vite. CodeMirror powers the [schema language](src/utils/schemaDSL.ts). [schemaToFlow.ts](src/diagram/schemaToFlow.ts) converts the model into React Flow nodes and edges. The [layout modules](src/diagram/layout) calculate positions with ELK. The [edge modules](src/diagram/edges) choose connection points, route lines around cards and render them as SVG.

</details>

## License

TraVis DB is an independent project by [Ilya Levashov](https://github.com/uplay1007). It is not affiliated with or endorsed by Travis CI.

The [TraVis DB license](LICENSE) allows free personal and internal business use. You keep your rights to your own schemas and exports. Modifying, distributing or reselling the editor, or running a hosted copy for others, requires written permission.

Open **Licenses** on the start screen or choose **File → Licenses** in the editor for the full terms, third-party notices and links to the corresponding source code. See [Third-party notices](THIRD_PARTY_NOTICES.md) for the component versions and build checks.
