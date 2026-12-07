# TraVis

[Open TraVis in your browser](https://uplay1007.github.io/travis/)

TraVis is a browser-based editor for relational database schemas. It supports designing a model from scratch and inspecting an existing schema before changing it or writing queries. The diagram shows each table's columns and keys, with lines representing foreign-key relationships.

![TraVis canvas showing seven tables in an order fulfillment schema](screenshots/canvas.png)

## Run locally

Use Node.js 22 or later with npm.

```sh
git clone https://github.com/uplay1007/travis.git
cd travis
npm ci
npm run dev
```

Open the local address printed by Vite. Run `npm run build` to type-check the project and generate the static site in `dist/`.

## Start a project

Choose **Create a schema** to start with an empty canvas, then use **New Table** to define the first table. Choose **Open a schema** to browse for a file or drop it onto the card. TraVis arranges the imported tables automatically when the file has no saved positions.

To try the editor with a populated schema, choose **Library**, **School**, **Online store**, or **Extra Large**. Extra Large models a marketplace with 70 tables, 97 foreign keys and 10 named layouts covering areas such as inventory, support and loyalty.

![Start screen with four example schemas, from Library to the 70-table Extra Large marketplace](screenshots/start-screen.png)

## Explore and edit a schema

Click a table to highlight its direct foreign-key neighbours. Hover over a relationship to see the two columns that participate in it. Drag cards to adjust their positions, or click **Organize** to arrange the visible tables by dependency. On large diagrams, tall columns can wrap to fit the proportions of the canvas. The arrow beside **Organize** also offers arrangements around a chosen table or by table type.

![Extra Large marketplace after Organize, with all 70 tables visible on the canvas](screenshots/extra-large-organize.png)

Choose **Extended** to read column comments, **Full** to see every column, **Compact** to show primary and foreign keys, or **Collapsed** to work at the table level. **Groups** and **Types** filter the canvas by tag and table role. A named layout can show a subset of the schema and keep its own positions and detail level. For example, a fulfillment layout can include orders, shipments and warehouses while the full model stays available under **All tables**.

To expand a named layout, select one table and click **Add table**. Direct foreign-key neighbours appear first under **Related to**. Search covers both the related and remaining tables.

![Add tables dialog showing four tables related to products above the Other tables section](screenshots/add-related-tables.png)

Use the table form to edit columns, keys and relationships. The **Schema** button opens a text editor alongside the canvas. It uses a schema DSL with separate blocks for tables, relationships and layout positions. Valid edits update the diagram. The editor marks errors while the canvas continues to show the last valid model.

![TraVis split view with the schema language editor and an order fulfillment layout](screenshots/schema-editor.png)

<details>
<summary>Example schema in the DSL</summary>

Paste this into **Schema** in a new project to create two tables and a foreign key from `orders.customer_id` to `customers.id`.

```text
Table customers {
  id bigint pk
  email varchar(255) unique
}

Table orders {
  id bigint pk
  customer_id bigint
  total numeric(12,2)
}

Relations {
  orders.customer_id > customers.id
}
```

</details>

## File formats

- **SQL (`.sql`)** imports common PostgreSQL and MySQL table definitions. It reads foreign keys declared in `CREATE TABLE` or added with `ALTER TABLE`. SQL export generates PostgreSQL-oriented DDL from the schema model.
- **TraVis JSON (`.json`)** supports import and export. It carries table definitions, relationships, groups and saved layouts.
- **Prisma (`.prisma`), TypeORM (`.ts`), Django and SQLAlchemy (`.py`)** support import from model files.
- **draw.io (`.drawio`)** exports an editable diagram. The file contains an overview page and one page per named layout.

## Local storage

TraVis restores the current session from browser storage. **Save** adds or updates a named entry under **Recent projects** in the same browser. Export the project as TraVis JSON to keep a file copy or move it to another browser.

## Implementation

The application is built with React, TypeScript and Vite. React Flow renders the canvas, ELK calculates automatic table positions, and CodeMirror provides the DSL editor. Parsing, editing and export run in the browser.

Schema conversion starts in [schemaToFlow.ts](src/diagram/schemaToFlow.ts). The [layout modules](src/diagram/layout) calculate table positions. The [edge modules](src/diagram/edges) choose connection points, route lines around cards and render them as SVG.

## Author and credits

TraVis was created and is maintained by [Ilya Levashov](https://github.com/uplay1007). [drawDB](https://github.com/drawdb-io/drawdb) was an inspiration for the schema editor.

The theme switch is adapted from work by Madflows on Uiverse. See the [third-party notices](THIRD_PARTY_NOTICES.md).
