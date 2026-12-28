import type { JSONRecord, JSONValue } from '@orkestrel/contract'
import type { MatrixCase, MatrixSubject, StateScenario } from '@orkestrel/test'
import type {
	CellComparator,
	ColumnCell,
	FilterOperator,
	GridOrder,
	GridKey,
	GridCell,
	GridColumn,
	GridErrorCode,
	GridFilter,
	GridInterface,
	GridOptions,
	GridRow,
	GridSchema,
} from '@src/core'
import { STRING_LIMIT, TEXT_LIMIT } from '@orkestrel/contract'
import { createRecorder } from '@orkestrel/test'
import { admitsFilter, COLUMN_CELLS, createGrid, isGridError } from '@src/core'

/** Compares text with numeric segments in natural lexical order. */
export function compareTextNaturally(
	left: GridCell | undefined,
	right: GridCell | undefined,
): number {
	return String(left ?? '').localeCompare(String(right ?? ''), undefined, { numeric: true })
}

/** Matches a contains filter after folding text to lowercase. */
export function matchTextLoosely(cell: GridCell | undefined, filter: GridFilter): boolean {
	return (
		filter.operator === 'contains' &&
		String(cell ?? '')
			.toLowerCase()
			.includes(filter.text.toLowerCase())
	)
}

/** Compares text by its string length. */
export function compareTextByLength(
	left: GridCell | undefined,
	right: GridCell | undefined,
): number {
	return String(left ?? '').length - String(right ?? '').length
}

/**
 * Builds the shared filter-admissibility behavior matrix.
 *
 * @returns Matching cells and filters spanning admitted and refused combinations.
 */
export function createFilterAdmissibilityVectors(): ReadonlyArray<{
	readonly column: GridColumn
	readonly filter: GridFilter
	readonly cell: GridCell | undefined
	readonly admitted: boolean
}> {
	const columns = createGridSchema().columns
	const text = columns.find((column) => column.key === 'name')
	const number = columns.find((column) => column.key === 'age')
	const flag = columns.find((column) => column.key === 'active')
	const choice = columns.find((column) => column.key === 'status')
	if (text === undefined || number === undefined || flag === undefined || choice === undefined) {
		throw new Error('Expected fixture columns')
	}

	return [
		{
			column: text,
			filter: { column: 'name', operator: 'contains', text: 'd' },
			cell: 'Ada',
			admitted: true,
		},
		{
			column: number,
			filter: { column: 'age', operator: 'between', minimum: 30, maximum: 40 },
			cell: 36,
			admitted: true,
		},
		{
			column: flag,
			filter: { column: 'active', operator: 'equals', value: true },
			cell: true,
			admitted: true,
		},
		{
			column: choice,
			filter: { column: 'status', operator: 'contains', text: 'iv' },
			cell: 'live',
			admitted: true,
		},
		{
			column: number,
			filter: { column: 'age', operator: 'contains', text: '3' },
			cell: 36,
			admitted: false,
		},
		{
			column: flag,
			filter: { column: 'active', operator: 'between', minimum: 0, maximum: 1 },
			cell: true,
			admitted: false,
		},
		{
			column: choice,
			filter: { column: 'status', operator: 'between', minimum: 'draft', maximum: 'live' },
			cell: 'live',
			admitted: false,
		},
		{
			column: number,
			filter: { column: 'age', operator: 'equals', value: '36' },
			cell: 36,
			admitted: false,
		},
		{
			column: choice,
			filter: { column: 'status', operator: 'equals', value: 'missing' },
			cell: 'live',
			admitted: false,
		},
	]
}

/** Builds a fresh schema spanning every column cell. */
export function createGridSchema(): GridSchema {
	return {
		name: 'people',
		label: 'People',
		help: 'A complete grid schema',
		key: 'id',
		columns: [
			{ cell: 'text', key: 'id', label: 'Reference' },
			{ cell: 'text', key: 'name', label: 'Name' },
			{ cell: 'number', key: 'age', label: 'Age', meta: { align: 'end' } },
			{ cell: 'flag', key: 'active', label: 'Active' },
			{
				cell: 'choice',
				key: 'status',
				label: 'Status',
				choices: [
					{ value: 'draft', label: 'Draft' },
					{ value: 'live', label: 'Live' },
					{ value: 'archived', label: 'Archived', help: 'Kept for history' },
				],
			},
		],
	}
}

/** Builds fresh rows spanning present and absent cells. */
export function createGridRows(): readonly GridRow[] {
	return [
		{ id: '1', name: 'Ada', age: 36, active: true, status: 'live' },
		{ id: '2', name: 'Grace', age: 45, active: false, status: 'draft' },
		{ id: '3', name: 'Alan', age: 41, active: true, status: 'live' },
		{ id: '4', name: 'Lin', active: false, status: 'archived' },
	]
}

/** Opens a grid over the shared schema and row population. */
export function createGridFixture(options?: GridOptions): GridInterface {
	const rows = options?.rows ?? createGridRows()
	return createGrid(createGridSchema(), options === undefined ? { rows } : { ...options, rows })
}

// Run `operation`, returning a thrown `GridError`'s `code` (or a named literal) — so an error
// code is asserted unconditionally, never inside a conditional `expect`. Mirrors the sqlite
// package's `sqliteErrorCode` in `tests/setupServer.ts`.
export function readGridError(
	operation: () => unknown,
): GridErrorCode | 'NOT_GRID_ERROR' | 'NO_THROW' {
	try {
		operation()
		return 'NO_THROW'
	} catch (error) {
		return isGridError(error) ? error.code : 'NOT_GRID_ERROR'
	}
}

/** Exercises every public grid write after teardown. */
export function readDestroyedWrites(
	grid: GridInterface,
): ReadonlyArray<GridErrorCode | 'NOT_GRID_ERROR' | 'NO_THROW'> {
	return [
		readGridError(() => grid.rows.add({ id: 'late' })),
		readGridError(() => grid.rows.update({ id: '1', name: 'late' })),
		readGridError(() => grid.rows.move('1', 0)),
		readGridError(() => grid.rows.remove('1')),
		readGridError(() => grid.sort.set({ column: 'name', direction: 'ascending' })),
		readGridError(() => grid.sort.remove('name')),
		readGridError(() => grid.filter.set({ column: 'name', operator: 'contains', text: 'a' })),
		readGridError(() => grid.filter.remove('name')),
		readGridError(() => grid.selection.select('1')),
		readGridError(() => grid.selection.clear('1')),
		readGridError(() => grid.selection.toggle('1')),
		readGridError(() => grid.expansion.expand('1')),
		readGridError(() => grid.expansion.clear('1')),
		readGridError(() => grid.expansion.toggle('1')),
		readGridError(() => grid.pagination.move(1)),
		readGridError(() => grid.pagination.resize(2)),
		readGridError(() => grid.clear()),
	]
}

/** Builds a schema with an exact column population. */
export function createColumnBudgetSchema(count: number): GridSchema {
	const columns = Array.from<unknown, GridColumn>({ length: count }, (_, index) => ({
		cell: 'text',
		key: index === 0 ? 'id' : `column-${index}`,
	}))
	return { key: 'id', columns }
}

/** Builds a schema with an exact choice population. */
export function createChoiceBudgetSchema(count: number): GridSchema {
	return {
		key: 'id',
		columns: [
			{ cell: 'text', key: 'id' },
			{
				cell: 'choice',
				key: 'status',
				choices: Array.from({ length: count }, (_, index) => ({
					value: String(index),
					label: String(index),
				})),
			},
		],
	}
}

/** Builds a schema at the whole-text budget plus an optional delta. */
export function createTextBudgetSchema(extra = 0): GridSchema {
	const meta: Record<string, JSONValue> = Object.fromEntries(
		Array.from({ length: 16 }, (_, index) => [
			`k${index}`,
			'x'.repeat(
				Math.min(STRING_LIMIT, Math.max(0, TEXT_LIMIT - 46 + extra - index * STRING_LIMIT)),
			),
		]),
	)
	return { key: 'id', columns: [{ cell: 'text', key: 'id', meta }] }
}

/** Builds nested metadata with the requested depth. */
export function createDeepMetadata(depth: number): JSONRecord {
	return Array.from({ length: depth }).reduce<JSONRecord>((nested) => ({ next: nested }), {})
}

/** Builds a schema whose metadata contains an accessor. */
export function createAccessorSchema(): GridSchema {
	return {
		key: 'id',
		columns: [
			{
				cell: 'text',
				key: 'id',
				meta: {
					get icon() {
						return 'key'
					},
				},
			},
		],
	}
}

/** Counts metadata reads and returns a cycle after the stable reads are exhausted. */
export class TestMetadata {
	#calls = 0
	readonly #stable: number

	constructor(stable: number) {
		this.#stable = stable
	}

	get calls(): number {
		return this.#calls
	}

	read(): JSONRecord {
		this.#calls += 1
		if (this.#calls <= this.#stable) return { align: 'end' }
		const cyclic: Record<string, JSONValue> = {}
		cyclic.self = cyclic
		return cyclic
	}
}

/** Builds a schema at the whole-node budget plus an optional delta. */
export function createNodeBudgetSchema(extra = 0): GridSchema {
	return {
		key: 'id',
		columns: [
			{
				cell: 'text',
				key: 'id',
				meta: { nodes: Array.from({ length: 16376 + extra }, () => null) },
			},
		],
	}
}

/** Compares the direction of grid order declarations. */
export function matchDirection(first: GridOrder, second: GridOrder): boolean {
	return first.direction === second.direction
}

/** Compares cells as text in descending lexical order. */
export const compareCellsReverse: CellComparator = (left, right) =>
	String(right ?? '').localeCompare(String(left ?? ''))

/** Holds the selected keys supplied to a key manager. */
export class KeyStore {
	#keys: ReadonlySet<GridKey>

	constructor(keys: readonly GridKey[] = []) {
		this.#keys = new Set(keys)
	}

	get keys(): ReadonlySet<GridKey> {
		return this.#keys
	}

	set keys(keys: ReadonlySet<GridKey>) {
		this.#keys = keys
	}
}

/** Names every rule-table surface partitioned in `table.md`. */
export type TableMatrixSurface = 'core' | 'filter' | 'browser' | 'filter-field' | 'row-place'

/** Names every lifecycle state of `Grid` modeled in the `core` surface. */
export type CoreGridState =
	| 'empty'
	| 'one-page'
	| 'first-page'
	| 'later-page'
	| 'filtered-empty'
	| 'destroyed'

/** Names every lifecycle event of `Grid` modeled in the `core` surface. */
export type CoreGridEvent =
	| 'row-add'
	| 'row-update'
	| 'row-replace'
	| 'row-move'
	| 'row-remove'
	| 'sort-set'
	| 'sort-remove'
	| 'filter-exclude'
	| 'filter-clear'
	| 'select'
	| 'expand'
	| 'page-move'
	| 'page-resize'
	| 'clear'
	| 'destroy'

/** Names every lifecycle state of `TableBinding` modeled in the `browser` surface. */
export type BindingLifecycleState = 'bound' | 'paged' | 'tail' | 'empty' | 'destroyed'

/** Names every control and synchronization event of `TableBinding` modeled in the `browser` surface. */
export type BindingLifecycleEvent =
	| 'click-move'
	| 'change-limit'
	| 'click-sort'
	| 'click-expand'
	| 'change-select'
	| 'dom-mutate'
	| 'dom-insert-hidden'
	| 'dom-remove-hidden'
	| 'filter-empty'
	| 'filter-clear'
	| 'destroy'

/** Names the DOM row-ownership modes of `TableBinding`. */
export type BindingOwnership = 'authored' | 'model'

/** Names each DOM event modeled by the `filter-field` matrix surface. */
export type FilterFieldEvent = 'input' | 'compositionend'

/** Names the composition states of a scoped `data-table-filter` field. */
export type FilterFieldComposition = 'idle' | 'active'

/** Names the prior column filter states modeled in the `filter-field` surface of `table.md`. */
export type FilterFieldPrior = 'absent' | 'same' | 'other' | 'equals'

/** Names the trimmed text categories of a scoped `data-table-filter` field. */
export type FilterFieldText = 'empty' | 'equal' | 'changed' | 'spaces'

/** Names the target column categories of a scoped `data-table-filter` field. */
export type FilterFieldColumn = 'declared' | 'absent' | 'refused'

/** Names the page DOM actions modeled in the `row-place` surface of `table.md`. */
export type RowPlaceAct = 'insert' | 'move'

/** Names the DOM follower categories modeled in the `row-place` surface of `table.md`. */
export type RowPlaceFollower = 'shown' | 'hidden' | 'detail' | 'none'

/** Names the active view modes modeled in the `row-place` surface of `table.md`. */
export type RowPlaceView = 'whole' | 'filtered' | 'paged' | 'sorted'

/** Lists every `surface` value declared in `table.md`. */
export const TABLE_MATRIX_SURFACES: readonly TableMatrixSurface[] = Object.freeze([
	'core',
	'filter',
	'browser',
	'filter-field',
	'row-place',
])

/** Lists every `Grid` lifecycle state modeled in `table.md`. */
export const CORE_GRID_STATES: readonly CoreGridState[] = Object.freeze([
	'empty',
	'one-page',
	'first-page',
	'later-page',
	'filtered-empty',
	'destroyed',
])

/** Lists every `Grid` manager door modeled in `table.md`. */
export const CORE_GRID_EVENTS: readonly CoreGridEvent[] = Object.freeze([
	'row-add',
	'row-update',
	'row-replace',
	'row-move',
	'row-remove',
	'sort-set',
	'sort-remove',
	'filter-exclude',
	'filter-clear',
	'select',
	'expand',
	'page-move',
	'page-resize',
	'clear',
	'destroy',
])

/** Lists every `input` guard combination for the `core` transition check. */
export const CORE_GRID_GUARDS: readonly MatrixSubject[] = Object.freeze(
	(['valid', 'invalid'] as const).map((input) => Object.freeze({ surface: 'core', input })),
)

/** Lists every `FilterOperator` declared by the public contract. */
export const FILTER_OPERATORS: readonly FilterOperator[] = Object.freeze([
	'contains',
	'between',
	'equals',
])

/** Lists every `TableBinding` synchronization state modeled in `table.md`. */
export const BINDING_LIFECYCLE_STATES: readonly BindingLifecycleState[] = Object.freeze([
	'bound',
	'paged',
	'tail',
	'empty',
	'destroyed',
])

/** Lists every `TableBinding` control and DOM event modeled in `table.md`. */
export const BINDING_LIFECYCLE_EVENTS: readonly BindingLifecycleEvent[] = Object.freeze([
	'click-move',
	'change-limit',
	'click-sort',
	'click-expand',
	'change-select',
	'dom-mutate',
	'dom-insert-hidden',
	'dom-remove-hidden',
	'filter-empty',
	'filter-clear',
	'destroy',
])

/** Lists every `TableBinding` row-ownership mode. */
export const BINDING_OWNERSHIPS: readonly BindingOwnership[] = Object.freeze(['authored', 'model'])

/** Lists every DOM event modeled in the `filter-field` surface of `table.md`. */
export const FILTER_FIELD_EVENTS: readonly FilterFieldEvent[] = Object.freeze([
	'input',
	'compositionend',
])

/** Lists every composition state modeled in the `filter-field` surface of `table.md`. */
export const FILTER_FIELD_COMPOSITIONS: readonly FilterFieldComposition[] = Object.freeze([
	'idle',
	'active',
])

/** Lists every prior filter state modeled in the `filter-field` surface of `table.md`. */
export const FILTER_FIELD_PRIORS: readonly FilterFieldPrior[] = Object.freeze([
	'absent',
	'same',
	'other',
	'equals',
])

/** Lists every text category modeled in the `filter-field` surface of `table.md`. */
export const FILTER_FIELD_TEXTS: readonly FilterFieldText[] = Object.freeze([
	'empty',
	'equal',
	'changed',
	'spaces',
])

/** Lists every column category modeled in the `filter-field` surface of `table.md`. */
export const FILTER_FIELD_COLUMNS: readonly FilterFieldColumn[] = Object.freeze([
	'declared',
	'absent',
	'refused',
])

/**
 * Lists every `(event, composition, prior, text, column)` subject driven against a real
 * `data-table-filter` field in the browser and verified against `scanMatrixIdle`.
 */
export const TABLE_FILTER_FIELD_SUBJECTS: readonly MatrixSubject[] = Object.freeze(
	FILTER_FIELD_EVENTS.flatMap((event) =>
		FILTER_FIELD_COMPOSITIONS.flatMap((composition) =>
			FILTER_FIELD_PRIORS.flatMap((prior) =>
				FILTER_FIELD_TEXTS.flatMap((text) =>
					FILTER_FIELD_COLUMNS.map((column) =>
						Object.freeze({ surface: 'filter-field', event, composition, prior, text, column }),
					),
				),
			),
		),
	),
)

/** Lists every DOM action modeled in the `row-place` surface of `table.md`. */
export const ROW_PLACE_ACTS: readonly RowPlaceAct[] = Object.freeze(['insert', 'move'])

/** Lists every DOM follower category modeled in the `row-place` surface of `table.md`. */
export const ROW_PLACE_FOLLOWERS: readonly RowPlaceFollower[] = Object.freeze([
	'shown',
	'hidden',
	'detail',
	'none',
])

/** Lists every view mode modeled in the `row-place` surface of `table.md`. */
export const ROW_PLACE_VIEWS: readonly RowPlaceView[] = Object.freeze([
	'whole',
	'filtered',
	'paged',
	'sorted',
])

/**
 * Lists every realizable `(act, follower, view)` subject driven against an authored
 * `TableBinding` in the browser and verified against `scanMatrixIdle`.
 */
export const TABLE_ROW_PLACE_SUBJECTS: readonly MatrixSubject[] = Object.freeze(
	ROW_PLACE_ACTS.flatMap((act) =>
		ROW_PLACE_FOLLOWERS.flatMap((follower) =>
			ROW_PLACE_VIEWS.flatMap((view) =>
				follower === 'hidden' && (view === 'whole' || view === 'sorted')
					? []
					: [Object.freeze({ surface: 'row-place', act, follower, view })],
			),
		),
	),
)

/** Lists every `(ownership, input)` guard assignment for the `browser` transition check. */
export const BINDING_LIFECYCLE_GUARDS: readonly MatrixSubject[] = Object.freeze(
	BINDING_OWNERSHIPS.flatMap((ownership) =>
		(['valid', 'prevented', 'fault'] as const).map((input) =>
			Object.freeze({ surface: 'browser', ownership, input }),
		),
	),
)

/**
 * Lists every `(from, event, ownership, input)` subject driven against real `TableBinding`
 * instances in the browser and verified against `scanMatrixIdle`.
 */
export const TABLE_BROWSER_SUBJECTS: readonly MatrixSubject[] = Object.freeze(
	BINDING_LIFECYCLE_STATES.flatMap((from) =>
		BINDING_LIFECYCLE_EVENTS.flatMap((event) =>
			BINDING_LIFECYCLE_GUARDS.map((guard) => Object.freeze({ ...guard, from, event })),
		),
	),
)

/**
 * Derives the current `CoreGridState` of a `GridInterface` instance.
 *
 * @param grid - The grid to inspect.
 * @returns The matching lifecycle state.
 */
export function readCoreGridState(grid: GridInterface): CoreGridState {
	if (grid.destroyed) return 'destroyed'
	const stored = grid.rows.rows().length
	if (stored === 0) return 'empty'
	if (grid.count === 0) return 'filtered-empty'
	if (grid.pagination.count <= 1) return 'one-page'
	return grid.pagination.page > 1 ? 'later-page' : 'first-page'
}

/** Owns one real `GridInterface` instance for `StateScenario` transitions and matrix cases. */
export class TableCoreHarness {
	#grid: GridInterface

	constructor() {
		this.#grid = createGrid(createGridSchema(), { rows: [], limit: 1 })
	}

	get grid(): GridInterface {
		return this.#grid
	}

	get state(): CoreGridState {
		return readCoreGridState(this.#grid)
	}

	arrange(state: CoreGridState): void {
		this.#grid.destroy()
		const rows = createGridRows()
		const first = rows[0]
		const second = rows[1]
		if (first === undefined || second === undefined) {
			throw new Error('Expected fixture rows')
		}
		switch (state) {
			case 'empty':
				this.#grid = createGrid(createGridSchema(), { rows: [], limit: 1 })
				return
			case 'one-page':
				this.#grid = createGrid(createGridSchema(), { rows: [first], limit: 1 })
				return
			case 'first-page':
				this.#grid = createGrid(createGridSchema(), { rows: [first, second], limit: 1 })
				return
			case 'later-page':
				this.#grid = createGrid(createGridSchema(), { rows: [first, second], limit: 1 })
				this.#grid.pagination.move(2)
				return
			case 'filtered-empty':
				this.#grid = createGrid(createGridSchema(), { rows: [first, second], limit: 1 })
				this.#grid.filter.set({ column: 'name', operator: 'contains', text: 'zzz' })
				return
			case 'destroyed':
				this.#grid = createGrid(createGridSchema(), { rows: [first], limit: 1 })
				this.#grid.destroy()
		}
	}

	act(event: CoreGridEvent, input: 'valid' | 'invalid'): string {
		const valid = input === 'valid'
		const before = this.state
		const writes = createRecorder<readonly [string]>()
		const removes = createRecorder<readonly [string]>()
		const sorts = createRecorder<readonly [readonly GridOrder[]]>()
		const filters = createRecorder<readonly [readonly GridFilter[]]>()
		const selects = createRecorder<readonly [ReadonlySet<string>]>()
		const expands = createRecorder<readonly [ReadonlySet<string>]>()
		const pages = createRecorder<readonly [number]>()
		const clears = createRecorder<readonly []>()
		this.#grid.emitter.on('write', writes.handler)
		this.#grid.emitter.on('remove', removes.handler)
		this.#grid.emitter.on('sort', sorts.handler)
		this.#grid.emitter.on('filter', filters.handler)
		this.#grid.emitter.on('select', selects.handler)
		this.#grid.emitter.on('expand', expands.handler)
		this.#grid.emitter.on('paginate', pages.handler)
		this.#grid.emitter.on('clear', clears.handler)
		try {
			const code = readGridError(() => this.#dispatch(event, valid, before))
			if (code !== 'NO_THROW') return 'refused'
			if (
				event === 'row-update' ||
				event === 'row-replace' ||
				event === 'row-move' ||
				event === 'row-remove' ||
				event === 'select' ||
				event === 'expand'
			) {
				if (!valid) return 'rejected'
				if (before === 'empty') return 'rejected'
				if (event === 'row-move' && before === 'one-page') return 'ignored'
				return 'applied'
			}
			if (event === 'sort-set') {
				return sorts.count > 0 ? 'applied' : 'ignored'
			}
			if (event === 'sort-remove' || event === 'filter-clear') {
				if (!valid) return 'rejected'
				return filters.count > 0 || sorts.count > 0 ? 'applied' : 'ignored'
			}
			if (event === 'filter-exclude') {
				return filters.count > 0 ? 'applied' : 'ignored'
			}
			if (event === 'page-move' || event === 'page-resize') {
				return pages.count > 0 ? 'applied' : 'ignored'
			}
			if (event === 'clear') {
				return clears.count > 0 ? 'applied' : 'ignored'
			}
			if (event === 'destroy') {
				return before === 'destroyed' ? 'ignored' : 'applied'
			}
			return writes.count > 0 || removes.count > 0 ? 'applied' : 'ignored'
		} finally {
			this.#grid.emitter.off('write', writes.handler)
			this.#grid.emitter.off('remove', removes.handler)
			this.#grid.emitter.off('sort', sorts.handler)
			this.#grid.emitter.off('filter', filters.handler)
			this.#grid.emitter.off('select', selects.handler)
			this.#grid.emitter.off('expand', expands.handler)
			this.#grid.emitter.off('paginate', pages.handler)
			this.#grid.emitter.off('clear', clears.handler)
		}
	}

	destroy(): void {
		this.#grid.destroy()
	}

	#dispatch(event: CoreGridEvent, valid: boolean, before: CoreGridState): void {
		const invalidCellRow: GridRow = { id: '1', age: Number.NaN }
		switch (event) {
			case 'row-add':
				this.#grid.rows.add(
					valid ? { id: '9', name: 'Zoe', age: 25, active: true, status: 'live' } : invalidCellRow,
				)
				return
			case 'row-update':
				this.#grid.rows.update(valid ? { id: '1', name: 'Ada Updated' } : invalidCellRow)
				return
			case 'row-replace':
				this.#grid.rows.replace(valid ? { id: '1', name: 'Ada Replaced' } : invalidCellRow)
				return
			case 'row-move':
				this.#grid.rows.move(valid ? '1' : 'missing', 1)
				return
			case 'row-remove': {
				const target =
					before === 'first-page' || before === 'later-page' || before === 'filtered-empty'
						? '2'
						: '1'
				this.#grid.rows.remove(valid ? target : 'missing')
				return
			}
			case 'sort-set':
				this.#grid.sort.set({ column: valid ? 'name' : 'missing', direction: 'ascending' })
				return
			case 'sort-remove':
				this.#grid.sort.remove(valid ? 'name' : 'missing')
				return
			case 'filter-exclude':
				this.#grid.filter.set(
					valid
						? { column: 'name', operator: 'contains', text: 'zzz' }
						: { column: 'age', operator: 'contains', text: '3' },
				)
				return
			case 'filter-clear':
				this.#grid.filter.remove(valid ? 'name' : 'missing')
				return
			case 'select':
				this.#grid.selection.toggle(valid ? '1' : 'missing')
				return
			case 'expand':
				this.#grid.expansion.toggle(valid ? '1' : 'missing')
				return
			case 'page-move':
				if (!valid) {
					this.#grid.pagination.move(before === 'later-page' ? 99 : 0)
					return
				}
				this.#grid.pagination.move(before === 'later-page' ? 1 : 2)
				return
			case 'page-resize':
				this.#grid.pagination.resize(valid ? 2 : 1)
				return
			case 'clear':
				this.#grid.clear()
				return
			case 'destroy':
				this.#grid.destroy()
		}
	}
}

/** Opens a `TableCoreHarness` over the shared schema. */
export function createTableCoreHarness(): TableCoreHarness {
	return new TableCoreHarness()
}

/** Drives one `core` matrix subject against a fresh `TableCoreHarness` and returns its `MatrixCase`. */
export function driveTableCoreCase(subject: MatrixSubject): MatrixCase {
	const from = readCoreStateValue(String(subject.from))
	const event = readCoreEventValue(String(subject.event))
	const input = subject.input === 'invalid' ? 'invalid' : 'valid'
	const harness = createTableCoreHarness()
	try {
		harness.arrange(from)
		const outcome = harness.act(event, input)
		return {
			label: `core/${from}/${event}/${input}`,
			subject,
			observed: { to: harness.state, outcome },
		}
	} finally {
		harness.destroy()
	}
}

/** Collects observed `MatrixCase` entries for every `(from, event, input)` in the `core` model. */
export function collectTableCoreCases(): readonly MatrixCase[] {
	return CORE_GRID_STATES.flatMap((from) =>
		CORE_GRID_EVENTS.flatMap((event) =>
			CORE_GRID_GUARDS.map((guard) => driveTableCoreCase({ ...guard, from, event })),
		),
	)
}

/** Collects observed `MatrixCase` entries for every `(cell, operator, input)` in the `filter` model. */
export function collectTableFilterCases(): readonly MatrixCase[] {
	const columns = createGridSchema().columns
	return COLUMN_CELLS.flatMap((cell) => {
		const column = columns.find((entry) => entry.cell === cell)
		if (column === undefined) throw new Error(`Missing fixture column for cell ${cell}`)
		return FILTER_OPERATORS.flatMap((operator) =>
			(['valid', 'invalid'] as const).map((input) => {
				const filter = buildFilterProbe(column, operator, input === 'valid')
				const outcome = admitsFilter(column, filter) ? 'admitted' : 'refused'
				return {
					label: `filter/${cell}/${operator}/${input}`,
					subject: { surface: 'filter', cell, operator, input },
					observed: { outcome },
				}
			}),
		)
	})
}

/** Builds typed `StateScenario` transitions covering sequential `Grid` manager lifecycles. */
export function buildTableCoreScenarios(): ReadonlyArray<
	StateScenario<CoreGridState, CoreGridEvent, TableCoreHarness>
> {
	return [
		{
			transition: {
				name: 'empty admits one valid row into one-page',
				from: 'empty',
				event: 'row-add',
				to: 'one-page',
			},
			arrange: (harness, from) => harness.arrange(from),
			act: (harness, event) => {
				harness.act(event, 'valid')
			},
			assert: (harness, to) => {
				if (harness.state !== to) throw new Error(`Expected ${to}, received ${harness.state}`)
			},
		},
		{
			transition: {
				name: 'one-page admits a second row under limit 1 into first-page',
				from: 'one-page',
				event: 'row-add',
				to: 'first-page',
			},
			arrange: (harness, from) => harness.arrange(from),
			act: (harness, event) => {
				harness.act(event, 'valid')
			},
			assert: (harness, to) => {
				if (harness.state !== to) throw new Error(`Expected ${to}, received ${harness.state}`)
			},
		},
		{
			transition: {
				name: 'first-page moves to page two into later-page',
				from: 'first-page',
				event: 'page-move',
				to: 'later-page',
			},
			arrange: (harness, from) => harness.arrange(from),
			act: (harness, event) => {
				harness.act(event, 'valid')
			},
			assert: (harness, to) => {
				if (harness.state !== to) throw new Error(`Expected ${to}, received ${harness.state}`)
			},
		},
		{
			transition: {
				name: 'later-page clamps back to one-page when a row is removed',
				from: 'later-page',
				event: 'row-remove',
				to: 'one-page',
			},
			arrange: (harness, from) => harness.arrange(from),
			act: (harness, event) => {
				harness.act(event, 'valid')
			},
			assert: (harness, to) => {
				if (harness.state !== to) throw new Error(`Expected ${to}, received ${harness.state}`)
			},
		},
		{
			transition: {
				name: 'first-page enters filtered-empty when an excluding filter is applied',
				from: 'first-page',
				event: 'filter-exclude',
				to: 'filtered-empty',
			},
			arrange: (harness, from) => harness.arrange(from),
			act: (harness, event) => {
				harness.act(event, 'valid')
			},
			assert: (harness, to) => {
				if (harness.state !== to) throw new Error(`Expected ${to}, received ${harness.state}`)
			},
		},
		{
			transition: {
				name: 'filtered-empty returns to first-page when the active filter clears',
				from: 'filtered-empty',
				event: 'filter-clear',
				to: 'first-page',
			},
			arrange: (harness, from) => harness.arrange(from),
			act: (harness, event) => {
				harness.act(event, 'valid')
			},
			assert: (harness, to) => {
				if (harness.state !== to) throw new Error(`Expected ${to}, received ${harness.state}`)
			},
		},
		{
			transition: {
				name: 'later-page widens limit into one-page',
				from: 'later-page',
				event: 'page-resize',
				to: 'one-page',
			},
			arrange: (harness, from) => harness.arrange(from),
			act: (harness, event) => {
				harness.act(event, 'valid')
			},
			assert: (harness, to) => {
				if (harness.state !== to) throw new Error(`Expected ${to}, received ${harness.state}`)
			},
		},
		{
			transition: {
				name: 'later-page resets all axes into empty on clear',
				from: 'later-page',
				event: 'clear',
				to: 'empty',
			},
			arrange: (harness, from) => harness.arrange(from),
			act: (harness, event) => {
				harness.act(event, 'valid')
			},
			assert: (harness, to) => {
				if (harness.state !== to) throw new Error(`Expected ${to}, received ${harness.state}`)
			},
		},
		{
			transition: {
				name: 'one-page tears down into terminal destroyed',
				from: 'one-page',
				event: 'destroy',
				to: 'destroyed',
			},
			arrange: (harness, from) => harness.arrange(from),
			act: (harness, event) => {
				harness.act(event, 'valid')
			},
			assert: (harness, to) => {
				if (harness.state !== to) throw new Error(`Expected ${to}, received ${harness.state}`)
			},
		},
	]
}

function buildFilterProbe(
	column: GridColumn,
	operator: FilterOperator,
	valid: boolean,
): GridFilter {
	const oversized = 'x'.repeat(STRING_LIMIT + 1)
	if (operator === 'contains') {
		return { column: column.key, operator, text: valid ? 'a' : oversized }
	}
	if (operator === 'between') {
		if (column.cell === 'number') {
			return valid
				? { column: column.key, operator, minimum: 30, maximum: 40 }
				: { column: column.key, operator, minimum: '30', maximum: '40' }
		}
		return {
			column: column.key,
			operator,
			minimum: valid ? 'a' : oversized,
			maximum: valid ? 'z' : oversized,
		}
	}
	const cell: ColumnCell = column.cell
	switch (cell) {
		case 'text':
			return { column: column.key, operator, value: valid ? 'Ada' : 42 }
		case 'number':
			return { column: column.key, operator, value: valid ? 36 : '36' }
		case 'flag':
			return { column: column.key, operator, value: valid ? true : 'true' }
		case 'choice':
			return { column: column.key, operator, value: valid ? 'live' : 'missing' }
	}
}

function readCoreStateValue(name: string): CoreGridState {
	switch (name) {
		case 'empty':
		case 'one-page':
		case 'first-page':
		case 'later-page':
		case 'filtered-empty':
		case 'destroyed':
			return name
		default:
			throw new Error(`Unknown core grid state: ${name}`)
	}
}

function readCoreEventValue(name: string): CoreGridEvent {
	switch (name) {
		case 'row-add':
		case 'row-update':
		case 'row-replace':
		case 'row-move':
		case 'row-remove':
		case 'sort-set':
		case 'sort-remove':
		case 'filter-exclude':
		case 'filter-clear':
		case 'select':
		case 'expand':
		case 'page-move':
		case 'page-resize':
		case 'clear':
		case 'destroy':
			return name
		default:
			throw new Error(`Unknown core grid event: ${name}`)
	}
}

/** Performs no work for standalone manager test fixtures. */
export function noopCallback(): void {
	return undefined
}

/** Returns an empty array for standalone manager test fixtures. */
export function readEmptyArray(): readonly never[] {
	return []
}

/** Returns an empty key set for standalone manager test fixtures. */
export function readEmptyKeySet(): ReadonlySet<GridKey> {
	return new Set<GridKey>()
}

/** Returns zero for standalone pagination test fixtures. */
export function readZero(): number {
	return 0
}

/** Returns one for standalone pagination test fixtures. */
export function readOne(): number {
	return 1
}

/** Returns `undefined` for standalone optional-number test fixtures. */
export function readUndefinedNumber(): number | undefined {
	return undefined
}

/** Creates a complete structural 8-member `EmitterInterface` stub for guard tests. */
export function createCompleteEmitterStub(): Record<string, unknown> {
	return {
		destroyed: false,
		on: () => noopCallback,
		once: () => noopCallback,
		off: noopCallback,
		emit: noopCallback,
		count: readZero,
		clear: noopCallback,
		destroy: noopCallback,
	}
}

/** Creates a partial emitter stub carrying only `emit` for refusal tests. */
export function createPartialEmitterStub(): Record<string, unknown> {
	return { emit: noopCallback }
}
