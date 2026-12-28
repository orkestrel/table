# @orkestrel/table

> The environment-agnostic tabular document: a `GridSchema` declaring the columns, a `Grid`
> holding the rows given against it, and one lens of sort, filter, and page deciding which of them
> the view shows.

Open a grid with the `createGrid` function, seed or add its rows through `grid.rows`, and read
`grid.view` for the rows to draw. Every row carries its own identity in a column the schema names,
so a pick survives a re-sort, and budgets bound what one schema may retain, so a document that
arrives from a wire costs a known maximum before anything decides to trust it. Built on
`@orkestrel/contract` and `@orkestrel/emitter`, and part of the `@orkestrel` line.

## Install

```sh
npm install @orkestrel/table
```

## Requirements

- Node.js >= 22.18
- Host-independent: no `node:*`, no DOM. Ships dual ESM+CJS builds.

## Usage

```ts
import { createGrid } from '@orkestrel/table'

const grid = createGrid(
	{
		label: 'People',
		key: 'id',
		columns: [
			{ cell: 'text', key: 'id', label: 'Reference' },
			{ cell: 'text', key: 'name', label: 'Name' },
			{ cell: 'number', key: 'age', label: 'Age' },
			{
				cell: 'choice',
				key: 'status',
				label: 'Status',
				choices: [
					{ value: 'draft', label: 'Draft' },
					{ value: 'live', label: 'Live' },
				],
			},
		],
	},
	{
		rows: [
			{ id: '1', name: 'Ada', age: 36, status: 'live' },
			{ id: '2', name: 'Grace', age: 45, status: 'draft' },
			{ id: '3', name: 'Alan', age: 41, status: 'live' },
		],
		limit: 2,
		on: { select: (keys) => console.log(keys.size, 'picked') },
	},
)

grid.filter.set({ column: 'status', operator: 'equals', value: 'live' })
grid.sort.set({ column: 'age', direction: 'descending' })

grid.count // 2 — the rows the filter admits
grid.view.map((row) => row.name) // ['Alan', 'Ada']

grid.selection.toggle('1')
grid.selection.keys.has('1') // true — a key, so it survives the next sort
```

## Guide

The `@orkestrel/table/browser` entry binds native rows, sort buttons, page selection, visible-row
expansion, pager controls, and filter fields to the core document. Use `data-table-limit`,
`data-table-move="previous|next"`, `output[data-table-range]`, and `data-table-filter="COLUMN"` on a
text field, where `COLUMN` is a column name, inside a dedicated binding scope.
Use `data-table-expand="page"` for a fixed-label page expansion button. The `describe.range` and
`describe.sort` options customize range and sort-priority wording; see the
[native binding guide](./guides/table.md#native-binding) for markup and lifecycle behavior.

See [guides/table.md](./guides/table.md) for the documented surface — the column cells and what
each one fixes, the required identity column and the refusals built on it, the lens of sort, filter,
and page and the order it applies in, the events and when each one stays silent, the serialize/parse
wire boundary and what never crosses it, the budgets that bound a schema, and the concept inventory
of what this package leaves to the layer above.

## Package

Published through the `exports` field in `package.json`: `.` is the host-independent core with
ESM and CJS builds, and `./browser` is the native DOM binding with an ESM build. Both carry declarations.

## Development

```sh
npm install
npm test
```

## License

MIT © [Orkestrel](https://github.com/orkestrel) — see [LICENSE](./LICENSE).
