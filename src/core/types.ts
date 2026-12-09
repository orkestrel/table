import type { JSONRecord } from '@orkestrel/contract'
import type { EmitterErrorHandler, EmitterHooks, EmitterInterface } from '@orkestrel/emitter'

/**
 * Represents a row's identity — a `string`, carried in the cell the schema's `key` names.
 *
 * @remarks
 * The identity must be non-empty. A column's own identifier is a plain `string`; this names a row.
 * Selection and expansion hold these keys and nothing else, so a row keeps its selection through a
 * re-sort.
 *
 * @example
 * ```ts
 * const key: GridKey = '7'
 * ```
 */
export type GridKey = string

/**
 * Represents every value a cell can hold — a `string`, a `number`, or a `boolean`.
 *
 * @remarks
 * The variant follows the column: `text` and `choice` hold a `string`, `number` holds a `number`,
 * and `flag` holds a `boolean`. A cell nobody has filled has no key in its row, so absence is
 * `undefined` and never `null` or an empty string.
 */
export type GridCell = string | number | boolean

/**
 * Represents one row, keyed by column. A column nobody has filled has no key here.
 *
 * @remarks
 * A row carries no key the schema does not declare, and the grid clones and freezes it at
 * admission, so nothing a caller holds afterwards can move a stored row.
 *
 * @example
 * ```ts
 * const row: GridRow = { id: '7', name: 'Ada', age: 36, active: true }
 * ```
 */
export type GridRow = Readonly<Record<string, GridCell>>

/**
 * Names what a column's cells hold — the discriminant that fixes the column's options, its
 * comparison, and the filters that apply to it.
 *
 * @remarks
 * Every {@link GridColumn} variant is discriminated by it, so narrowing on the member reaches
 * that variant's own options.
 *
 * A date, a time, and a timestamp are `text` holding a canonically spelled ISO string. Lexical
 * order is chronological only when a column uses one offset, one precision, and normalized
 * midnight spelling such as `00:00:00Z` instead of `24:00:00Z`. There is no temporal cell.
 *
 * @example
 * ```ts
 * const cell: ColumnCell = 'choice'
 * ```
 */
export type ColumnCell = 'text' | 'number' | 'flag' | 'choice'

/**
 * Represents one value a `choice` column offers — `value` is stored, `label` is read, and `help`
 * explains.
 *
 * @remarks
 * The order a column declares its choices in is the order that column sorts by, which is what
 * lets a status column sort draft before live before archived rather than alphabetically.
 */
export interface ColumnChoice {
	readonly value: string
	readonly label: string
	readonly help?: string
}

/**
 * Describes what every column carries, whatever its cells hold — the name a row's cell uses, the
 * text a reader sees, whether a host draws the column, and the metadata a host attaches to it.
 *
 * @remarks
 * `key` names the column, and it is the name a row uses for that column's cell. `label` is the
 * heading a reader sees and `help` explains the column.
 *
 * `hidden` declares the column out of the presentation. It is still sorted, still filtered, and
 * still serialized, because hiding is what a host draws rather than what the grid holds.
 *
 * There is no `sortable` and no `filterable`. Every declared column sorts and filters; whether a
 * heading offers either is the host's decision.
 *
 * `meta` is a bounded JSON carrier for whatever the schema declines to model. The grid never
 * reads it, no comparison sees it, and it round-trips verbatim. This package defines no key in
 * it, so every key belongs to the host: an alignment, a format, a pixel width.
 */
export interface ColumnBase {
	readonly key: string
	readonly label?: string
	readonly help?: string
	readonly hidden?: boolean
	readonly meta?: JSONRecord
}

/**
 * Represents a column of text, compared lexically. Carries a date, a time, and a timestamp as ISO
 * strings.
 */
export interface TextColumn extends ColumnBase {
	readonly cell: 'text'
}

/** Represents a column of numbers, compared by magnitude. */
export interface NumberColumn extends ColumnBase {
	readonly cell: 'number'
}

/** Represents a column of yes-or-no answers, compared false before true. */
export interface FlagColumn extends ColumnBase {
	readonly cell: 'flag'
}

/**
 * Represents a column drawn from a declared list, compared by the order that list declares. It
 * requires `choices`.
 *
 * @remarks
 * A cell holding a value the list does not offer is refused at admission.
 */
export interface ChoiceColumn extends ColumnBase {
	readonly cell: 'choice'
	readonly choices: readonly ColumnChoice[]
}

/**
 * Represents any column a schema can declare — the union discriminated on `cell`.
 *
 * @remarks
 * Narrowing on `cell` reaches each variant's own members.
 *
 * @example
 * ```ts
 * function choices(column: GridColumn): readonly ColumnChoice[] {
 * 	return column.cell === 'choice' ? column.choices : []
 * }
 * ```
 */
export type GridColumn = TextColumn | NumberColumn | FlagColumn | ChoiceColumn

/**
 * Holds everything a grid declares about itself — how the grid is described, which column
 * carries row identity, and the columns it declares, in the order it declares them.
 *
 * @remarks
 * The schema is data. It carries no function, so all of it crosses a wire and nothing is dropped
 * on the way.
 *
 * `columns` is the schema's column list, and the order it declares is the order a host presents.
 * `key` names the column whose cells carry row identity; it is required, it must name a declared
 * column, and the grid refuses a row whose cell there is missing, empty, or not a string. There
 * is no default column, no positional fallback, and no key generation: an index is a position,
 * and a position is not an identity.
 *
 * `name`, `label`, and `help` describe the grid itself.
 *
 * @example
 * ```ts
 * const schema: GridSchema = {
 * 	label: 'People',
 * 	key: 'id',
 * 	columns: [
 * 		{ cell: 'text', key: 'id', label: 'Reference' },
 * 		{ cell: 'text', key: 'name', label: 'Name' },
 * 		{ cell: 'number', key: 'age', label: 'Age' },
 * 	],
 * }
 * ```
 */
export interface GridSchema {
	readonly name?: string
	readonly label?: string
	readonly help?: string
	readonly key: string
	readonly columns: readonly GridColumn[]
}

/**
 * Represents one entry of a lens list — the `column` it names. A sort term and a filter each hold
 * one, which is why the two share a list engine.
 *
 * @remarks
 * A grid holds at most one sort term and at most one filter per column, so `column` is what
 * places an entry in either list. {@link mergeTerms}, {@link removeTerms}, and
 * {@link matchesTerms} work over this shape alone, so each list keeps its own operands.
 */
export interface GridTerm {
	readonly column: string
}

/**
 * Names which way a column sorts. A column nobody has sorted carries no term at all.
 *
 * @remarks
 * No member of this union stands for unsorted; that state is the missing {@link GridOrder}.
 */
export type GridDirection = 'ascending' | 'descending'

/**
 * Represents one column's place in the sort — the `column` and its `direction`. The list is read
 * left to right.
 *
 * @remarks
 * The first term decides, and each later term breaks the tie the terms before it left. Rows no
 * term separates keep the order the grid holds them in.
 *
 * @example
 * ```ts
 * const order: GridOrder = { column: 'age', direction: 'descending' }
 * ```
 */
export interface GridOrder {
	readonly column: string
	readonly direction: GridDirection
}

/**
 * Names how a filter tests a cell — the operator each filter carries.
 *
 * @remarks
 * `contains` looks for text inside a `text` or `choice` cell. `between` accepts a cell inside a
 * pair of bounds, comparing the way the column compares. `equals` accepts a cell holding exactly
 * one value, which is what a `flag` or a `choice` asks for.
 *
 * A column needing anything else takes a {@link CellMatcher} through
 * {@link GridOptions.matchers}, so the operator set stays small and the schema stays data.
 */
export type FilterOperator = 'contains' | 'between' | 'equals'

/** Keeps the rows whose cell holds this `text` somewhere inside it. */
export interface ContainsFilter {
	readonly column: string
	readonly operator: 'contains'
	readonly text: string
}

/**
 * Keeps the rows whose cell falls between `minimum` and `maximum`, both included, compared the
 * way the column compares.
 *
 * @remarks
 * A `text` column holding ISO strings therefore takes a pair of ISO strings and reads as a date
 * range.
 */
export interface BetweenFilter {
	readonly column: string
	readonly operator: 'between'
	readonly minimum: string | number
	readonly maximum: string | number
}

/** Keeps the rows whose cell holds exactly this `value`. */
export interface EqualsFilter {
	readonly column: string
	readonly operator: 'equals'
	readonly value: GridCell
}

/**
 * Represents any filter a grid can hold — the union discriminated on `operator`.
 *
 * @remarks
 * Each operator carries only the operands it uses, so a `between` missing a bound cannot be
 * written down.
 *
 * A grid holds at most one filter per column and keeps every row all of them accept. There is no
 * either-or composition in this version.
 *
 * @example
 * ```ts
 * const filter: GridFilter = { column: 'age', operator: 'between', minimum: 30, maximum: 40 }
 * ```
 */
export type GridFilter = ContainsFilter | BetweenFilter | EqualsFilter

/**
 * Compares two cells of one column, replacing what its `cell` fixes. Always describes ascending
 * order; direction is applied afterwards.
 *
 * @remarks
 * The replacement covers that column alone, and it receives `undefined` for a row carrying no
 * cell there. Sorting reads the result the way `Array.prototype.sort` does and applies
 * {@link GridDirection} to it.
 *
 * @param left - The first row's cell, or `undefined` when it carries none.
 * @param right - The second row's cell, or `undefined` when it carries none.
 * @returns A negative number when `left` sorts first, a positive number when `right` does, and
 *   zero when neither does.
 * @example
 * ```ts
 * const natural: CellComparator = (left, right) => String(left).localeCompare(String(right))
 * ```
 */
export type CellComparator = (left: GridCell | undefined, right: GridCell | undefined) => number

/**
 * Tests one column's cell against a filter, replacing what its `cell` fixes. Receives every
 * filter the grid holds against that column.
 *
 * @remarks
 * The replacement covers that column alone, and it receives `undefined` for a row carrying no
 * cell there.
 *
 * @param cell - The row's cell, or `undefined` when it carries none.
 * @param filter - The filter the grid is applying.
 * @returns True if the filter accepts the cell; false otherwise.
 * @example
 * ```ts
 * const loose: CellMatcher = (cell, filter) =>
 * 	filter.operator === 'contains' && String(cell).toLowerCase().includes(filter.text.toLowerCase())
 * ```
 */
export type CellMatcher = (cell: GridCell | undefined, filter: GridFilter) => boolean

/**
 * Names the reason a {@link GridError} carries — the machine-readable code a `catch` branches on.
 *
 * @remarks
 * `SCHEMA` rejects a malformed schema, including a `key` naming no declared column. `COLUMN`
 * names a column the schema does not declare. `KEY` reports a row identity that is missing,
 * unusable, or already taken. `CELL` reports a value the column's cell cannot hold. `DESTROYED`
 * refuses a write to a grid that has been torn down.
 */
export type GridErrorCode = 'SCHEMA' | 'COLUMN' | 'KEY' | 'CELL' | 'DESTROYED'

/**
 * Lists everything a grid announces, mapping each event to the payload its listeners receive.
 *
 * @remarks
 * Every event fires after the state it reports is committed, and only when something actually
 * moved: a write that changes nothing announces nothing.
 *
 * `write` and `remove` carry one key and fire once per row, in the order the grid wrote or
 * removed them. A listener that wants the row reads it back.
 *
 * `sort` and `filter` carry the whole axis as it stands, and `select` and `expand` carry the
 * whole key set. Each payload is owned by the listener, so nothing it holds moves underneath it.
 *
 * `paginate` carries the page the grid shows, and fires whenever the paged window moves,
 * including a clamp and a change of page size.
 *
 * `clear` is a signal, and it is the whole announcement of that reset: a clear emits no `remove`,
 * no `select`, and no `paginate` beside it.
 */
export type GridEventMap = {
	readonly write: readonly [key: GridKey]
	readonly remove: readonly [key: GridKey]
	readonly sort: readonly [orders: readonly GridOrder[]]
	readonly filter: readonly [filters: readonly GridFilter[]]
	readonly select: readonly [keys: ReadonlySet<GridKey>]
	readonly expand: readonly [keys: ReadonlySet<GridKey>]
	readonly paginate: readonly [page: number]
	readonly clear: readonly []
}

/**
 * Describes how to open a grid — the listeners wired at construction and where a throw from one
 * goes, the rows seeded into it, the per-column comparison and test replacements, and the page
 * size.
 *
 * @remarks
 * `on` wires listeners at construction and `error` receives any throw from one of them.
 *
 * `rows` seeds the rows. Seeding announces nothing, so a grid opens quietly and every later
 * write is heard.
 *
 * `comparators` and `matchers` are keyed by column key. Each entry replaces, for that column
 * alone, the comparison or the test the column's {@link ColumnCell} fixes. They are the reason no
 * function belongs in the schema: behavior is supplied where the grid is opened, and the schema
 * stays data that crosses a wire whole.
 *
 * `limit` is how many rows a page holds. Leave it out and the grid is not paged.
 *
 * @example
 * ```ts
 * const options: GridOptions = {
 * 	rows: [{ id: '7', name: 'Ada', age: 36 }],
 * 	limit: 25,
 * 	on: { select: (keys) => highlight(keys) },
 * }
 * ```
 */
export interface GridOptions {
	readonly on?: EmitterHooks<GridEventMap>
	readonly error?: EmitterErrorHandler
	readonly rows?: readonly GridRow[]
	readonly comparators?: Readonly<Record<string, CellComparator>>
	readonly matchers?: Readonly<Record<string, CellMatcher>>
	readonly limit?: number
}

/** Configures a `KeyManager` class instance over one grid axis key store and event channel. */
export interface KeyManagerOptions {
	/** Receives the configured axis event after the held key set changes. */
	readonly emitter: EmitterInterface<GridEventMap>
	/** Names the grid event emitted after the held key set moves. */
	readonly event: 'select' | 'expand'
	/** Enforces the owning grid lifecycle check before every mutating call. */
	readonly gate: () => void
	/** Reads every row key the grid holds for membership validation. */
	readonly keys: () => readonly GridKey[]
	/** Reads the held key set from the backing store. */
	readonly read: () => ReadonlySet<GridKey>
	/** Commits the next held key set to the backing store. */
	readonly write: (keys: ReadonlySet<GridKey>) => void
}

/**
 * Manages the key set one grid axis holds, and announces moves on its configured event.
 */
export interface KeyManagerInterface {
	/** Holds an owned copy of the keys held on this axis. */
	readonly keys: ReadonlySet<GridKey>
	/**
	 * Applies one atomic 0/1/N membership change, announcing it only when the set moves.
	 *
	 * @param input - Every known key when set to the `undefined` value, one key, or a key list.
	 * @param include - Decides the next membership from each key's membership at that step.
	 * @returns The `undefined` value when the `input` argument is the `undefined` value, the
	 *   `false` value when any requested key names no row the grid holds, and the `true` value
	 *   otherwise.
	 *
	 * @example
	 * ```ts
	 * import type { GridEventMap, GridKey } from '@orkestrel/table'
	 * import { createEmitter } from '@orkestrel/emitter'
	 * import { KeyManager } from '@orkestrel/table'
	 *
	 * const state: { held: ReadonlySet<GridKey> } = { held: new Set() }
	 * const manager = new KeyManager({
	 * 	emitter: createEmitter<GridEventMap>(),
	 * 	event: 'select',
	 * 	gate: () => undefined,
	 * 	keys: () => ['1'],
	 * 	read: () => state.held,
	 * 	write: (next) => {
	 * 		state.held = next
	 * 	},
	 * })
	 * manager.change('1', () => true) // true
	 * ```
	 */
	change(
		input: GridKey | readonly GridKey[] | undefined,
		include: (included: boolean) => boolean,
	): boolean | undefined
}

/** Configures an `ExpansionManager` class instance over one grid expansion store. */
export interface ExpansionManagerOptions {
	/** Receives `expand` announcements after the expanded key set changes. */
	readonly emitter: EmitterInterface<GridEventMap>
	/** Enforces the owning grid lifecycle check before every mutating call. */
	readonly gate: () => void
	/** Reads every row key the grid holds for membership validation. */
	readonly keys: () => readonly GridKey[]
	/** Reads the expanded key set from the backing store. */
	readonly read: () => ReadonlySet<GridKey>
	/** Commits the next expanded key set to the backing store. */
	readonly write: (keys: ReadonlySet<GridKey>) => void
}

/** Configures a `SelectionManager` class instance over one grid selection store. */
export interface SelectionManagerOptions {
	/** Receives `select` announcements after the selected key set changes. */
	readonly emitter: EmitterInterface<GridEventMap>
	/** Enforces the owning grid lifecycle check before every mutating call. */
	readonly gate: () => void
	/** Reads every row key the grid holds for membership validation. */
	readonly keys: () => readonly GridKey[]
	/** Reads the selected key set from the backing store. */
	readonly read: () => ReadonlySet<GridKey>
	/** Commits the next selected key set to the backing store. */
	readonly write: (keys: ReadonlySet<GridKey>) => void
}

/** Configures a `SortManager` class instance over one grid sort-term store. */
export interface SortManagerOptions {
	/** Supplies the grid schema that defines sortable columns; cloned and audited on construction. */
	readonly schema: GridSchema
	/** Receives `sort` announcements after the ordered terms change. */
	readonly emitter: EmitterInterface<GridEventMap>
	/** Enforces the owning grid lifecycle check before every mutating call. */
	readonly gate: () => void
	/** Reads the ordered sort terms from the backing store. */
	readonly read: () => readonly GridOrder[]
	/** Commits the next ordered sort terms to the backing store. */
	readonly write: (orders: readonly GridOrder[]) => void
}

/** Configures a `FilterManager` class instance over one grid filter store. */
export interface FilterManagerOptions {
	/** Supplies the grid schema that defines filterable columns; cloned and audited on construction. */
	readonly schema: GridSchema
	/** Receives `filter` event and `paginate` event announcements after active filters change. */
	readonly emitter: EmitterInterface<GridEventMap>
	/** Enforces the owning grid lifecycle check before every mutating call. */
	readonly gate: () => void
	/** Reads the active filters from the backing store. */
	readonly read: () => readonly GridFilter[]
	/** Commits the next active filters to the backing store. */
	readonly write: (filters: readonly GridFilter[]) => void
	/** Clamps the active page after a filter commit and returns the new page when it moved. */
	readonly clamp: () => number | undefined
}

/** Configures a `RowManager` class instance over one grid row store. */
export interface RowManagerOptions {
	/** Supplies the grid schema that validates row keys and cells; cloned and audited on construction. */
	readonly schema: GridSchema
	/** Receives `write` event and `remove` event announcements after rows change. */
	readonly emitter: EmitterInterface<GridEventMap>
	/** Enforces the owning grid lifecycle check before every mutating call. */
	readonly gate: () => void
	/** Reads the stored rows in grid order from the backing store. */
	readonly read: () => readonly GridRow[]
	/** Commits the next frozen row array to the backing store. */
	readonly write: (rows: readonly GridRow[]) => void
	/** Reconciles dependent grid stores for removed keys and invokes the row announcements in order. */
	readonly settle: (removed: readonly GridKey[], announce: () => void) => void
	/** Seeds initial rows without announcements; defaults to an empty list. */
	readonly rows?: readonly GridRow[]
}

/** Configures a `PaginationManager` class instance over one grid page and page-size store. */
export interface PaginationManagerOptions {
	/** Receives `paginate` announcements after the active page or page size changes. */
	readonly emitter: EmitterInterface<GridEventMap>
	/** Enforces the owning grid lifecycle check before every mutating call. */
	readonly gate: () => void
	/** Reads the total filtered row count used for page-count arithmetic. */
	readonly total: () => number
	/** Reads the filtered and sorted row keys for key-to-page lookup. */
	readonly keys: () => readonly GridKey[]
	/** Groups the read and write boundaries for the active one-based page number. */
	readonly page: {
		/** Reads the active one-based page number from the backing store. */
		readonly read: () => number
		/** Commits the next one-based page number to the backing store. */
		readonly write: (page: number) => void
	}
	/** Groups the read and write boundaries for the optional page size. */
	readonly limit: {
		/** Reads the active page size, or the `undefined` value when pagination is unbounded. */
		readonly read: () => number | undefined
		/** Commits the next normalized page size, or the `undefined` value to disable paging. */
		readonly write: (limit: number | undefined) => void
	}
}

/**
 * Manages the rows a grid holds, in the order it holds them.
 *
 * @remarks
 * This order is the grid's own, and it is what the view shows when no sort term separates two
 * rows. Sorting reads it and never rewrites it.
 *
 * @example
 * ```ts
 * grid.rows.add({ id: '7', name: 'Ada', age: 36 })
 * grid.rows.update({ id: '7', age: 37 })
 * ```
 */
export interface RowManagerInterface {
	/**
	 * Finds one row by key; `undefined` when the grid holds no such key.
	 *
	 * @param key - The row's key.
	 * @returns The row, or `undefined` when the grid holds no such key.
	 */
	row(key: GridKey): GridRow | undefined
	/**
	 * Reads every row the grid holds, in its own order — unfiltered, unsorted, and unpaged.
	 *
	 * @returns The rows, in the order the grid holds them.
	 */
	rows(): readonly GridRow[]
	/**
	 * Takes in one row or several, appending them in the order given. Every row is checked before
	 * any is admitted.
	 *
	 * @param rows - The rows to admit.
	 * @throws A {@link GridError} coded `KEY` when a row's key is missing, unusable, already
	 *   taken, or repeated inside the batch, and `CELL` when a cell is one its column cannot hold.
	 *   Every row is checked before any is admitted, so one refusal admits none of them.
	 */
	add(rows: readonly GridRow[]): void
	/**
	 * Takes in one row, appending it.
	 *
	 * @param row - The row to admit.
	 * @throws A {@link GridError} coded `KEY` when the row's key is missing, unusable, or already
	 *   taken, and `CELL` when a cell is one its column cannot hold.
	 */
	add(row: GridRow): void
	/**
	 * Writes over one row or several, each found by the key it carries. The cells given replace;
	 * the cells left out stay.
	 *
	 * @param rows - The rows to write, each carrying the key of the row it writes over.
	 * @returns True if every key named a row the grid holds; false otherwise.
	 * @throws A {@link GridError} coded `CELL` when a cell is one its column cannot hold. Every
	 *   row is checked before any is written, so one refusal writes none of them.
	 */
	update(rows: readonly GridRow[]): boolean
	/**
	 * Writes over one row, found by the key it carries.
	 *
	 * @remarks
	 * The cells given replace the cells held; the cells left out stay as they are. A row's key
	 * therefore cannot move, because a different key names a different row.
	 *
	 * @param row - The cells to write, carrying the key of the row they belong to.
	 * @returns True if the key named a row the grid holds; false otherwise.
	 * @throws A {@link GridError} coded `CELL` when a cell is one its column cannot hold.
	 */
	update(row: GridRow): boolean
	/**
	 * Replaces complete rows under existing keys, removing omitted cells without moving identities.
	 * @param rows - Whole rows to replace; every key must already exist.
	 * @returns Whether every key exists. A missing key leaves the batch unchanged.
	 * @throws A grid error when any row is invalid, before any row is written.
	 */
	replace(rows: readonly GridRow[]): boolean
	/**
	 * Replaces one complete row while retaining its position, selection, and expansion.
	 * @param row - The whole replacement, including its existing identity.
	 * @returns Whether the key exists.
	 */
	replace(row: GridRow): boolean
	/**
	 * Moves one row to another place in the grid's own order, counted from zero and clamped to the
	 * rows that exist.
	 *
	 * @param key - The row's key.
	 * @param index - Where to put it, counted from zero and clamped to the rows that exist. `NaN`
	 *   puts the row first.
	 * @returns True if the key named a row the grid holds; false otherwise.
	 */
	move(key: GridKey, index: number): boolean
	/**
	 * Takes out every row, one row, or several. Selection and expansion drop the keys of the rows
	 * that went.
	 */
	remove(): void
	/**
	 * Takes out one row.
	 *
	 * @param key - The row's key.
	 * @returns True if the key named a row the grid holds; false otherwise.
	 */
	remove(key: GridKey): boolean
	/**
	 * Takes out several rows.
	 *
	 * @param keys - The rows' keys.
	 * @returns True if every key named a row the grid holds; false otherwise. Every key is
	 *   checked before any row goes, so one unknown key leaves the whole call undone.
	 */
	remove(keys: readonly GridKey[]): boolean
}

/**
 * Manages the order a grid reads its rows in.
 *
 * @remarks
 * The grid holds one term per column and applies them in the order they were set. Which
 * direction a heading offers next is the host's decision, so there is no cycling verb here: read
 * the column's term, decide, then set or remove it.
 *
 * @example
 * ```ts
 * grid.sort.set({ column: 'age', direction: 'descending' })
 * grid.sort.orders() // [{ column: 'age', direction: 'descending' }]
 * ```
 */
export interface SortManagerInterface {
	/**
	 * Finds one column's term; `undefined` when nothing sorts that column.
	 *
	 * @param column - The column's key.
	 * @returns The term, or `undefined` when nothing sorts that column.
	 */
	order(column: string): GridOrder | undefined
	/**
	 * Reads every term the grid sorts by, first to last, in the order they decide.
	 *
	 * @returns The terms the grid sorts by.
	 */
	orders(): readonly GridOrder[]
	/**
	 * Sorts by one column or several. A term for a column already sorted replaces its direction in
	 * place; every other term joins the end. An undeclared column raises `COLUMN`.
	 *
	 * @param orders - The terms to set. A term for a column already sorted replaces that column's
	 *   direction in place; every other term joins the end of the list.
	 * @throws A {@link GridError} coded `COLUMN` when a term names a column the schema does not
	 *   declare. Every term is checked before any is set.
	 */
	set(orders: readonly GridOrder[]): void
	/**
	 * Sorts by one column.
	 *
	 * @param order - The term to set.
	 * @throws A {@link GridError} coded `COLUMN` when the term names a column the schema does not
	 *   declare.
	 */
	set(order: GridOrder): void
	/**
	 * Stops sorting by everything, by one column, or by several. An undeclared column returns
	 * `false` and stops nothing.
	 */
	remove(): void
	/**
	 * Stops sorting by one column.
	 *
	 * @param column - The column's key.
	 * @returns True if the schema declares that column; false otherwise.
	 */
	remove(column: string): boolean
	/**
	 * Stops sorting by several columns.
	 *
	 * @param columns - The columns' keys.
	 * @returns True if the schema declares every one of them; false otherwise. Every key is
	 *   checked before any term goes.
	 */
	remove(columns: readonly string[]): boolean
}

/**
 * Manages which rows a grid keeps.
 *
 * @remarks
 * The grid holds at most one filter per column and keeps the rows every filter accepts.
 *
 * @example
 * ```ts
 * grid.filter.set({ column: 'name', operator: 'contains', text: 'ad' })
 * grid.count // how many rows are left
 * ```
 */
export interface FilterManagerInterface {
	/**
	 * Finds one column's filter; `undefined` when nothing filters that column.
	 *
	 * @param column - The column's key.
	 * @returns The filter, or `undefined` when nothing filters that column.
	 */
	filter(column: string): GridFilter | undefined
	/**
	 * Reads every filter the grid keeps rows by, in the order they were set.
	 *
	 * @returns The filters the grid keeps rows by.
	 */
	filters(): readonly GridFilter[]
	/**
	 * Filters one column or several. A filter for a column already filtered replaces it; every
	 * other one joins the end. An undeclared column raises `COLUMN`, and a filter the column does
	 * not admit raises `CELL`.
	 *
	 * @param filters - The filters to set. A filter for a column already filtered replaces that
	 *   column's filter; every other one joins the end of the list.
	 * @throws A {@link GridError} coded `COLUMN` when a filter names a column the schema does not
	 *   declare, and `CELL` when an operand is one the column cannot hold. Every filter is checked
	 *   before any is set.
	 */
	set(filters: readonly GridFilter[]): void
	/**
	 * Filters one column.
	 *
	 * @param filter - The filter to set.
	 * @throws A {@link GridError} coded `COLUMN` when the filter names a column the schema does
	 *   not declare, and `CELL` when an operand is one the column cannot hold.
	 */
	set(filter: GridFilter): void
	/**
	 * Stops filtering everything, one column, or several. An undeclared column returns `false` and
	 * stops nothing.
	 */
	remove(): void
	/**
	 * Stops filtering one column.
	 *
	 * @param column - The column's key.
	 * @returns True if the schema declares that column; false otherwise.
	 */
	remove(column: string): boolean
	/**
	 * Stops filtering several columns.
	 *
	 * @param columns - The columns' keys.
	 * @returns True if the schema declares every one of them; false otherwise. Every key is
	 *   checked before any filter goes.
	 */
	remove(columns: readonly string[]): boolean
}

/**
 * Manages the rows somebody has picked.
 *
 * @remarks
 * Selection holds keys, never rows or positions, so a pick survives a sort, a filter, and a page
 * turn. A row that leaves the grid takes its key out of the selection with it.
 *
 * @example
 * ```ts
 * grid.selection.toggle('7')
 * grid.selection.keys.has('7') // true
 * ```
 */
export interface SelectionManagerInterface {
	/** Holds the keys of the rows picked. */
	readonly keys: ReadonlySet<GridKey>
	/**
	 * Picks every row the grid holds, one row, or several. Every row, not every visible one.
	 *
	 * @remarks
	 * A host picking one page hands that page's keys over instead.
	 */
	select(): void
	/**
	 * Picks one row.
	 *
	 * @param key - The row's key.
	 * @returns True if the key named a row the grid holds; false otherwise.
	 */
	select(key: GridKey): boolean
	/**
	 * Picks several rows.
	 *
	 * @param keys - The rows' keys.
	 * @returns True if every key named a row the grid holds; false otherwise. Every key is
	 *   checked before any row is picked.
	 */
	select(keys: readonly GridKey[]): boolean
	/**
	 * Drops every pick, one pick, or several. A known key that was not picked still answers `true`.
	 */
	clear(): void
	/**
	 * Drops one pick.
	 *
	 * @param key - The row's key.
	 * @returns True if the key named a row the grid holds, whether or not it was
	 *   picked; false otherwise.
	 */
	clear(key: GridKey): boolean
	/**
	 * Drops several picks.
	 *
	 * @param keys - The rows' keys.
	 * @returns True if every key named a row the grid holds; false otherwise. Every key is
	 *   checked before any pick is dropped.
	 */
	clear(keys: readonly GridKey[]): boolean
	/**
	 * Picks one row, or drops it when it is already picked; over a list, turns each row around on
	 * its own.
	 *
	 * @param key - The row's key.
	 * @returns True if the key named a row the grid holds; false otherwise.
	 */
	toggle(key: GridKey): boolean
	/**
	 * Turns several rows around, each on its own.
	 *
	 * @param keys - The rows' keys.
	 * @returns True if every key named a row the grid holds; false otherwise. Every key is
	 *   checked before any row turns.
	 */
	toggle(keys: readonly GridKey[]): boolean
}

/**
 * Manages the rows somebody has opened up.
 *
 * @remarks
 * Expansion holds keys exactly as selection does, and what an opened row shows beside it is the
 * host's to draw.
 *
 * @example
 * ```ts
 * grid.expansion.toggle('7')
 * grid.expansion.keys.has('7') // true
 * ```
 */
export interface ExpansionManagerInterface {
	/** Holds the keys of the rows opened. */
	readonly keys: ReadonlySet<GridKey>
	/** Opens every row the grid holds, one row, or several. */
	expand(): void
	/**
	 * Opens one row.
	 *
	 * @param key - The row's key.
	 * @returns True if the key named a row the grid holds; false otherwise.
	 */
	expand(key: GridKey): boolean
	/**
	 * Opens several rows.
	 *
	 * @param keys - The rows' keys.
	 * @returns True if every key named a row the grid holds; false otherwise. Every key is
	 *   checked before any row opens.
	 */
	expand(keys: readonly GridKey[]): boolean
	/**
	 * Closes every row, one row, or several. A known key that was not open still answers `true`.
	 */
	clear(): void
	/**
	 * Closes one row.
	 *
	 * @param key - The row's key.
	 * @returns True if the key named a row the grid holds, whether or not it was
	 *   open; false otherwise.
	 */
	clear(key: GridKey): boolean
	/**
	 * Closes several rows.
	 *
	 * @param keys - The rows' keys.
	 * @returns True if every key named a row the grid holds; false otherwise. Every key is
	 *   checked before any row closes.
	 */
	clear(keys: readonly GridKey[]): boolean
	/**
	 * Opens one row, or closes it when it is already open; over a list, turns each row around on
	 * its own.
	 *
	 * @param key - The row's key.
	 * @returns True if the key named a row the grid holds; false otherwise.
	 */
	toggle(key: GridKey): boolean
	/**
	 * Turns several rows around, each on its own.
	 *
	 * @param keys - The rows' keys.
	 * @returns True if every key named a row the grid holds; false otherwise. Every key is
	 *   checked before any row turns.
	 */
	toggle(keys: readonly GridKey[]): boolean
}

/**
 * Manages which stretch of the filtered rows the view shows.
 *
 * @remarks
 * `page` is the state, counted from one. `offset` and `count` are worked out from it and from the
 * rows the filter admits, so nothing here can drift out of step with what the grid holds. A page
 * beyond the last one clamps to the last one.
 *
 * `offset` counts the rows skipped, from zero, which is what a database query asks for.
 *
 * @example
 * ```ts
 * grid.pagination.resize(10)
 * grid.pagination.move(3)
 * grid.pagination.offset // 20
 * ```
 */
export interface PaginationManagerInterface {
	/** Holds the page the view shows, counted from one, and `1` when the grid is not paged. */
	readonly page: number
	/** Holds the number of rows one page shows, or `undefined` when the grid is not paged. */
	readonly limit: number | undefined
	/** Holds the number of rows the view skips before the page it shows, counted from zero. */
	readonly offset: number
	/** Counts the pages the rows admitted by the filter fill, and `1` when the grid is not paged. */
	readonly count: number
	/**
	 * Shows another page, counted from one and clamped to the pages that exist.
	 *
	 * @param page - The page to show, counted from one and clamped to the pages that exist. `NaN`
	 *   shows the first page.
	 */
	move(page: number): void
	/**
	 * Finds the page that holds one row under the current filter and sort.
	 *
	 * @remarks
	 * The answer is worked out when it is asked, from the rows the filter admits in the order the
	 * sort gives them, so it never goes stale. It moves nothing: pass it to `move` to show the page.
	 *
	 * @param key - The row's key.
	 * @returns The page, counted from one, that holds the row; `1` when the grid is not paged; and
	 *   `undefined` when the filter hides the row or the grid holds no row with that key.
	 */
	locate(key: GridKey): number | undefined
	/**
	 * Sets how many rows a page holds, keeping the first row the view was showing. Leave the
	 * argument out to stop paging.
	 *
	 * @remarks
	 * The page moves to wherever that first row falls.
	 *
	 * @param limit - How many rows a page holds. Leave it out to stop paging, and the view shows
	 *   every row the filter admits.
	 */
	resize(limit?: number): void
}

/**
 * Represents a grid: what it declares, the rows it holds, and the lens it reads them through.
 *
 * @remarks
 * The grid owns values, not pixels. It renders nothing, reads no document, and names no host
 * type, so one grid serves a browser, a terminal, a report, and an export equally.
 *
 * One manager holds each axis that moves: `rows`, `sort`, `filter`, `selection`, `expansion`, and
 * `pagination`. Nothing else is stored. `view` and `count` are worked out when they are read, so no
 * second copy of the answer can go stale.
 *
 * A write validates all of itself before any of it lands, and announces itself after it has.
 *
 * @example
 * ```ts
 * grid.filter.set({ column: 'name', operator: 'contains', text: 'ad' })
 * grid.sort.set({ column: 'age', direction: 'descending' })
 * grid.view // the rows to draw now: filtered, sorted, paged
 * ```
 */
export interface GridInterface {
	/** Holds the grid's event emitter. */
	readonly emitter: EmitterInterface<GridEventMap>
	/** Holds what this grid declares. */
	readonly schema: GridSchema
	/** Manages the rows the grid holds. */
	readonly rows: RowManagerInterface
	/** Manages the order the grid reads them in. */
	readonly sort: SortManagerInterface
	/** Manages which of them the grid keeps. */
	readonly filter: FilterManagerInterface
	/** Manages the ones somebody has picked. */
	readonly selection: SelectionManagerInterface
	/** Manages the ones somebody has opened up. */
	readonly expansion: ExpansionManagerInterface
	/** Manages which stretch of them the view shows. */
	readonly pagination: PaginationManagerInterface
	/**
	 * Returns the rows to draw: filtered, then sorted, then paged.
	 *
	 * @remarks
	 * It is worked out on every read and never stored, so it is right the instant anything moves.
	 */
	readonly view: readonly GridRow[]
	/** Counts the rows the filter admits, before the page narrows them. */
	readonly count: number
	/** Reports whether the grid has been torn down. */
	readonly destroyed: boolean
	/**
	 * Puts the grid back the way it opened, holding nothing. Rows, sort, filter, selection,
	 * expansion, and the page all reset.
	 *
	 * @remarks
	 * The grid emits `clear` and nothing else, so a reset of ten thousand rows is one
	 * announcement.
	 */
	clear(): void
	/**
	 * Tears the grid down. Idempotent; afterwards every write raises `DESTROYED` and every getter
	 * still answers.
	 *
	 * @remarks
	 * The write throws a {@link GridError} carrying that code, and what a getter answers is what
	 * the grid last held, so a host can read its way out of teardown without catching anything.
	 */
	destroy(): void
}
