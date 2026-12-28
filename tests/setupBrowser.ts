import type { MatrixCase, MatrixSubject, StateScenario } from '@orkestrel/test'
import type { GridFilter, GridInterface, GridRow } from '@src/core'
import type { TableBindingInterface } from '@src/browser'
import type {
	BindingLifecycleEvent,
	BindingLifecycleState,
	BindingOwnership,
	FilterFieldColumn,
	FilterFieldComposition,
	FilterFieldEvent,
	FilterFieldPrior,
	FilterFieldText,
	RowPlaceAct,
	RowPlaceFollower,
	RowPlaceView,
} from './setup.js'
import { createRecorder, requireValue, waitForCondition } from '@orkestrel/test'
import { render } from '@orkestrel/test/browser'
import { userEvent } from 'vitest/browser'
import { createGrid, isGridError } from '@src/core'
import { createTableBinding, isTableBindingError, readTable } from '@src/browser'

/** Creates a connected, explicitly keyed native table and its scoped page control.
 * @param authored - Whether to seed native rows.
 * @returns The connected fixture nodes.
 */
export function createNativeTableFixture(authored = false) {
	const root = render(
		'<section><label><input type="checkbox" data-table-page> Select page</label><button data-outside>Filter</button><table data-table-key="id"><caption>People</caption><thead><tr><th data-table-column="id" data-table-cell="text">Reference</th><th data-table-column="name" data-table-cell="text"><button data-table-sort="name">Name</button></th><th data-table-column="age" data-table-cell="number"><button data-table-sort="age">Age</button></th><th>Actions</th></tr></thead><tbody></tbody></table></section>',
	)
	document.body.append(root)
	root.insertAdjacentHTML(
		'beforeend',
		'<nav aria-label="People pages"><output data-table-range>Authored range</output><select aria-label="Rows per page" data-table-limit><option value="">All</option><option value="1">1</option><option value="2">2</option><option value="invalid">Invalid</option></select><button type="button" data-table-move="previous">Previous</button><button type="button" data-table-move="next">Next</button><button type="button" data-table-expand="page">Page details</button></nav>',
	)
	const element = requireValue(root.querySelector('table'))
	const body = requireValue(element.tBodies[0])
	if (authored) {
		for (const row of [
			{ id: 'cedar', name: 'Cedar', age: 30 },
			{ id: 'ash', name: 'Ash', age: 20 },
			{ id: 'birch', name: 'Birch', age: 40 },
		]) {
			const node = body.insertRow()
			node.setAttribute('data-table-key', row.id)
			renderTableFixtureRow(node, row)
		}
	}
	return { root, element, body }
}

/** Patches fixture cells while retaining its checkbox and action button.
 * @param element - The retained data row.
 * @param row - The value to present.
 */
export function renderTableFixtureRow(element: HTMLTableRowElement, row: GridRow): void {
	if (element.cells.length === 0) {
		for (const column of ['id', 'name', 'age'])
			element.insertCell().setAttribute('data-table-column', column)
		element.insertCell().innerHTML =
			'<label><input type="checkbox" data-table-select> Select</label><button data-table-expand>Details</button>'
	}
	for (const cell of element.cells) {
		const column = cell.getAttribute('data-table-column')
		if (column !== null) cell.textContent = String(row[column] ?? '')
	}
}

/** Patches a binding-owned detail cell.
 * @param element - The supplied detail row.
 * @param row - The associated value.
 */
export function renderTableFixtureDetail(element: HTMLTableRowElement, row: GridRow): void {
	requireValue(element.cells[0]).textContent = `Details for ${row['name']}`
}

/** Creates an authored fixture row element carrying its explicit key and cells.
 * @param row - The row values to render.
 * @returns A detached table row element.
 */
export function createTableFixtureRow(row: GridRow): HTMLTableRowElement {
	const element = document.createElement('tr')
	element.setAttribute('data-table-key', String(row['id'] ?? ''))
	renderTableFixtureRow(element, row)
	return element
}

/** Reads data-row identities without counting generated detail rows.
 * @param body - The fixture body.
 * @returns Data keys in body order.
 */
export function readTableFixtureKeys(body: HTMLTableSectionElement): readonly string[] {
	return Array.from(body.rows).flatMap((row) => {
		const key = row.getAttribute('data-table-key')
		return key === null ? [] : [key]
	})
}

/** Controls callback refusal and stop observations in binding tests. */
export class CallbackControl {
	#refused: boolean
	#stopped = false

	constructor(refused = false) {
		this.#refused = refused
	}

	get refused(): boolean {
		return this.#refused
	}

	get stopped(): boolean {
		return this.#stopped
	}

	accept(): void {
		this.#refused = false
	}

	stop(): void {
		this.#stopped = true
	}
}

/** Drives real `TableBinding` and `Grid` instances in Chromium across synchronization states. */
export class TableBrowserHarness {
	readonly #ownership: BindingOwnership
	#root: HTMLElement | undefined
	#element: HTMLTableElement | undefined
	#body: HTMLTableSectionElement | undefined
	#grid: GridInterface | undefined
	#binding: TableBindingInterface | undefined
	#errors = createRecorder<readonly [unknown]>()

	constructor(ownership: BindingOwnership = 'authored') {
		this.#ownership = ownership
	}

	get state(): BindingLifecycleState {
		if (this.#binding === undefined || this.#binding.destroyed) return 'destroyed'
		if (this.#grid === undefined) return 'destroyed'
		if (this.#grid.count === 0) return 'empty'
		if (this.#grid.pagination.limit === undefined || this.#grid.pagination.count <= 1) {
			return 'bound'
		}
		return this.#grid.pagination.page > 1 ? 'tail' : 'paged'
	}

	get binding(): TableBindingInterface {
		return requireValue(this.#binding, 'Harness binding has not been arranged')
	}

	get grid(): GridInterface {
		return requireValue(this.#grid, 'Harness grid has not been arranged')
	}

	async arrange(state: BindingLifecycleState): Promise<void> {
		this.destroy()
		const authored = this.#ownership === 'authored'
		const fixture = createNativeTableFixture(authored)
		const headerRow = requireValue(fixture.element.tHead?.rows[0])
		const idHeader = requireValue(headerRow.cells[0])
		idHeader.insertAdjacentHTML(
			'beforeend',
			'<button type="button" data-table-sort="missing">Missing</button>',
		)
		const projection = readTable(fixture.element)
		const seedRows = [
			{ id: 'cedar', name: 'Cedar', age: 30 },
			{ id: 'ash', name: 'Ash', age: 20 },
			{ id: 'birch', name: 'Birch', age: 40 },
		]
		const grid = createGrid(projection.schema, {
			rows: authored ? projection.rows : seedRows,
			...(state === 'bound' ? {} : { limit: 2 }),
		})
		if (state === 'tail') grid.pagination.move(2)
		if (state === 'empty') grid.filter.set({ column: 'name', operator: 'contains', text: 'zzz' })

		this.#errors = createRecorder<readonly [unknown]>()
		const binding = createTableBinding(fixture.element, grid, {
			scope: fixture.root,
			...(authored ? {} : { row: renderTableFixtureRow }),
			detail: renderTableFixtureDetail,
			on: { error: this.#errors.handler },
			error: this.#errors.handler,
		})

		this.#root = fixture.root
		this.#element = fixture.element
		this.#body = fixture.body
		this.#grid = grid
		this.#binding = binding

		await waitForCondition(
			'initial binding render settles',
			() => this.#element !== undefined && this.#binding !== undefined,
		)
		if (state === 'destroyed') binding.destroy()
	}

	async act(
		event: BindingLifecycleEvent,
		input: 'valid' | 'prevented' | 'fault' = 'valid',
	): Promise<string> {
		const binding = this.binding
		const grid = this.grid
		const root = requireValue(this.#root)
		const element = requireValue(this.#element)
		const body = requireValue(this.#body)
		const before = this.state
		this.#errors.clear()

		if (before === 'destroyed') {
			await this.#dispatchAction(event, input, root, element, body, grid, binding, before)
			return 'ignored'
		}

		const result = await this.#dispatchAction(
			event,
			input,
			root,
			element,
			body,
			grid,
			binding,
			before,
		)
		return result
	}

	destroy(): void {
		this.#binding?.destroy()
		this.#grid?.destroy()
		this.#root?.remove()
		this.#binding = undefined
		this.#grid = undefined
		this.#root = undefined
		this.#element = undefined
		this.#body = undefined
	}

	async #dispatchAction(
		event: BindingLifecycleEvent,
		input: 'valid' | 'prevented' | 'fault',
		root: HTMLElement,
		element: HTMLTableElement,
		body: HTMLTableSectionElement,
		grid: GridInterface,
		binding: TableBindingInterface,
		before: BindingLifecycleState,
	): Promise<string> {
		switch (event) {
			case 'click-move': {
				const target = requireValue(
					root.querySelector<HTMLButtonElement>(
						before === 'tail' ? '[data-table-move="previous"]' : '[data-table-move="next"]',
					),
				)
				if (before === 'bound' || before === 'empty' || before === 'destroyed') {
					target.click()
					return 'ignored'
				}
				const expectedPage = before === 'tail' ? 1 : 2
				await userEvent.click(target)
				await waitForCondition('moved page', () => grid.pagination.page === expectedPage)
				binding.refresh()
				return 'applied'
			}
			case 'change-limit': {
				const select = requireValue(root.querySelector<HTMLSelectElement>('[data-table-limit]'))
				const nextValue =
					input === 'fault' ? 'invalid' : before === 'paged' || before === 'tail' ? '' : '2'
				if (before === 'destroyed') {
					select.value = nextValue
					select.dispatchEvent(new Event('change', { bubbles: true }))
					return 'ignored'
				}
				if (input === 'fault') {
					await userEvent.selectOptions(select, 'invalid')
					await waitForCondition('limit error', () => this.#errors.count > 0)
					return 'refused'
				}
				await userEvent.selectOptions(select, nextValue)
				await waitForCondition('limit changed', () =>
					nextValue === '' ? grid.pagination.limit === undefined : grid.pagination.limit === 2,
				)
				binding.refresh()
				return 'applied'
			}
			case 'click-sort': {
				const selector =
					input === 'fault' ? 'button[data-table-sort="missing"]' : 'button[data-table-sort="name"]'
				const button = requireValue(element.querySelector<HTMLButtonElement>(selector))
				if (before === 'destroyed') {
					button.click()
					return 'ignored'
				}
				if (input === 'prevented') {
					binding.emitter.once('sort', (custom) => custom.preventDefault())
					await userEvent.click(button)
					return 'rejected'
				}
				if (input === 'fault') {
					await userEvent.click(button)
					await waitForCondition('sort fault error', () => this.#errors.count > 0)
					return 'refused'
				}
				await userEvent.click(button)
				await waitForCondition('sort applied', () => grid.sort.orders().length > 0)
				binding.refresh()
				return 'applied'
			}
			case 'click-expand': {
				if (before === 'empty' || before === 'destroyed') {
					const pageButton = requireValue(
						root.querySelector<HTMLButtonElement>('[data-table-expand="page"]'),
					)
					pageButton.click()
					return 'ignored'
				}
				const rowButton = requireValue(
					body.querySelector<HTMLButtonElement>(
						'button[data-table-expand]:not([data-table-expand="page"])',
					),
				)
				if (input === 'prevented') {
					binding.emitter.once('expand', (custom) => custom.preventDefault())
					await userEvent.click(rowButton)
					return 'rejected'
				}
				if (input === 'fault') {
					binding.emitter.once('expand', () => {
						throw new Error('expand fault')
					})
					await userEvent.click(rowButton)
					await waitForCondition('expand fault error', () => this.#errors.count > 0)
					binding.refresh()
					return 'refused'
				}
				await userEvent.click(rowButton)
				await waitForCondition('row expanded', () => grid.expansion.keys.size > 0)
				binding.refresh()
				return 'applied'
			}
			case 'change-select': {
				const pageSelect = requireValue(
					root.querySelector<HTMLInputElement>('input[type="checkbox"][data-table-page]'),
				)
				if (before === 'empty' || before === 'destroyed') {
					pageSelect.click()
					return 'ignored'
				}
				await userEvent.click(pageSelect)
				await waitForCondition('page selected', () => grid.selection.keys.size > 0)
				binding.refresh()
				return 'applied'
			}
			case 'dom-mutate': {
				if (body.rows.length === 0) {
					const inserted = body.insertRow()
					inserted.setAttribute('data-table-key', 'elm')
					renderTableFixtureRow(inserted, { id: 'elm', name: 'Elm', age: 25 })
					if (input === 'fault') {
						requireValue(inserted.querySelector('[data-table-column="age"]')).textContent = 'bad'
					}
					await waitForCondition('body mutation observed', () => inserted.isConnected)
					binding.refresh()
					if (before === 'destroyed' || this.#ownership === 'model') return 'ignored'
					return this.#errors.count > 0 ? 'refused' : 'applied'
				}
				const targetRow = requireValue(body.rows[0])
				const ageCell = requireValue(targetRow.querySelector('[data-table-column="age"]'))
				ageCell.textContent = input === 'fault' ? 'bad' : '31'
				await waitForCondition('cell mutation observed', () => ageCell.isConnected)
				binding.refresh()
				if (before === 'destroyed' || this.#ownership === 'model') return 'ignored'
				return this.#errors.count > 0 ? 'refused' : 'applied'
			}
			case 'dom-insert-hidden': {
				if (before === 'destroyed' || this.#ownership === 'model') return 'ignored'
				const hidden = Array.from(body.rows).find((row) => row.hidden)
				if (hidden === undefined) return 'ignored'
				const inserted = document.createElement('tr')
				inserted.setAttribute('data-table-key', 'elm')
				renderTableFixtureRow(inserted, { id: 'elm', name: 'Elm', age: 25 })
				if (input === 'fault') {
					requireValue(inserted.querySelector('[data-table-column="age"]')).textContent = 'bad'
				}
				body.insertBefore(inserted, hidden)
				await waitForCondition('inserted row observed', () => inserted.isConnected)
				binding.refresh()
				return this.#errors.count > 0 ? 'refused' : 'applied'
			}
			case 'dom-remove-hidden': {
				if (before === 'destroyed' || this.#ownership === 'model') return 'ignored'
				const hidden = Array.from(body.rows).find((row) => row.hidden)
				if (hidden === undefined) return 'ignored'
				hidden.remove()
				await waitForCondition('removed row leaves body', () => !hidden.isConnected)
				binding.refresh()
				return this.#errors.count > 0 ? 'refused' : 'applied'
			}
			case 'filter-empty': {
				if (before === 'destroyed') return 'ignored'
				const hadRows = grid.count > 0
				grid.filter.set({ column: 'name', operator: 'contains', text: 'zzz' })
				binding.refresh()
				return hadRows ? 'applied' : 'ignored'
			}
			case 'filter-clear': {
				if (before === 'destroyed') return 'ignored'
				const hadFilter = grid.filter.filters().length > 0
				grid.filter.remove()
				binding.refresh()
				return hadFilter ? 'applied' : 'ignored'
			}
			case 'destroy': {
				binding.destroy()
				return before === 'destroyed' ? 'ignored' : 'applied'
			}
		}
	}
}

/** Opens a `TableBrowserHarness` in the requested row-ownership mode. */
export function createTableBrowserHarness(
	ownership: BindingOwnership = 'authored',
): TableBrowserHarness {
	return new TableBrowserHarness(ownership)
}

/** Drives one real `TableBinding` subject in the browser and returns its observed `MatrixCase`. */
export async function driveTableBrowserCase(subject: MatrixSubject): Promise<MatrixCase> {
	const from = readBindingState(String(subject.from))
	const event = readBindingEvent(String(subject.event))
	const ownership: BindingOwnership = subject.ownership === 'model' ? 'model' : 'authored'
	const input =
		subject.input === 'prevented' ? 'prevented' : subject.input === 'fault' ? 'fault' : 'valid'
	const harness = createTableBrowserHarness(ownership)
	try {
		await harness.arrange(from)
		const outcome = await harness.act(event, input)
		return {
			label: `${ownership}/${from}/${event}/${input}`,
			subject,
			observed: { to: harness.state, outcome },
		}
	} finally {
		harness.destroy()
	}
}

/** Drives a population of `TableBinding` subjects sequentially in the browser. */
export async function collectTableBrowserCases(
	subjects: readonly MatrixSubject[],
): Promise<readonly MatrixCase[]> {
	const cases: MatrixCase[] = []
	for (const subject of subjects) {
		cases.push(await driveTableBrowserCase(subject))
	}
	return cases
}

/** Drives one `filter-field` subject against a real `TableBinding` and returns its `MatrixCase`. */
export function driveTableFilterFieldCase(subject: MatrixSubject): MatrixCase {
	if (!isFilterFieldEvent(subject.event)) {
		throw new Error(`Unknown filter-field event: ${String(subject.event)}`)
	}
	if (!isFilterFieldComposition(subject.composition)) {
		throw new Error(`Unknown filter-field composition: ${String(subject.composition)}`)
	}
	if (!isFilterFieldPrior(subject.prior)) {
		throw new Error(`Unknown filter-field prior: ${String(subject.prior)}`)
	}
	if (!isFilterFieldText(subject.text)) {
		throw new Error(`Unknown filter-field text: ${String(subject.text)}`)
	}
	if (!isFilterFieldColumn(subject.column)) {
		throw new Error(`Unknown filter-field column: ${String(subject.column)}`)
	}
	const event = subject.event
	const composition = subject.composition
	const prior = subject.prior
	const text = subject.text
	const column = subject.column
	const { root, element } = createNativeTableFixture()
	const field = document.createElement('input')
	field.type = 'text'
	field.setAttribute(
		'data-table-filter',
		column === 'declared' ? 'name' : column === 'absent' ? 'missing' : 'age',
	)
	root.prepend(field)
	const projection = readTable(element)
	const grid = createGrid(projection.schema, {
		rows: [
			{ id: 'c1', name: 'Cedar', age: 30 },
			{ id: 'c2', name: 'Cedar', age: 20 },
			{ id: 'b1', name: 'Birch', age: 40 },
			{ id: 'b2', name: 'Birch', age: 50 },
		],
		limit: 1,
	})
	if (prior === 'same') {
		grid.filter.set({ column: 'name', operator: 'contains', text: 'r' })
	} else if (prior === 'other') {
		grid.filter.set({ column: 'name', operator: 'contains', text: 'e' })
	} else if (prior === 'equals') {
		grid.filter.set({ column: 'name', operator: 'equals', value: 'Cedar' })
	}
	grid.pagination.move(2)
	const errors = createRecorder<readonly [unknown]>()
	const filters = createRecorder<readonly [readonly GridFilter[]]>()
	grid.emitter.on('filter', filters.handler)
	const binding = createTableBinding(element, grid, {
		scope: root,
		row: renderTableFixtureRow,
		on: { error: errors.handler },
	})
	try {
		if (composition === 'active') {
			field.dispatchEvent(new CompositionEvent('compositionstart', { bubbles: true }))
		}
		field.value = text === 'empty' ? '' : text === 'equal' ? 'r ' : text === 'changed' ? 'B' : '   '
		if (event === 'input') {
			field.dispatchEvent(
				new InputEvent('input', { bubbles: true, isComposing: composition === 'active' }),
			)
		} else {
			field.dispatchEvent(new CompositionEvent('compositionend', { bubbles: true }))
		}
		const outcome = errors.count > 0 ? 'refused' : filters.count > 0 ? 'applied' : 'ignored'
		const page =
			grid.pagination.page === 1
				? 'first'
				: grid.pagination.page === 2
					? 'kept'
					: String(grid.pagination.page)
		const active = grid.filter.filter('name')
		const filter =
			active === undefined
				? 'absent'
				: active.operator === 'equals' && active.value === 'Cedar'
					? 'equals'
					: active.operator === 'contains' && active.text === 'r'
						? 'same'
						: active.operator === 'contains' && active.text === 'e'
							? 'other'
							: active.operator === 'contains' && active.text === 'B'
								? 'changed'
								: 'unexpected'
		const count = errors.count === 0 ? 'zero' : errors.count === 1 ? 'one' : String(errors.count)
		const code =
			errors.count === 0
				? 'absent'
				: errors.calls
						.map(([error]) =>
							isTableBindingError(error) ? error.code : isGridError(error) ? error.code : 'UNKNOWN',
						)
						.join(',')
		return {
			label: `filter-field/${event}/${composition}/${prior}/${text}/${column}`,
			subject,
			observed: { outcome, page, filter, errors: count, code },
		}
	} finally {
		binding.destroy()
		grid.destroy()
		root.remove()
	}
}

/** Collects observed `MatrixCase` entries for every `filter-field` subject in the browser. */
export function collectTableFilterFieldCases(
	subjects: readonly MatrixSubject[],
): readonly MatrixCase[] {
	return subjects.map((subject) => driveTableFilterFieldCase(subject))
}

/** Drives one `row-place` subject against an authored `TableBinding` and returns its `MatrixCase`. */
export function driveTableRowPlaceCase(subject: MatrixSubject): MatrixCase {
	if (!isRowPlaceAct(subject.act)) {
		throw new Error(`Unknown row-place act: ${String(subject.act)}`)
	}
	if (!isRowPlaceFollower(subject.follower)) {
		throw new Error(`Unknown row-place follower: ${String(subject.follower)}`)
	}
	if (!isRowPlaceView(subject.view)) {
		throw new Error(`Unknown row-place view: ${String(subject.view)}`)
	}
	const act = subject.act
	const follower = subject.follower
	const view = subject.view
	const { root, element, body } = createNativeTableFixture(true)
	const cedar = requireValue(body.rows[0])
	const ash = requireValue(body.rows[1])
	const birch = requireValue(body.rows[2])
	const projection = readTable(element)
	const grid = createGrid(projection.schema, { rows: projection.rows })
	const binding = createTableBinding(element, grid, { detail: renderTableFixtureDetail })
	try {
		const setup = arrangeRowPlaceSubject(grid, binding, view, follower, act, { cedar, ash, birch })
		const target =
			act === 'insert' ? createTableFixtureRow({ id: 'elm', name: 'Elm', age: 25 }) : setup.moved
		if (setup.before === null) body.append(target)
		else body.insertBefore(target, setup.before)
		binding.refresh()
		const storeKeys = grid.rows.rows().map((row) => String(row['id']))
		const viewKeys = grid.view.map((row) => String(row['id']))
		const sorted = view !== 'sorted' || viewKeys.join(',') === [...storeKeys].toSorted().join(',')
		const subjectKey = act === 'insert' ? 'elm' : setup.movedKey
		const position = storeKeys.indexOf(subjectKey)
		const place = !sorted
			? 'unsorted'
			: setup.followerKey !== undefined && storeKeys[position + 1] === setup.followerKey
				? 'before'
				: position === storeKeys.length - 1
					? 'end'
					: `index-${position}`
		return {
			label: `row-place/${act}/${follower}/${view}`,
			subject,
			observed: { place },
		}
	} finally {
		binding.destroy()
		grid.destroy()
		root.remove()
	}
}

/** Collects observed `MatrixCase` entries for every `row-place` subject in the browser. */
export function collectTableRowPlaceCases(
	subjects: readonly MatrixSubject[],
): readonly MatrixCase[] {
	return subjects.map((subject) => driveTableRowPlaceCase(subject))
}

/** Builds typed `StateScenario` transitions covering `TableBinding` synchronization paths. */
export function buildTableBrowserScenarios(): ReadonlyArray<
	StateScenario<BindingLifecycleState, BindingLifecycleEvent, TableBrowserHarness>
> {
	return [
		{
			transition: {
				name: 'bound enters paged on limit change',
				from: 'bound',
				event: 'change-limit',
				to: 'paged',
			},
			arrange: (harness) => harness.arrange('bound'),
			act: async (harness) => {
				await harness.act('change-limit', 'valid')
			},
			assert: (harness, to) => {
				if (harness.state !== to) throw new Error(`Expected ${to}, received ${harness.state}`)
			},
		},
		{
			transition: {
				name: 'paged advances to tail on next move click',
				from: 'paged',
				event: 'click-move',
				to: 'tail',
			},
			arrange: (harness) => harness.arrange('paged'),
			act: async (harness) => {
				await harness.act('click-move', 'valid')
			},
			assert: (harness, to) => {
				if (harness.state !== to) throw new Error(`Expected ${to}, received ${harness.state}`)
			},
		},
		{
			transition: {
				name: 'tail returns to paged on previous move click',
				from: 'tail',
				event: 'click-move',
				to: 'paged',
			},
			arrange: (harness) => harness.arrange('tail'),
			act: async (harness) => {
				await harness.act('click-move', 'valid')
			},
			assert: (harness, to) => {
				if (harness.state !== to) throw new Error(`Expected ${to}, received ${harness.state}`)
			},
		},
		{
			transition: {
				name: 'paged unpages into bound on empty limit selection',
				from: 'paged',
				event: 'change-limit',
				to: 'bound',
			},
			arrange: (harness) => harness.arrange('paged'),
			act: async (harness) => {
				await harness.act('change-limit', 'valid')
			},
			assert: (harness, to) => {
				if (harness.state !== to) throw new Error(`Expected ${to}, received ${harness.state}`)
			},
		},
		{
			transition: {
				name: 'paged enters empty when filtered to zero rows',
				from: 'paged',
				event: 'filter-empty',
				to: 'empty',
			},
			arrange: (harness) => harness.arrange('paged'),
			act: async (harness) => {
				await harness.act('filter-empty', 'valid')
			},
			assert: (harness, to) => {
				if (harness.state !== to) throw new Error(`Expected ${to}, received ${harness.state}`)
			},
		},
		{
			transition: {
				name: 'empty restores paged view when active filter clears',
				from: 'empty',
				event: 'filter-clear',
				to: 'paged',
			},
			arrange: (harness) => harness.arrange('empty'),
			act: async (harness) => {
				await harness.act('filter-clear', 'valid')
			},
			assert: (harness, to) => {
				if (harness.state !== to) throw new Error(`Expected ${to}, received ${harness.state}`)
			},
		},
		{
			transition: {
				name: 'paged admits a row inserted before a hidden row and stays paged',
				from: 'paged',
				event: 'dom-insert-hidden',
				to: 'paged',
			},
			arrange: (harness) => harness.arrange('paged'),
			act: async (harness) => {
				await harness.act('dom-insert-hidden', 'valid')
			},
			assert: (harness, to) => {
				if (harness.state !== to) throw new Error(`Expected ${to}, received ${harness.state}`)
			},
		},
		{
			transition: {
				name: 'paged drops a removed hidden row and enters bound',
				from: 'paged',
				event: 'dom-remove-hidden',
				to: 'bound',
			},
			arrange: (harness) => harness.arrange('paged'),
			act: async (harness) => {
				await harness.act('dom-remove-hidden', 'valid')
			},
			assert: (harness, to) => {
				if (harness.state !== to) throw new Error(`Expected ${to}, received ${harness.state}`)
			},
		},
		{
			transition: {
				name: 'bound releases resources into terminal destroyed',
				from: 'bound',
				event: 'destroy',
				to: 'destroyed',
			},
			arrange: (harness) => harness.arrange('bound'),
			act: async (harness) => {
				await harness.act('destroy', 'valid')
			},
			assert: (harness, to) => {
				if (harness.state !== to || !harness.binding.destroyed) {
					throw new Error('Expected binding to enter terminal destroyed state')
				}
			},
		},
	]
}

function readBindingState(name: string): BindingLifecycleState {
	switch (name) {
		case 'bound':
		case 'paged':
		case 'tail':
		case 'empty':
		case 'destroyed':
			return name
		default:
			throw new Error(`Unknown binding state: ${name}`)
	}
}

function readBindingEvent(name: string): BindingLifecycleEvent {
	switch (name) {
		case 'click-move':
		case 'change-limit':
		case 'click-sort':
		case 'click-expand':
		case 'change-select':
		case 'dom-mutate':
		case 'dom-insert-hidden':
		case 'dom-remove-hidden':
		case 'filter-empty':
		case 'filter-clear':
		case 'destroy':
			return name
		default:
			throw new Error(`Unknown binding event: ${name}`)
	}
}

function isFilterFieldEvent(value: unknown): value is FilterFieldEvent {
	return value === 'input' || value === 'compositionend'
}

function isFilterFieldComposition(value: unknown): value is FilterFieldComposition {
	return value === 'idle' || value === 'active'
}

function isFilterFieldPrior(value: unknown): value is FilterFieldPrior {
	return value === 'absent' || value === 'same' || value === 'other' || value === 'equals'
}

function isFilterFieldText(value: unknown): value is FilterFieldText {
	return value === 'empty' || value === 'equal' || value === 'changed' || value === 'spaces'
}

function isFilterFieldColumn(value: unknown): value is FilterFieldColumn {
	return value === 'declared' || value === 'absent' || value === 'refused'
}

function isRowPlaceAct(value: unknown): value is RowPlaceAct {
	return value === 'insert' || value === 'move'
}

function isRowPlaceFollower(value: unknown): value is RowPlaceFollower {
	return value === 'shown' || value === 'hidden' || value === 'detail' || value === 'none'
}

function isRowPlaceView(value: unknown): value is RowPlaceView {
	return value === 'whole' || value === 'filtered' || value === 'paged' || value === 'sorted'
}

function arrangeRowPlaceSubject(
	grid: GridInterface,
	binding: TableBindingInterface,
	view: RowPlaceView,
	follower: RowPlaceFollower,
	act: RowPlaceAct,
	nodes: {
		readonly cedar: HTMLTableRowElement
		readonly ash: HTMLTableRowElement
		readonly birch: HTMLTableRowElement
	},
): {
	readonly before: Element | null
	readonly followerKey: string | undefined
	readonly moved: HTMLTableRowElement
	readonly movedKey: string
} {
	if (view === 'whole') {
		if (follower === 'shown') {
			return { before: nodes.ash, followerKey: 'ash', moved: nodes.birch, movedKey: 'birch' }
		}
		if (follower === 'detail') {
			grid.expansion.expand('birch')
			binding.refresh()
			return {
				before: requireValue(nodes.birch.nextElementSibling),
				followerKey: undefined,
				moved: nodes.cedar,
				movedKey: 'cedar',
			}
		}
		return { before: null, followerKey: undefined, moved: nodes.cedar, movedKey: 'cedar' }
	}
	if (view === 'filtered') {
		if (follower === 'shown') {
			grid.filter.set({ column: 'name', operator: 'contains', text: 'r' })
			binding.refresh()
			return act === 'insert'
				? { before: nodes.birch, followerKey: 'birch', moved: nodes.birch, movedKey: 'birch' }
				: { before: nodes.cedar, followerKey: 'cedar', moved: nodes.birch, movedKey: 'birch' }
		}
		grid.filter.set({ column: 'name', operator: 'contains', text: 'Ash' })
		if (follower === 'detail') grid.expansion.expand('ash')
		binding.refresh()
		if (follower === 'hidden') {
			return act === 'insert'
				? { before: nodes.birch, followerKey: 'birch', moved: nodes.birch, movedKey: 'birch' }
				: { before: nodes.cedar, followerKey: 'cedar', moved: nodes.birch, movedKey: 'birch' }
		}
		if (follower === 'detail') {
			return {
				before: requireValue(nodes.ash.nextElementSibling),
				followerKey: 'cedar',
				moved: nodes.birch,
				movedKey: 'birch',
			}
		}
		return { before: null, followerKey: undefined, moved: nodes.cedar, movedKey: 'cedar' }
	}
	if (view === 'paged') {
		if (follower === 'shown') {
			grid.pagination.resize(2)
			binding.refresh()
			return act === 'insert'
				? { before: nodes.ash, followerKey: 'ash', moved: nodes.ash, movedKey: 'ash' }
				: { before: nodes.cedar, followerKey: 'cedar', moved: nodes.ash, movedKey: 'ash' }
		}
		grid.pagination.resize(1)
		if (follower === 'detail') grid.expansion.expand('cedar')
		binding.refresh()
		if (follower === 'hidden') {
			return act === 'insert'
				? { before: nodes.birch, followerKey: 'birch', moved: nodes.birch, movedKey: 'birch' }
				: { before: nodes.ash, followerKey: 'ash', moved: nodes.birch, movedKey: 'birch' }
		}
		if (follower === 'detail') {
			return {
				before: requireValue(nodes.cedar.nextElementSibling),
				followerKey: 'ash',
				moved: nodes.birch,
				movedKey: 'birch',
			}
		}
		return { before: null, followerKey: undefined, moved: nodes.cedar, movedKey: 'cedar' }
	}
	grid.sort.set({ column: 'name', direction: 'ascending' })
	if (follower === 'detail') grid.expansion.expand('cedar')
	binding.refresh()
	if (follower === 'shown') {
		return act === 'insert'
			? { before: nodes.birch, followerKey: 'birch', moved: nodes.birch, movedKey: 'birch' }
			: { before: nodes.ash, followerKey: 'ash', moved: nodes.birch, movedKey: 'birch' }
	}
	if (follower === 'detail') {
		return {
			before: requireValue(nodes.cedar.nextElementSibling),
			followerKey: undefined,
			moved: nodes.ash,
			movedKey: 'ash',
		}
	}
	return { before: null, followerKey: undefined, moved: nodes.cedar, movedKey: 'cedar' }
}
