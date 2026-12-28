import type { GridFilter } from '@src/core'
import type { GridExpansion } from '@src/browser'
import { STRING_LIMIT } from '@orkestrel/contract'
import {
	createRecorder,
	filterMatrixDistinct,
	filterMatrixRows,
	parseMatrix,
	requireValue,
	scanMatrixCases,
	scanMatrixIdle,
	waitForCondition,
	waitForDelay,
} from '@orkestrel/test'
import { createGrid, isGridError } from '@src/core'
import { createTableBinding, readTable, TableBindingError, isTableBindingError } from '@src/browser'
import { userEvent } from 'vitest/browser'
import { describe, expect, it } from 'vitest'
import tableMatrixMarkdown from '../../fixtures/matrices/table.md?raw'
import {
	matchTextLoosely,
	TABLE_FILTER_FIELD_SUBJECTS,
	TABLE_ROW_PLACE_SUBJECTS,
} from '../../setup.js'
import {
	CallbackControl,
	collectTableFilterFieldCases,
	collectTableRowPlaceCases,
	createNativeTableFixture,
	createTableFixtureRow,
	readTableFixtureKeys,
	renderTableFixtureDetail,
	renderTableFixtureRow,
} from '../../setupBrowser.js'

describe('TableBinding', () => {
	it('moves native pages by keyboard and hands focus across both bounds', async () => {
		const { root, element } = createNativeTableFixture(true)
		const projection = readTable(element)
		const grid = createGrid(projection.schema, { rows: projection.rows, limit: 2 })
		const binding = createTableBinding(element, grid, { scope: root })
		try {
			const previous = requireValue(
				root.querySelector<HTMLButtonElement>('[data-table-move="previous"]'),
			)
			const next = requireValue(root.querySelector<HTMLButtonElement>('[data-table-move="next"]'))
			const limit = requireValue(root.querySelector<HTMLSelectElement>('[data-table-limit]'))
			expect(previous.disabled).toBe(true)
			expect(next.disabled).toBe(false)
			expect(limit.value).toBe('2')
			await userEvent.click(limit)
			await userEvent.keyboard('{Escape}')
			await userEvent.tab()
			expect(document.activeElement).toBe(next)
			await userEvent.keyboard('{Enter}')
			await waitForCondition('last page', () => next.disabled)
			expect(grid.pagination.page).toBe(2)
			expect(document.activeElement).toBe(previous)
			await userEvent.keyboard('{Enter}')
			await waitForCondition('first page', () => previous.disabled)
			expect(grid.pagination.page).toBe(1)
			expect(document.activeElement).toBe(next)
			grid.filter.set({ column: 'name', operator: 'contains', text: 'absent' })
			binding.refresh()
			expect(previous.disabled).toBe(true)
			expect(next.disabled).toBe(true)
			expect(document.activeElement).toBe(element)
		} finally {
			binding.destroy()
			grid.destroy()
			root.remove()
		}
	})

	it('resizes through native controls and announces changed ranges only after clearing', async () => {
		const { root, element } = createNativeTableFixture(true)
		const projection = readTable(element)
		const grid = createGrid(projection.schema, { rows: projection.rows, limit: 2 })
		const binding = createTableBinding(element, grid, { scope: root })
		const output = requireValue(root.querySelector('output'))
		const mutations = createRecorder<readonly [readonly MutationRecord[]]>()
		const observer = new MutationObserver(mutations.handler)
		try {
			await waitForCondition('initial range', () => output.value === '1 to 2 of 3')
			observer.observe(output, { childList: true, characterData: true, subtree: true })
			grid.selection.select('ash')
			grid.sort.set({ column: 'age', direction: 'ascending' })
			binding.refresh()
			await waitForDelay()
			expect(mutations.count).toBe(0)
			expect(observer.takeRecords()).toHaveLength(0)
			grid.pagination.move(2)
			binding.refresh()
			expect(output.value).toBe('')
			await waitForCondition('last range', () => output.value === '3 to 3 of 3')
			const limit = requireValue(root.querySelector<HTMLSelectElement>('[data-table-limit]'))
			await userEvent.selectOptions(limit, '1')
			await waitForCondition(
				'resized range',
				() => grid.pagination.limit === 1 && limit.value === '1',
			)
			expect(grid.pagination.page).toBe(3)
			await userEvent.selectOptions(limit, '')
			await waitForCondition('unpaged range', () => output.value === '1 to 3 of 3')
			expect(grid.pagination.limit).toBeUndefined()
			grid.filter.set({ column: 'name', operator: 'contains', text: 'absent' })
			binding.refresh()
			await waitForCondition('empty range', () => output.value === '0 to 0 of 0')
			grid.filter.remove()
			binding.refresh()
			binding.destroy()
			await waitForDelay()
			expect(output.value).toBe('Authored range')
			expect(limit.value).toBe('')
		} finally {
			observer.disconnect()
			binding.destroy()
			grid.destroy()
			root.remove()
		}
	})

	it('describes ranges and contains malformed limits and foreign controls', async () => {
		const { root, element, body } = createNativeTableFixture(true)
		const projection = readTable(element)
		const grid = createGrid(projection.schema, { rows: projection.rows, limit: 2 })
		const errors = createRecorder()
		const binding = createTableBinding(element, grid, {
			scope: root,
			describe: {
				range: ({ first, last, count, page, pages }) =>
					`${first}–${last}/${count}; ${page}/${pages}`,
			},
			on: { error: errors.handler },
		})
		try {
			const output = requireValue(root.querySelector('output'))
			await waitForCondition('localized range', () => output.value === '1–2/3; 1/2')
			const limit = requireValue(root.querySelector<HTMLSelectElement>('[data-table-limit]'))
			await userEvent.selectOptions(limit, 'invalid')
			expect(errors.count).toBe(1)
			expect(grid.pagination.limit).toBe(2)
			const nested = document.createElement('table')
			nested.innerHTML =
				'<caption><button data-table-move="next">Foreign page</button><button data-table-expand="page" aria-expanded="authored">Foreign details</button></caption>'
			requireValue(body.rows[0]).insertCell().append(nested)
			await userEvent.click(requireValue(nested.querySelector('button')))
			expect(grid.pagination.page).toBe(1)
			binding.refresh()
			expect(nested.querySelector('[data-table-expand]')?.getAttribute('aria-expanded')).toBe(
				'authored',
			)
		} finally {
			binding.destroy()
			grid.destroy()
			root.remove()
		}
	})

	it('toggles only visible expansion keys with a fixed label and stable detail rows', async () => {
		const { root, element, body } = createNativeTableFixture(true)
		const projection = readTable(element)
		const grid = createGrid(projection.schema, { rows: projection.rows, limit: 2 })
		grid.expansion.expand('birch')
		const binding = createTableBinding(element, grid, {
			scope: root,
			detail: renderTableFixtureDetail,
		})
		try {
			const button = requireValue(
				root.querySelector<HTMLButtonElement>('[data-table-expand="page"]'),
			)
			expect(button.getAttribute('aria-expanded')).toBe('false')
			await userEvent.click(button)
			await waitForCondition('expanded page', () => button.getAttribute('aria-expanded') === 'true')
			expect([...grid.expansion.keys]).toEqual(['birch', 'cedar', 'ash'])
			expect(button.textContent).toBe('Page details')
			const detail = requireValue(body.rows[1])
			const id = detail.id
			await userEvent.keyboard('{Enter}')
			await waitForCondition(
				'collapsed page',
				() => button.getAttribute('aria-expanded') === 'false',
			)
			expect([...grid.expansion.keys]).toEqual(['birch'])
			expect(detail.isConnected).toBe(false)
			await userEvent.keyboard('{Enter}')
			await waitForCondition('retained detail', () => body.rows[1] === detail)
			expect(detail.id).toBe(id)
			grid.pagination.move(2)
			binding.refresh()
			expect(button.getAttribute('aria-expanded')).toBe('true')
			await userEvent.click(button)
			expect([...grid.expansion.keys]).toEqual(['cedar', 'ash'])
			grid.filter.set({ column: 'name', operator: 'contains', text: 'absent' })
			binding.refresh()
			expect(button.getAttribute('aria-expanded')).toBe('false')
			expect(button.disabled).toBe(true)
			binding.destroy()
			expect(button.hasAttribute('aria-expanded')).toBe(false)
			expect(button.disabled).toBe(false)
		} finally {
			binding.destroy()
			grid.destroy()
			root.remove()
		}
	})

	it('emits one cancelable expand request per row and page toggle and changes nothing when prevented', async () => {
		const { root, element, body } = createNativeTableFixture(true)
		const projection = readTable(element)
		const grid = createGrid(projection.schema, { rows: projection.rows, limit: 2 })
		const binding = createTableBinding(element, grid, {
			scope: root,
			detail: renderTableFixtureDetail,
		})
		const requests = createRecorder<readonly [readonly GridExpansion[], boolean]>()
		binding.emitter.on('expand', (event) => requests.handler(event.detail, event.cancelable))
		try {
			const page = requireValue(root.querySelector<HTMLButtonElement>('[data-table-expand="page"]'))
			const row = requireValue(
				body.rows[0]?.querySelector<HTMLButtonElement>('[data-table-expand]'),
			)
			const before = Array.from(body.rows)
			binding.emitter.once('expand', (event) => event.preventDefault())
			await userEvent.click(row)
			binding.emitter.once('expand', (event) => event.preventDefault())
			await userEvent.click(page)
			expect(requests.calls).toEqual([
				[[{ key: 'cedar', expanded: true }], true],
				[
					[
						{ key: 'cedar', expanded: true },
						{ key: 'ash', expanded: true },
					],
					true,
				],
			])
			expect([...grid.expansion.keys]).toEqual([])
			expect(Array.from(body.rows)).toEqual(before)
			await userEvent.click(row)
			await waitForCondition('opened row', () => grid.expansion.keys.has('cedar'))
			await userEvent.click(page)
			await waitForCondition('opened page', () => grid.expansion.keys.has('ash'))
			await userEvent.click(page)
			await waitForCondition('closed page', () => grid.expansion.keys.size === 0)
			expect(requests.calls.slice(2)).toEqual([
				[[{ key: 'cedar', expanded: true }], true],
				[[{ key: 'ash', expanded: true }], true],
				[
					[
						{ key: 'cedar', expanded: false },
						{ key: 'ash', expanded: false },
					],
					true,
				],
			])
		} finally {
			binding.destroy()
			grid.destroy()
			root.remove()
		}
	})

	it('applies the announced state when a listener changes the key without preventing', async () => {
		const { root, element, body } = createNativeTableFixture(true)
		const projection = readTable(element)
		const grid = createGrid(projection.schema, { rows: projection.rows })
		const binding = createTableBinding(element, grid)
		try {
			binding.emitter.once('expand', () => grid.expansion.expand('cedar'))
			await userEvent.click(
				requireValue(body.rows[0]?.querySelector<HTMLButtonElement>('[data-table-expand]')),
			)
			await waitForDelay(20)
			expect(grid.expansion.keys.has('cedar')).toBe(true)
		} finally {
			binding.destroy()
			grid.destroy()
			root.remove()
		}
	})

	it('applies nothing when an expand listener destroys the binding', async () => {
		const { root, element, body } = createNativeTableFixture(true)
		const projection = readTable(element)
		const grid = createGrid(projection.schema, { rows: projection.rows })
		const binding = createTableBinding(element, grid)
		try {
			binding.emitter.once('expand', () => binding.destroy())
			await userEvent.click(
				requireValue(body.rows[0]?.querySelector<HTMLButtonElement>('[data-table-expand]')),
			)
			expect(grid.expansion.keys.size).toBe(0)
			expect(grid.emitter.count()).toBe(0)
		} finally {
			binding.destroy()
			grid.destroy()
			root.remove()
		}
	})

	it('ignores a click made from inside an expand listener', async () => {
		const { root, element, body } = createNativeTableFixture(true)
		const projection = readTable(element)
		const grid = createGrid(projection.schema, { rows: projection.rows })
		const binding = createTableBinding(element, grid)
		const requests = createRecorder<readonly [readonly GridExpansion[]]>()
		binding.emitter.on('expand', (event) => requests.handler(event.detail))
		try {
			const row = requireValue(
				body.rows[0]?.querySelector<HTMLButtonElement>('[data-table-expand]'),
			)
			binding.emitter.once('expand', () => row.click())
			await userEvent.click(row)
			await waitForCondition('opened row', () => grid.expansion.keys.has('cedar'))
			expect(requests.calls).toHaveLength(1)
		} finally {
			binding.destroy()
			grid.destroy()
			root.remove()
		}
	})

	it('routes a throwing expand listener to the error option and still toggles', async () => {
		const { root, element, body } = createNativeTableFixture(true)
		const projection = readTable(element)
		const grid = createGrid(projection.schema, { rows: projection.rows })
		const errors = createRecorder<readonly [unknown]>()
		const binding = createTableBinding(element, grid, { error: errors.handler })
		try {
			const refusal = new Error('refused')
			binding.emitter.once('expand', () => {
				throw refusal
			})
			await userEvent.click(
				requireValue(body.rows[0]?.querySelector<HTMLButtonElement>('[data-table-expand]')),
			)
			expect(errors.calls).toHaveLength(1)
			expect(errors.calls[0]?.[0]).toBe(refusal)
			await waitForCondition('opened row', () => grid.expansion.keys.has('cedar'))
		} finally {
			binding.destroy()
			grid.destroy()
			root.remove()
		}
	})

	it('describes sort priority through the binding option and clears removed orders', () => {
		const { root, element } = createNativeTableFixture(true)
		const projection = readTable(element)
		const grid = createGrid(projection.schema, { rows: projection.rows })
		grid.sort.set([
			{ column: 'age', direction: 'ascending' },
			{ column: 'name', direction: 'descending' },
		])
		const binding = createTableBinding(element, grid, {
			describe: {
				sort: ({ column, priority, count, direction }) =>
					`${column}: ${priority}/${count} ${direction}`,
			},
		})
		try {
			const button = requireValue(element.querySelector('[data-table-sort="name"]'))
			expect(button.getAttribute('aria-description')).toBe('name: 2/2 descending')
			grid.sort.remove('name')
			binding.refresh()
			expect(button.hasAttribute('aria-description')).toBe(false)
		} finally {
			binding.destroy()
			grid.destroy()
			root.remove()
		}
	})

	it('clears repeated range wording, replaces pending pages, and preserves authored control edits on teardown', async () => {
		const { root, element } = createNativeTableFixture(true)
		const projection = readTable(element)
		const grid = createGrid(projection.schema, { rows: projection.rows, limit: 1 })
		const descriptions = createRecorder<readonly [number]>()
		const binding = createTableBinding(element, grid, {
			scope: root,
			describe: {
				range: ({ page }) => {
					descriptions.handler(page)
					return 'Matching rows'
				},
			},
		})
		try {
			const output = requireValue(root.querySelector('output'))
			await waitForCondition('first wording', () => output.value === 'Matching rows')
			grid.pagination.move(2)
			binding.refresh()
			expect(output.value).toBe('')
			await waitForCondition('repeated wording', () => output.value === 'Matching rows')
			grid.pagination.move(3)
			binding.refresh()
			grid.pagination.move(1)
			binding.refresh()
			await waitForCondition('coalesced wording', () => output.value === 'Matching rows')
			expect(descriptions.calls.map(([page]) => page)).toEqual([1, 2, 3, 1])
			const previous = requireValue(
				root.querySelector<HTMLButtonElement>('[data-table-move="previous"]'),
			)
			expect(previous.disabled).toBe(true)
			output.value = 'Caller range'
			previous.disabled = false
			binding.destroy()
			expect(output.value).toBe('Caller range')
			expect(previous.disabled).toBe(false)
			await userEvent.click(
				requireValue(root.querySelector<HTMLButtonElement>('[data-table-move="next"]')),
			)
			expect(grid.pagination.page).toBe(1)
		} finally {
			binding.destroy()
			grid.destroy()
			root.remove()
		}
	})

	it('contains formatter failures and retries without success or writes after destruction', async () => {
		const { root, element } = createNativeTableFixture(true)
		const projection = readTable(element)
		const grid = createGrid(projection.schema, { rows: projection.rows, limit: 1 })
		const errors = createRecorder()
		const renders = createRecorder()
		const control = new CallbackControl(true)
		const binding = createTableBinding(element, grid, {
			scope: root,
			describe: {
				range: ({ page }) => {
					if (control.refused) throw new Error('Wording refused')
					if (control.stopped) binding.destroy()
					return `Page ${page}`
				},
			},
			on: { error: errors.handler, render: renders.handler },
		})
		try {
			const output = requireValue(root.querySelector('output'))
			expect(errors.count).toBe(1)
			expect(renders.count).toBe(0)
			expect(output.value).toBe('Authored range')
			control.accept()
			binding.refresh()
			await waitForCondition('retry wording', () => output.value === 'Page 1')
			control.stop()
			grid.pagination.move(2)
			binding.refresh()
			expect(binding.destroyed).toBe(true)
			await waitForDelay()
			expect(output.value).toBe('Authored range')
			expect(renders.count).toBe(1)
		} finally {
			binding.destroy()
			grid.destroy()
			root.remove()
		}
	})

	it('withholds filling a stale range when the formatter or a pending page changes the document', async () => {
		const { root, element } = createNativeTableFixture(true)
		const projection = readTable(element)
		const grid = createGrid(projection.schema, { rows: projection.rows, limit: 1 })
		const binding = createTableBinding(element, grid, {
			scope: root,
			describe: {
				range: ({ page }) => {
					if (page === 1) grid.pagination.move(2)
					return `Page ${page}`
				},
			},
		})
		try {
			const output = requireValue(root.querySelector('output'))
			await waitForCondition('formatter move', () => output.value === 'Page 2')
			grid.pagination.move(1)
			binding.refresh()
			grid.pagination.move(3)
			await waitForCondition('pending move', () => output.value === 'Page 3')
			expect(grid.pagination.page).toBe(3)
		} finally {
			binding.destroy()
			grid.destroy()
			root.remove()
		}
	})

	it('refills a range after a stale pending fill returns to the same page before refresh', async () => {
		const { root, element } = createNativeTableFixture(true)
		const projection = readTable(element)
		const grid = createGrid(projection.schema, { rows: projection.rows, limit: 1 })
		const binding = createTableBinding(element, grid, { scope: root })
		const returning = setTimeout(() => grid.pagination.move(1), 0)
		try {
			grid.pagination.move(2)
			await waitForCondition(
				'returning range',
				() => root.querySelector('output')?.value === '1 to 1 of 3',
			)
			expect(grid.pagination.page).toBe(1)
		} finally {
			clearTimeout(returning)
			binding.destroy()
			grid.destroy()
			root.remove()
		}
	})

	it('cycles and cancels native sort requests while retaining nodes and multi-sort descriptions', async () => {
		const { root, element, body } = createNativeTableFixture(true)
		const projection = readTable(element)
		const grid = createGrid(projection.schema, { rows: projection.rows })
		const binding = createTableBinding(element, grid)
		try {
			const original = Array.from(body.rows)
			const button = requireValue(
				element.querySelector<HTMLButtonElement>('[data-table-sort="name"]'),
			)
			binding.emitter.once('sort', (event) => event.preventDefault())
			await userEvent.click(button)
			expect(grid.sort.orders()).toEqual([])
			await userEvent.click(button)
			await waitForCondition('ascending rows', () => body.rows[0] === original[1])
			expect(readTableFixtureKeys(body)).toEqual(['ash', 'birch', 'cedar'])
			expect(button.closest('th')?.getAttribute('aria-sort')).toBe('ascending')
			await userEvent.click(button)
			await waitForCondition('descending rows', () => body.rows[0] === original[0])
			expect(readTableFixtureKeys(body)).toEqual(['cedar', 'birch', 'ash'])
			await userEvent.click(button)
			await waitForCondition('store order', () => body.rows[1] === original[1])
			expect(Array.from(body.rows)).toEqual(original)
			grid.sort.set([
				{ column: 'age', direction: 'ascending' },
				{ column: 'name', direction: 'descending' },
			])
			binding.refresh()
			expect(button.getAttribute('aria-description')).toBe('Sort priority 2 of 2, descending')
			expect(element.querySelectorAll('[aria-sort]')).toHaveLength(1)
		} finally {
			binding.destroy()
			root.remove()
		}
	})

	it('projects every manager with page-scoped selection, retained details, and value-only callbacks', async () => {
		const { root, element, body } = createNativeTableFixture()
		const projection = readTable(element)
		const grid = createGrid(projection.schema, {
			rows: [
				{ id: 'cedar', name: 'Cedar', age: 30 },
				{ id: 'ash', name: 'Ash', age: 20 },
				{ id: 'birch', name: 'Birch', age: 40 },
			],
			limit: 2,
		})
		const calls = createRecorder<readonly [string | number | boolean | undefined]>()
		const binding = createTableBinding(element, grid, {
			scope: root,
			row: (node, row) => {
				calls.handler(row['id'])
				renderTableFixtureRow(node, row)
			},
			detail: renderTableFixtureDetail,
		})
		try {
			const cedar = requireValue(body.rows[0])
			const action = requireValue(cedar.querySelector('button'))
			requireValue(cedar.cells[2]).textContent = 'Thirty years'
			grid.selection.select('cedar')
			binding.refresh()
			expect(
				requireValue(root.querySelector<HTMLInputElement>('[data-table-page]')).indeterminate,
			).toBe(true)
			await userEvent.click(requireValue(root.querySelector<HTMLInputElement>('[data-table-page]')))
			expect([...grid.selection.keys]).toEqual(['cedar', 'ash'])
			grid.pagination.move(2)
			binding.refresh()
			await userEvent.click(requireValue(root.querySelector<HTMLInputElement>('[data-table-page]')))
			expect([...grid.selection.keys]).toEqual(['cedar', 'ash', 'birch'])
			const page = requireValue(root.querySelector<HTMLInputElement>('[data-table-page]'))
			await userEvent.click(page)
			expect([...grid.selection.keys]).toEqual(['cedar', 'ash'])
			grid.filter.set({ column: 'name', operator: 'contains', text: 'Willow' })
			page.focus()
			binding.refresh()
			expect(body.rows).toHaveLength(0)
			expect([page.disabled, page.checked, page.indeterminate]).toEqual([true, false, false])
			expect(document.activeElement).toBe(root.querySelector('table'))
			grid.filter.remove()
			binding.refresh()
			expect(page.disabled).toBe(false)
			grid.pagination.move(1)
			binding.refresh()
			expect(body.rows[0]).toBe(cedar)
			expect(cedar.querySelector('button')).toBe(action)
			await userEvent.click(action)
			await waitForCondition('detail row', () => body.rows.length === 3)
			const detail = requireValue(body.rows[1])
			expect(detail.cells[0]?.colSpan).toBe(4)
			expect(action.getAttribute('aria-controls')).toBe(detail.id)
			grid.expansion.clear('cedar')
			binding.refresh()
			expect(detail.isConnected).toBe(false)
			expect(action.getAttribute('aria-expanded')).toBe('false')
			grid.expansion.expand('cedar')
			binding.refresh()
			expect(cedar.nextElementSibling).toBe(detail)
			grid.filter.set({ column: 'name', operator: 'contains', text: 'Ash' })
			binding.refresh()
			expect(readTableFixtureKeys(body)).toEqual(['ash'])
			expect(detail.isConnected).toBe(false)
			grid.filter.remove()
			grid.sort.set({ column: 'name', direction: 'ascending' })
			grid.pagination.resize()
			binding.refresh()
			expect(cedar.nextElementSibling).toBe(detail)
			expect(calls.count).toBe(3)
			expect(grid.rows.row('cedar')?.['age']).toBe(30)
			expect(cedar.cells[2]?.textContent).toBe('Thirty years')
			grid.rows.update({ id: 'cedar', name: 'Cedar changed' })
			binding.refresh()
			expect(calls.count).toBe(4)
			expect(detail.textContent).toBe('Details for Cedar changed')
			grid.rows.remove('cedar')
			binding.refresh()
			expect(cedar.isConnected).toBe(false)
			expect(detail.isConnected).toBe(false)
			grid.clear()
			binding.refresh()
			expect(body.rows).toHaveLength(0)
		} finally {
			binding.destroy()
			root.remove()
		}
	})

	it.each([true, false])(
		'projects initial and returning selection and expansion on authored=%s rows without touching nested controls',
		(authored) => {
			const { root, element, body } = createNativeTableFixture(authored)
			const projection = readTable(element)
			const grid = createGrid(projection.schema, {
				rows: authored
					? projection.rows
					: [
							{ id: 'cedar', name: 'Cedar', age: 30 },
							{ id: 'ash', name: 'Ash', age: 20 },
						],
				limit: 1,
			})
			grid.selection.select('cedar')
			grid.expansion.expand('cedar')
			const binding = createTableBinding(element, grid, {
				...(authored ? {} : { row: renderTableFixtureRow }),
				detail: renderTableFixtureDetail,
			})
			try {
				const cedar = requireValue(body.rows[0])
				const checkbox = requireValue(
					cedar.querySelector<HTMLInputElement>('input[data-table-select]'),
				)
				const button = requireValue(cedar.querySelector('button[data-table-expand]'))
				expect(checkbox.checked).toBe(true)
				expect(button.getAttribute('aria-expanded')).toBe('true')
				expect(button.getAttribute('aria-controls')).toBe(body.rows[1]?.id)
				const nested = document.createElement('table')
				nested.innerHTML =
					'<caption><input type="checkbox" data-table-select checked><button data-table-expand aria-expanded="authored">Nested</button></caption>'
				cedar.insertCell().append(nested)
				grid.pagination.move(2)
				binding.refresh()
				expect(cedar.isConnected).toBe(authored)
				expect(cedar.hidden).toBe(authored)
				grid.selection.clear()
				grid.expansion.clear()
				grid.pagination.move(1)
				binding.refresh()
				expect(body.rows[0]).toBe(cedar)
				expect(cedar.hidden).toBe(false)
				expect(checkbox.checked).toBe(false)
				expect(button.getAttribute('aria-expanded')).toBe('false')
				expect(button.hasAttribute('aria-controls')).toBe(false)
				expect(nested.querySelector('input')?.checked).toBe(true)
				expect(nested.querySelector('button')?.getAttribute('aria-expanded')).toBe('authored')
			} finally {
				binding.destroy()
				grid.destroy()
				root.remove()
			}
		},
	)

	it('preserves retained authored focus while teardown restores store order and releases the binding', async () => {
		const { root, element, body } = createNativeTableFixture(true)
		const projection = readTable(element)
		const grid = createGrid(projection.schema, { rows: projection.rows })
		const binding = createTableBinding(element, grid)
		const row = requireValue(body.rows[0])
		const button = requireValue(row.querySelector('button'))
		try {
			grid.sort.set({ column: 'name', direction: 'ascending' })
			binding.refresh()
			await userEvent.click(button)
			expect(document.activeElement).toBe(button)
			binding.destroy()
			expect(readTableFixtureKeys(body)).toEqual(['cedar', 'ash', 'birch'])
			expect(document.activeElement).toBe(button)
			expect(binding.emitter.destroyed).toBe(true)
			expect(grid.emitter.count()).toBe(0)
			expect(grid.destroyed).toBe(false)
			grid.sort.set({ column: 'name', direction: 'descending' })
			await waitForDelay(10)
			expect(readTableFixtureKeys(body)).toEqual(['cedar', 'ash', 'birch'])
		} finally {
			binding.destroy()
			grid.destroy()
			root.remove()
		}
	})

	it('retains an unrelated focus choice when a sort listener destroys the binding', async () => {
		const { root, element, body } = createNativeTableFixture(true)
		const projection = readTable(element)
		const grid = createGrid(projection.schema, { rows: projection.rows })
		const binding = createTableBinding(element, grid)
		const outside = requireValue(root.querySelector<HTMLButtonElement>('[data-outside]'))
		try {
			grid.sort.set({ column: 'name', direction: 'ascending' })
			binding.refresh()
			binding.emitter.once('sort', () => {
				outside.focus()
				binding.destroy()
			})
			await userEvent.click(
				requireValue(element.querySelector<HTMLButtonElement>('[data-table-sort="name"]')),
			)
			expect(document.activeElement).toBe(outside)
			expect(readTableFixtureKeys(body)).toEqual(['cedar', 'ash', 'birch'])
			expect(grid.sort.orders()).toEqual([{ column: 'name', direction: 'ascending' }])
			expect(grid.emitter.count()).toBe(0)
		} finally {
			binding.destroy()
			grid.destroy()
			root.remove()
		}
	})

	it('preserves focused controls on sort and moves hidden-row focus to a named table', () => {
		const { root, element, body } = createNativeTableFixture(true)
		const projection = readTable(element)
		const grid = createGrid(projection.schema, { rows: projection.rows })
		const binding = createTableBinding(element, grid)
		try {
			const row = requireValue(body.rows[0])
			const button = requireValue(row.querySelector('button'))
			button.focus()
			grid.sort.set({ column: 'name', direction: 'ascending' })
			binding.refresh()
			expect(document.activeElement).toBe(button)
			grid.filter.set({ column: 'name', operator: 'contains', text: 'Ash' })
			binding.refresh()
			expect(document.activeElement).toBe(element)
			const outside = requireValue(root.querySelector<HTMLButtonElement>('[data-outside]'))
			outside.focus()
			grid.filter.remove()
			binding.refresh()
			expect(document.activeElement).toBe(outside)
			expect(body.rows[2]).toBe(row)
			button.focus()
			grid.pagination.resize(1)
			binding.refresh()
			expect(document.activeElement).toBe(element)
		} finally {
			binding.destroy()
			root.remove()
		}
	})

	it('admits external rows and cells atomically, observes hidden rows, and keeps key state on cell omission', async () => {
		const { root, element, body } = createNativeTableFixture(true)
		const projection = readTable(element)
		const grid = createGrid(projection.schema, { rows: projection.rows })
		const errors = createRecorder()
		const binding = createTableBinding(element, grid, { on: { error: errors.handler } })
		try {
			const cedar = requireValue(body.rows[0])
			grid.selection.select('cedar')
			grid.expansion.expand('cedar')
			requireValue(cedar.querySelector('[data-table-column="age"]')).remove()
			await waitForCondition(
				'optional cell removed',
				() => grid.rows.row('cedar')?.['age'] === undefined,
			)
			expect(grid.selection.keys.has('cedar')).toBe(true)
			expect(grid.expansion.keys.has('cedar')).toBe(true)
			grid.filter.set({ column: 'name', operator: 'contains', text: 'Ash' })
			binding.refresh()
			requireValue(cedar.querySelector('[data-table-column="name"]')).textContent = 'Cedar edited'
			await waitForCondition(
				'hidden edit reaches core',
				() => grid.rows.row('cedar')?.['name'] === 'Cedar edited',
			)
			grid.filter.remove()
			binding.refresh()
			const added = body.insertRow()
			added.setAttribute('data-table-key', 'elm')
			renderTableFixtureRow(added, { id: 'elm', name: 'Elm', age: 50 })
			await waitForCondition('added row reaches core', () => grid.rows.row('elm') !== undefined)
			const duplicate = added.cloneNode(true)
			body.append(duplicate)
			requireValue(added.querySelector('[data-table-column="age"]')).textContent = 'invalid'
			await waitForCondition('invalid batch surfaced', () => errors.count > 0)
			expect(grid.rows.row('elm')?.['age']).toBe(50)
			duplicate.parentNode?.removeChild(duplicate)
			requireValue(added.querySelector('[data-table-column="age"]')).textContent = '51'
			await waitForCondition(
				'corrected value reaches core',
				() => grid.rows.row('elm')?.['age'] === 51,
			)
			added.remove()
			await waitForCondition('removed row leaves core', () => grid.rows.row('elm') === undefined)
			binding.refresh()
			const renders = createRecorder()
			binding.emitter.on('render', renders.handler)
			requireValue(added.querySelector('[data-table-column="age"]')).textContent = '52'
			await waitForDelay(10)
			expect(renders.count).toBe(0)
		} finally {
			binding.destroy()
			root.remove()
		}
	})

	it('reports failed callbacks without success, retries explicitly, and yields reentrant writes', async () => {
		const { root, element, body } = createNativeTableFixture()
		const grid = createGrid(readTable(element).schema, {
			rows: [{ id: 'ash', name: 'Ash', age: 20 }],
		})
		const errors = createRecorder()
		const renders = createRecorder()
		const control = new CallbackControl(true)
		const binding = createTableBinding(element, grid, {
			row: (node, row) => {
				if (control.refused) throw new Error('Renderer refusal')
				renderTableFixtureRow(node, row)
				if (row['age'] === 20) grid.rows.update({ id: 'ash', age: 21 })
			},
			on: { error: errors.handler, render: renders.handler },
		})
		try {
			expect(errors.count).toBe(1)
			expect(renders.count).toBe(0)
			control.accept()
			binding.refresh()
			await waitForCondition(
				'reentrant final value rendered',
				() => body.rows[0]?.cells[2]?.textContent === '21',
			)
			expect(renders.count).toBe(2)
			grid.rows.update({ id: 'ash', age: 22 })
			binding.destroy()
			await waitForDelay(10)
			expect(body.rows[0]?.cells[2]?.textContent).toBe('21')
			expect(grid.destroyed).toBe(false)
		} finally {
			binding.destroy()
			root.remove()
		}
	})

	it('ignores nested hooks, restores owned attributes, and releases subscriptions', async () => {
		const { root, element, body } = createNativeTableFixture(true)
		const node = requireValue(body.rows[0])
		const nested = document.createElement('table')
		const cell = node.insertCell()
		cell.append(nested)
		nested.innerHTML =
			'<thead><tr><th><button data-table-sort="name">Nested</button></th></tr></thead><tbody><tr><td><input type="checkbox" data-table-page data-table-select></td></tr></tbody>'
		const projection = readTable(element)
		const grid = createGrid(projection.schema, { rows: projection.rows })
		const header = requireValue(element.tHead?.rows[0]?.cells[1])
		header.setAttribute('aria-sort', 'other')
		const binding = createTableBinding(element, grid, { scope: root })
		try {
			await userEvent.click(requireValue(nested.querySelector('button')))
			await userEvent.click(requireValue(nested.querySelector('input')))
			expect(grid.sort.orders()).toEqual([])
			expect(grid.selection.keys.size).toBe(0)
			grid.sort.set({ column: 'name', direction: 'ascending' })
			grid.pagination.resize(1)
			binding.refresh()
			binding.destroy()
			expect(readTableFixtureKeys(body)).toEqual(['cedar', 'ash', 'birch'])
			expect(header.getAttribute('aria-sort')).toBe('other')
			expect(grid.emitter.count()).toBe(0)
			expect(binding.emitter.destroyed).toBe(true)
			expect(grid.destroyed).toBe(false)
			grid.rows.update({ id: 'cedar', age: 31 })
			expect(node.cells[2]?.textContent).toBe('30')
			expect(isTableBindingError(new TableBindingError('STRUCTURE', 'bad'))).toBe(true)
			expect(isTableBindingError({ code: 'STRUCTURE' })).toBe(false)
		} finally {
			binding.destroy()
			root.remove()
		}
	})

	it.each([
		{ view: 'a filter', limit: undefined, text: 'Ash' },
		{ view: 'a page', limit: 1, text: '' },
	])(
		'admits a row that the page inserts before a row that $view hides',
		async ({ limit, text }) => {
			const { root, element, body } = createNativeTableFixture(true)
			const projection = readTable(element)
			const grid = createGrid(projection.schema, { rows: projection.rows })
			const binding = createTableBinding(element, grid)
			try {
				const birch = requireValue(body.rows[2])
				grid.filter.set({ column: 'name', operator: 'contains', text })
				grid.pagination.resize(limit)
				binding.refresh()
				const added = document.createElement('tr')
				added.setAttribute('data-table-key', 'elm')
				renderTableFixtureRow(added, { id: 'elm', name: 'Elm', age: 50 })
				body.insertBefore(added, birch)
				await waitForCondition('added row reaches core', () => grid.rows.row('elm') !== undefined)
				grid.filter.remove()
				grid.pagination.resize(undefined)
				binding.refresh()
				expect(readTableFixtureKeys(body)).toStrictEqual(['cedar', 'ash', 'elm', 'birch'])
				expect(Array.from(body.rows).filter((row) => row.hidden)).toStrictEqual([])
			} finally {
				binding.destroy()
				root.remove()
			}
		},
	)

	it.each([
		{ view: 'a filter', limit: undefined, text: 'Ash' },
		{ view: 'a page', limit: 1, text: '' },
	])('drops a row that the page removes while $view hides it', async ({ limit, text }) => {
		const { root, element, body } = createNativeTableFixture(true)
		const projection = readTable(element)
		const grid = createGrid(projection.schema, { rows: projection.rows })
		const binding = createTableBinding(element, grid)
		try {
			const birch = requireValue(body.rows[2])
			grid.filter.set({ column: 'name', operator: 'contains', text })
			grid.pagination.resize(limit)
			binding.refresh()
			birch.remove()
			await waitForCondition('removed row leaves core', () => grid.rows.row('birch') === undefined)
			grid.filter.remove()
			grid.pagination.resize(undefined)
			binding.refresh()
			expect(readTableFixtureKeys(body)).toStrictEqual(['cedar', 'ash'])
			expect([birch.isConnected, birch.hidden]).toStrictEqual([false, false])
		} finally {
			binding.destroy()
			root.remove()
		}
	})

	it('leaves a row in the other table that the page moved it to', async () => {
		const { root, element, body } = createNativeTableFixture(true)
		const projection = readTable(element)
		const grid = createGrid(projection.schema, { rows: projection.rows })
		const binding = createTableBinding(element, grid)
		try {
			const other = document.createElement('tbody')
			root.append(document.createElement('table'))
			requireValue(root.lastElementChild).append(other)
			const cedar = requireValue(body.rows[0])
			other.append(cedar)
			await waitForCondition('moved row leaves core', () => grid.rows.row('cedar') === undefined)
			binding.refresh()
			expect(cedar.parentElement).toBe(other)
		} finally {
			binding.destroy()
			root.remove()
		}
	})

	it('preserves external cell writes made beside a reorder or inside a detail callback', async () => {
		const { root, element, body } = createNativeTableFixture(true)
		const projection = readTable(element)
		const grid = createGrid(projection.schema, { rows: projection.rows })
		const cedar = requireValue(body.rows[0])
		const name = requireValue(cedar.querySelector('[data-table-column="name"]'))
		const binding = createTableBinding(element, grid, {
			detail: (node, row) => {
				renderTableFixtureDetail(node, row)
				if (row['name'] === 'Cedar') name.textContent = 'Cedar from detail'
			},
		})
		try {
			grid.sort.set({ column: 'name', direction: 'ascending' })
			requireValue(cedar.querySelector('[data-table-column="age"]')).textContent = '35'
			grid.expansion.expand('cedar')
			binding.refresh()
			await waitForCondition(
				'callback edit survives binding movement',
				() => grid.rows.row('cedar')?.['name'] === 'Cedar from detail',
			)
			expect(grid.rows.row('cedar')?.['age']).toBe(35)
			expect(cedar.nextElementSibling?.textContent).toBe('Details for Cedar from detail')
		} finally {
			binding.destroy()
			root.remove()
		}
	})

	it('yields refresh from render listeners and stops a renderer continuation after destruction', async () => {
		const { root, element, body } = createNativeTableFixture()
		const grid = createGrid(readTable(element).schema, {
			rows: [{ id: 'ash', name: 'Ash', age: 20 }],
		})
		const control = new CallbackControl()
		const binding = createTableBinding(element, grid, {
			row: (node, row) => {
				renderTableFixtureRow(node, row)
				if (control.stopped) binding.destroy()
			},
		})
		try {
			const renders = createRecorder()
			binding.emitter.on('render', renders.handler)
			binding.emitter.once('render', () => binding.refresh())
			binding.refresh()
			expect(renders.count).toBe(1)
			await waitForCondition('listener refresh yields', () => renders.count === 2)
			control.stop()
			grid.rows.update({ id: 'ash', age: 21 })
			binding.refresh()
			expect(binding.destroyed).toBe(true)
			expect(renders.count).toBe(2)
			const final = body.innerHTML
			grid.rows.update({ id: 'ash', age: 22 })
			await waitForDelay(10)
			expect(body.innerHTML).toBe(final)
			expect(grid.destroyed).toBe(false)
		} finally {
			binding.destroy()
			root.remove()
		}
	})

	it('keeps key, selection, and expansion when the page moves a hidden row in one task', async () => {
		const { root, element, body } = createNativeTableFixture(true)
		const projection = readTable(element)
		const grid = createGrid(projection.schema, { rows: projection.rows })
		const binding = createTableBinding(element, grid, { detail: renderTableFixtureDetail })
		const renders = createRecorder()
		try {
			const cedar = requireValue(body.rows[0])
			const birch = requireValue(body.rows[2])
			grid.selection.select('birch')
			grid.expansion.expand('birch')
			grid.filter.set({ column: 'name', operator: 'contains', text: 'Ash' })
			binding.refresh()
			expect(birch.hidden).toBe(true)
			binding.emitter.on('render', renders.handler)
			birch.remove()
			body.insertBefore(birch, cedar)
			await waitForCondition('moved hidden row settles', () => renders.count === 1)
			expect(grid.rows.row('birch')).toStrictEqual({ id: 'birch', name: 'Birch', age: 40 })
			expect(grid.selection.keys.has('birch')).toBe(true)
			expect(grid.expansion.keys.has('birch')).toBe(true)
			expect(birch.hidden).toBe(true)
			grid.filter.remove()
			binding.refresh()
			expect(readTableFixtureKeys(body)).toStrictEqual(['birch', 'cedar', 'ash'])
			expect(birch.hidden).toBe(false)
			expect(
				requireValue(birch.querySelector<HTMLInputElement>('input[data-table-select]')).checked,
			).toBe(true)
			expect(birch.querySelector('[data-table-expand]')?.getAttribute('aria-expanded')).toBe('true')
			expect(birch.nextElementSibling?.textContent).toBe('Details for Birch')
		} finally {
			binding.destroy()
			grid.destroy()
			root.remove()
		}
	})

	it('preserves an authored hidden attribute across view changes and teardown', () => {
		const { root, element, body } = createNativeTableFixture(true)
		const cedar = requireValue(body.rows[0])
		const ash = requireValue(body.rows[1])
		const birch = requireValue(body.rows[2])
		cedar.setAttribute('hidden', 'until-found')
		ash.setAttribute('hidden', '')
		const projection = readTable(element)
		const grid = createGrid(projection.schema, { rows: projection.rows })
		const binding = createTableBinding(element, grid)
		try {
			expect(cedar.getAttribute('hidden')).toBe('until-found')
			expect(ash.getAttribute('hidden')).toBe('')
			expect(birch.hasAttribute('hidden')).toBe(false)
			grid.filter.set({ column: 'name', operator: 'contains', text: 'Ash' })
			binding.refresh()
			expect(ash.getAttribute('hidden')).toBe('')
			expect(cedar.getAttribute('hidden')).toBe('')
			expect(birch.getAttribute('hidden')).toBe('')
			grid.filter.remove()
			binding.refresh()
			expect(cedar.getAttribute('hidden')).toBe('until-found')
			expect(ash.getAttribute('hidden')).toBe('')
			expect(birch.hasAttribute('hidden')).toBe(false)
			grid.filter.set({ column: 'name', operator: 'contains', text: 'Ash' })
			binding.refresh()
			binding.destroy()
			expect(cedar.getAttribute('hidden')).toBe('until-found')
			expect(ash.getAttribute('hidden')).toBe('')
			expect(birch.hasAttribute('hidden')).toBe(false)
		} finally {
			binding.destroy()
			grid.destroy()
			root.remove()
		}
	})

	it('orders visible rows and expanded details before hidden rows in store order', () => {
		const { root, element, body } = createNativeTableFixture(true)
		const projection = readTable(element)
		const grid = createGrid(projection.schema, { rows: projection.rows })
		const binding = createTableBinding(element, grid, { detail: renderTableFixtureDetail })
		try {
			const cedar = requireValue(body.rows[0])
			const ash = requireValue(body.rows[1])
			const birch = requireValue(body.rows[2])
			grid.expansion.expand(['ash', 'cedar', 'birch'])
			grid.filter.set({ column: 'name', operator: 'contains', text: 'Ash' })
			binding.refresh()
			expect(Array.from(body.rows).map((row) => row.getAttribute('data-table-key'))).toStrictEqual([
				'ash',
				null,
				'cedar',
				'birch',
			])
			expect(body.rows[0]).toBe(ash)
			expect(body.rows[1]?.textContent).toBe('Details for Ash')
			expect(body.rows[2]).toBe(cedar)
			expect(body.rows[3]).toBe(birch)
			expect(Array.from(body.rows).map((row) => row.hidden)).toStrictEqual([
				false,
				false,
				true,
				true,
			])
			grid.filter.remove()
			grid.filter.set({ column: 'age', operator: 'between', minimum: 20, maximum: 30 })
			grid.sort.set({ column: 'name', direction: 'ascending' })
			binding.refresh()
			expect(Array.from(body.rows).map((row) => row.getAttribute('data-table-key'))).toStrictEqual([
				'ash',
				null,
				'cedar',
				null,
				'birch',
			])
			expect(body.rows[1]?.textContent).toBe('Details for Ash')
			expect(body.rows[3]?.textContent).toBe('Details for Cedar')
			expect(Array.from(body.rows).map((row) => row.hidden)).toStrictEqual([
				false,
				false,
				false,
				false,
				true,
			])
		} finally {
			binding.destroy()
			grid.destroy()
			root.remove()
		}
	})

	it('moves focus to the named table before a filter hides the focused row', async () => {
		const { root, element, body } = createNativeTableFixture(true)
		const projection = readTable(element)
		const grid = createGrid(projection.schema, { rows: projection.rows })
		const binding = createTableBinding(element, grid)
		try {
			const cedar = requireValue(body.rows[0])
			const button = requireValue(
				cedar.querySelector<HTMLButtonElement>('button[data-table-expand]'),
			)
			const blurred = createRecorder<readonly [boolean, EventTarget | null]>()
			button.addEventListener('blur', (event) =>
				blurred.handler(cedar.hasAttribute('hidden'), event.relatedTarget),
			)
			button.focus()
			expect(document.activeElement).toBe(button)
			grid.filter.set({ column: 'name', operator: 'contains', text: 'Ash' })
			binding.refresh()
			expect(document.activeElement).toBe(element)
			expect(cedar.isConnected).toBe(true)
			expect(cedar.hidden).toBe(true)
			expect(blurred.calls).toStrictEqual([[false, element]])
			await waitForDelay(10)
			expect(document.activeElement).toBe(element)
		} finally {
			binding.destroy()
			grid.destroy()
			root.remove()
		}
	})

	it('writes nothing to the body when refresh has nothing to change', async () => {
		const { root, element, body } = createNativeTableFixture(true)
		const projection = readTable(element)
		const grid = createGrid(projection.schema, { rows: projection.rows })
		const binding = createTableBinding(element, grid, { detail: renderTableFixtureDetail })
		const mutations = createRecorder<readonly [readonly MutationRecord[]]>()
		const observer = new MutationObserver(mutations.handler)
		try {
			grid.filter.set({ column: 'age', operator: 'between', minimum: 20, maximum: 30 })
			grid.expansion.expand('cedar')
			grid.selection.select('ash')
			binding.refresh()
			observer.observe(body, {
				childList: true,
				attributes: true,
				characterData: true,
				subtree: true,
			})
			binding.refresh()
			binding.refresh()
			await waitForDelay()
			expect(mutations.count).toBe(0)
			expect(observer.takeRecords()).toHaveLength(0)
		} finally {
			observer.disconnect()
			binding.destroy()
			grid.destroy()
			root.remove()
		}
	})

	it('ignores filter input during an active composition until compositionend commits', () => {
		const { root, element } = createNativeTableFixture(true)
		const declared = document.createElement('input')
		declared.type = 'text'
		declared.setAttribute('data-table-filter', 'name')
		const absent = document.createElement('input')
		absent.type = 'text'
		absent.setAttribute('data-table-filter', 'missing')
		const refused = document.createElement('input')
		refused.type = 'text'
		refused.setAttribute('data-table-filter', 'age')
		root.prepend(declared, absent, refused)
		const projection = readTable(element)
		const grid = createGrid(projection.schema, { rows: projection.rows, limit: 1 })
		grid.pagination.move(2)
		const errors = createRecorder<readonly [unknown]>()
		const binding = createTableBinding(element, grid, {
			scope: root,
			on: { error: errors.handler },
		})
		try {
			declared.dispatchEvent(new CompositionEvent('compositionstart', { bubbles: true }))
			declared.value = 'r'
			declared.dispatchEvent(new InputEvent('input', { bubbles: true, isComposing: true }))
			absent.dispatchEvent(new CompositionEvent('compositionstart', { bubbles: true }))
			absent.value = 'x'
			absent.dispatchEvent(new InputEvent('input', { bubbles: true, isComposing: true }))
			refused.dispatchEvent(new CompositionEvent('compositionstart', { bubbles: true }))
			refused.value = '30'
			refused.dispatchEvent(new InputEvent('input', { bubbles: true, isComposing: true }))
			expect(grid.filter.filters()).toStrictEqual([])
			expect(errors.count).toBe(0)
			expect(grid.pagination.page).toBe(2)
			declared.dispatchEvent(new CompositionEvent('compositionend', { bubbles: true }))
			expect(grid.filter.filter('name')).toStrictEqual({
				column: 'name',
				operator: 'contains',
				text: 'r',
			})
			expect(grid.pagination.page).toBe(1)
		} finally {
			binding.destroy()
			grid.destroy()
			root.remove()
		}
	})

	it('applies trimmed contains filter text on input and moves to page one', async () => {
		const { root, element } = createNativeTableFixture(true)
		const field = document.createElement('input')
		field.type = 'text'
		field.setAttribute('data-table-filter', 'name')
		root.prepend(field)
		const projection = readTable(element)
		const grid = createGrid(projection.schema, { rows: projection.rows, limit: 1 })
		grid.pagination.move(2)
		const binding = createTableBinding(element, grid, { scope: root })
		try {
			await userEvent.type(field, '  r  ')
			expect(grid.filter.filter('name')).toStrictEqual({
				column: 'name',
				operator: 'contains',
				text: 'r',
			})
			expect(grid.pagination.page).toBe(1)
			expect(grid.count).toBe(2)
		} finally {
			binding.destroy()
			grid.destroy()
			root.remove()
		}
	})

	it('removes the column filter on empty input and moves to page one', async () => {
		const { root, element } = createNativeTableFixture(true)
		const field = document.createElement('input')
		field.type = 'text'
		field.setAttribute('data-table-filter', 'name')
		root.prepend(field)
		const projection = readTable(element)
		const grid = createGrid(projection.schema, { rows: projection.rows, limit: 1 })
		grid.filter.set({ column: 'name', operator: 'contains', text: 'r' })
		grid.pagination.move(2)
		const binding = createTableBinding(element, grid, { scope: root })
		try {
			expect(field.value).toBe('r')
			await userEvent.clear(field)
			expect(grid.filter.filter('name')).toBeUndefined()
			expect(grid.pagination.page).toBe(1)
			expect(grid.count).toBe(3)
		} finally {
			binding.destroy()
			grid.destroy()
			root.remove()
		}
	})

	it('skips writing and keeps the page when input trimmed text equals the active filter', async () => {
		const { root, element } = createNativeTableFixture(true)
		const field = document.createElement('input')
		field.type = 'text'
		field.setAttribute('data-table-filter', 'name')
		root.prepend(field)
		const projection = readTable(element)
		const grid = createGrid(projection.schema, { rows: projection.rows, limit: 1 })
		const binding = createTableBinding(element, grid, { scope: root })
		try {
			await userEvent.type(field, 'r')
			expect(grid.filter.filter('name')).toStrictEqual({
				column: 'name',
				operator: 'contains',
				text: 'r',
			})
			grid.pagination.move(2)
			binding.refresh()
			const filters = createRecorder<readonly [readonly GridFilter[]]>()
			const pages = createRecorder<readonly [number]>()
			grid.emitter.on('filter', filters.handler)
			grid.emitter.on('paginate', pages.handler)
			await userEvent.type(field, ' ')
			expect(filters.count).toBe(0)
			expect(pages.count).toBe(0)
			expect(grid.pagination.page).toBe(2)
			binding.refresh()
			expect(field.value).toBe('r ')
		} finally {
			binding.destroy()
			grid.destroy()
			root.remove()
		}
	})

	it('ignores spaces alone on input when no filter is active and removes an active filter on spaces alone', async () => {
		const { root, element } = createNativeTableFixture(true)
		const field = document.createElement('input')
		field.type = 'text'
		field.setAttribute('data-table-filter', 'name')
		root.prepend(field)
		const projection = readTable(element)
		const grid = createGrid(projection.schema, { rows: projection.rows, limit: 1 })
		grid.pagination.move(2)
		const binding = createTableBinding(element, grid, { scope: root })
		try {
			await userEvent.type(field, '   ')
			expect(grid.filter.filters()).toStrictEqual([])
			expect(grid.pagination.page).toBe(2)
			await userEvent.clear(field)
			await userEvent.type(field, 'r')
			expect(grid.filter.filter('name')).toStrictEqual({
				column: 'name',
				operator: 'contains',
				text: 'r',
			})
			grid.pagination.move(2)
			binding.refresh()
			field.value = '   '
			field.dispatchEvent(new InputEvent('input', { bubbles: true }))
			expect(grid.filter.filter('name')).toBeUndefined()
			expect(grid.pagination.page).toBe(1)
		} finally {
			binding.destroy()
			grid.destroy()
			root.remove()
		}
	})

	it('emits one STRUCTURE error per input event for an absent filter column', () => {
		const { root, element } = createNativeTableFixture(true)
		const field = document.createElement('input')
		field.type = 'text'
		field.setAttribute('data-table-filter', 'missing')
		root.prepend(field)
		const projection = readTable(element)
		const grid = createGrid(projection.schema, { rows: projection.rows })
		const errors = createRecorder<readonly [unknown]>()
		const binding = createTableBinding(element, grid, {
			scope: root,
			on: { error: errors.handler },
		})
		try {
			field.value = 'Ash'
			field.dispatchEvent(new InputEvent('input', { bubbles: true }))
			field.value = ''
			field.dispatchEvent(new InputEvent('input', { bubbles: true }))
			expect(
				errors.calls.map(([error]) => (isTableBindingError(error) ? error.code : undefined)),
			).toStrictEqual(['STRUCTURE', 'STRUCTURE'])
			expect(grid.filter.filters()).toStrictEqual([])
		} finally {
			binding.destroy()
			grid.destroy()
			root.remove()
		}
	})

	it('emits one STRUCTURE error per input event for a filter column that refuses contains', () => {
		const { root, element } = createNativeTableFixture(true)
		const field = document.createElement('input')
		field.type = 'text'
		field.setAttribute('data-table-filter', 'age')
		root.prepend(field)
		const projection = readTable(element)
		const grid = createGrid(projection.schema, { rows: projection.rows })
		const errors = createRecorder<readonly [unknown]>()
		const binding = createTableBinding(element, grid, {
			scope: root,
			on: { error: errors.handler },
		})
		try {
			field.value = '30'
			field.dispatchEvent(new InputEvent('input', { bubbles: true }))
			field.value = ''
			field.dispatchEvent(new InputEvent('input', { bubbles: true }))
			expect(
				errors.calls.map(([error]) => (isTableBindingError(error) ? error.code : undefined)),
			).toStrictEqual(['STRUCTURE', 'STRUCTURE'])
			expect(grid.filter.filters()).toStrictEqual([])
		} finally {
			binding.destroy()
			grid.destroy()
			root.remove()
		}
	})

	it('applies trimmed contains filter text on compositionend and moves to page one', () => {
		const { root, element } = createNativeTableFixture(true)
		const field = document.createElement('input')
		field.type = 'text'
		field.setAttribute('data-table-filter', 'name')
		root.prepend(field)
		const projection = readTable(element)
		const grid = createGrid(projection.schema, { rows: projection.rows, limit: 1 })
		grid.pagination.move(2)
		const binding = createTableBinding(element, grid, { scope: root })
		try {
			field.dispatchEvent(new CompositionEvent('compositionstart', { bubbles: true }))
			field.value = ' r '
			field.dispatchEvent(new InputEvent('input', { bubbles: true, isComposing: true }))
			field.dispatchEvent(new CompositionEvent('compositionend', { bubbles: true }))
			expect(grid.filter.filter('name')).toStrictEqual({
				column: 'name',
				operator: 'contains',
				text: 'r',
			})
			expect(grid.pagination.page).toBe(1)
		} finally {
			binding.destroy()
			grid.destroy()
			root.remove()
		}
	})

	it('removes the column filter on empty compositionend and moves to page one', () => {
		const { root, element } = createNativeTableFixture(true)
		const field = document.createElement('input')
		field.type = 'text'
		field.setAttribute('data-table-filter', 'name')
		root.prepend(field)
		const projection = readTable(element)
		const grid = createGrid(projection.schema, { rows: projection.rows, limit: 1 })
		grid.filter.set({ column: 'name', operator: 'contains', text: 'r' })
		grid.pagination.move(2)
		const binding = createTableBinding(element, grid, { scope: root })
		try {
			field.dispatchEvent(new CompositionEvent('compositionstart', { bubbles: true }))
			field.value = ''
			field.dispatchEvent(new CompositionEvent('compositionend', { bubbles: true }))
			expect(grid.filter.filter('name')).toBeUndefined()
			expect(grid.pagination.page).toBe(1)
		} finally {
			binding.destroy()
			grid.destroy()
			root.remove()
		}
	})

	it('skips writing and keeps the page when compositionend trimmed text equals the active filter', () => {
		const { root, element } = createNativeTableFixture(true)
		const field = document.createElement('input')
		field.type = 'text'
		field.setAttribute('data-table-filter', 'name')
		root.prepend(field)
		const projection = readTable(element)
		const grid = createGrid(projection.schema, { rows: projection.rows, limit: 1 })
		const binding = createTableBinding(element, grid, { scope: root })
		try {
			field.dispatchEvent(new CompositionEvent('compositionstart', { bubbles: true }))
			field.value = 'r'
			field.dispatchEvent(new CompositionEvent('compositionend', { bubbles: true }))
			expect(grid.filter.filter('name')).toStrictEqual({
				column: 'name',
				operator: 'contains',
				text: 'r',
			})
			grid.pagination.move(2)
			binding.refresh()
			const filters = createRecorder<readonly [readonly GridFilter[]]>()
			const pages = createRecorder<readonly [number]>()
			grid.emitter.on('filter', filters.handler)
			grid.emitter.on('paginate', pages.handler)
			field.dispatchEvent(new CompositionEvent('compositionstart', { bubbles: true }))
			field.value = 'r '
			field.dispatchEvent(new CompositionEvent('compositionend', { bubbles: true }))
			expect(filters.count).toBe(0)
			expect(pages.count).toBe(0)
			expect(grid.pagination.page).toBe(2)
		} finally {
			binding.destroy()
			grid.destroy()
			root.remove()
		}
	})

	it('ignores spaces alone on compositionend when no filter is active', () => {
		const { root, element } = createNativeTableFixture(true)
		const field = document.createElement('input')
		field.type = 'text'
		field.setAttribute('data-table-filter', 'name')
		root.prepend(field)
		const projection = readTable(element)
		const grid = createGrid(projection.schema, { rows: projection.rows, limit: 1 })
		grid.pagination.move(2)
		const binding = createTableBinding(element, grid, { scope: root })
		try {
			field.dispatchEvent(new CompositionEvent('compositionstart', { bubbles: true }))
			field.value = '   '
			field.dispatchEvent(new CompositionEvent('compositionend', { bubbles: true }))
			expect(grid.filter.filters()).toStrictEqual([])
			expect(grid.pagination.page).toBe(2)
			field.value = 'r'
			field.dispatchEvent(new CompositionEvent('compositionend', { bubbles: true }))
			expect(grid.filter.filter('name')).toStrictEqual({
				column: 'name',
				operator: 'contains',
				text: 'r',
			})
			expect(grid.pagination.page).toBe(1)
		} finally {
			binding.destroy()
			grid.destroy()
			root.remove()
		}
	})

	it('emits STRUCTURE error on compositionend for an absent filter column', () => {
		const { root, element } = createNativeTableFixture(true)
		const field = document.createElement('input')
		field.type = 'text'
		field.setAttribute('data-table-filter', 'missing')
		root.prepend(field)
		const projection = readTable(element)
		const grid = createGrid(projection.schema, { rows: projection.rows })
		const errors = createRecorder<readonly [unknown]>()
		const binding = createTableBinding(element, grid, {
			scope: root,
			on: { error: errors.handler },
		})
		try {
			field.dispatchEvent(new CompositionEvent('compositionstart', { bubbles: true }))
			field.value = 'Ash'
			field.dispatchEvent(new CompositionEvent('compositionend', { bubbles: true }))
			expect(
				errors.calls.map(([error]) => (isTableBindingError(error) ? error.code : undefined)),
			).toStrictEqual(['STRUCTURE'])
			expect(grid.filter.filters()).toStrictEqual([])
		} finally {
			binding.destroy()
			grid.destroy()
			root.remove()
		}
	})

	it('emits STRUCTURE error on compositionend for a filter column that refuses contains', () => {
		const { root, element } = createNativeTableFixture(true)
		const field = document.createElement('input')
		field.type = 'text'
		field.setAttribute('data-table-filter', 'age')
		root.prepend(field)
		const projection = readTable(element)
		const grid = createGrid(projection.schema, { rows: projection.rows })
		const errors = createRecorder<readonly [unknown]>()
		const binding = createTableBinding(element, grid, {
			scope: root,
			on: { error: errors.handler },
		})
		try {
			field.dispatchEvent(new CompositionEvent('compositionstart', { bubbles: true }))
			field.value = '30'
			field.dispatchEvent(new CompositionEvent('compositionend', { bubbles: true }))
			expect(
				errors.calls.map(([error]) => (isTableBindingError(error) ? error.code : undefined)),
			).toStrictEqual(['STRUCTURE'])
			expect(grid.filter.filters()).toStrictEqual([])
		} finally {
			binding.destroy()
			grid.destroy()
			root.remove()
		}
	})

	it('matches every observed filter-field matrix case against the table matrix', () => {
		const matrix = parseMatrix('table', tableMatrixMarkdown)
		const cases = collectTableFilterFieldCases(TABLE_FILTER_FIELD_SUBJECTS)
		const distinct = filterMatrixDistinct(cases)
		expect(distinct.length).toBe(cases.length)
		expect(scanMatrixCases(matrix, distinct, 'ruled')).toStrictEqual([])
		expect(scanMatrixCases(matrix, distinct, 'today')).toStrictEqual([])
	})

	it('keeps the caret in place when typing in the middle of a focused filter field', async () => {
		const { root, element } = createNativeTableFixture(true)
		const field = document.createElement('input')
		field.type = 'text'
		field.setAttribute('data-table-filter', 'name')
		root.prepend(field)
		const projection = readTable(element)
		const grid = createGrid(projection.schema, { rows: projection.rows })
		const binding = createTableBinding(element, grid, { scope: root })
		try {
			await userEvent.click(field)
			await userEvent.type(field, 'Cr')
			await waitForCondition(
				'initial filter rendered',
				() => grid.filter.filter('name')?.operator === 'contains',
			)
			binding.refresh()
			field.setSelectionRange(1, 1)
			await userEvent.keyboard('eda')
			await waitForCondition('middle edit applied', () => {
				const active = grid.filter.filter('name')
				return active?.operator === 'contains' && active.text === 'Cedar'
			})
			binding.refresh()
			expect(field.value).toBe('Cedar')
			expect(document.activeElement).toBe(field)
			expect(field.selectionStart).toBe(4)
			expect(field.selectionEnd).toBe(4)
			await userEvent.clear(field)
			await userEvent.type(field, ' C r ')
			binding.refresh()
			field.setSelectionRange(2, 2)
			await userEvent.keyboard('e')
			await waitForCondition('padded middle edit applied', () => {
				const active = grid.filter.filter('name')
				return active?.operator === 'contains' && active.text === 'Ce r'
			})
			binding.refresh()
			expect(field.value).toBe(' Ce r ')
			expect(field.selectionStart).toBe(3)
			expect(field.selectionEnd).toBe(3)
		} finally {
			binding.destroy()
			grid.destroy()
			root.remove()
		}
	})

	it('leaves other column filters intact when one filter field clears', async () => {
		const { root, element } = createNativeTableFixture(true)
		const nameField = document.createElement('input')
		nameField.type = 'text'
		nameField.setAttribute('data-table-filter', 'name')
		const idField = document.createElement('input')
		idField.type = 'search'
		idField.setAttribute('data-table-filter', 'id')
		root.prepend(nameField, idField)
		const projection = readTable(element)
		const grid = createGrid(projection.schema, { rows: projection.rows })
		const binding = createTableBinding(element, grid, { scope: root })
		try {
			await userEvent.type(nameField, 'r')
			await userEvent.type(idField, 'b')
			expect(grid.filter.filters()).toStrictEqual([
				{ column: 'name', operator: 'contains', text: 'r' },
				{ column: 'id', operator: 'contains', text: 'b' },
			])
			await userEvent.clear(nameField)
			expect(grid.filter.filter('name')).toBeUndefined()
			expect(grid.filter.filter('id')).toStrictEqual({
				column: 'id',
				operator: 'contains',
				text: 'b',
			})
			expect(grid.view.map((row) => row.id)).toStrictEqual(['birch'])
		} finally {
			binding.destroy()
			grid.destroy()
			root.remove()
		}
	})

	it('ignores input events from disabled and read-only filter fields while still reflecting programmatic filters', () => {
		const { root, element } = createNativeTableFixture(true)
		const disabledField = document.createElement('input')
		disabledField.type = 'text'
		disabledField.disabled = true
		disabledField.setAttribute('data-table-filter', 'name')
		const readOnlyField = document.createElement('input')
		readOnlyField.type = 'search'
		readOnlyField.readOnly = true
		readOnlyField.setAttribute('data-table-filter', 'name')
		root.prepend(disabledField, readOnlyField)
		const projection = readTable(element)
		const grid = createGrid(projection.schema, { rows: projection.rows })
		const errors = createRecorder<readonly [unknown]>()
		const binding = createTableBinding(element, grid, {
			scope: root,
			on: { error: errors.handler },
		})
		try {
			disabledField.value = 'Ash'
			disabledField.dispatchEvent(new InputEvent('input', { bubbles: true }))
			disabledField.dispatchEvent(new CompositionEvent('compositionend', { bubbles: true }))
			readOnlyField.value = 'Cedar'
			readOnlyField.dispatchEvent(new InputEvent('input', { bubbles: true }))
			readOnlyField.dispatchEvent(new CompositionEvent('compositionend', { bubbles: true }))
			expect(grid.filter.filters()).toStrictEqual([])
			expect(errors.count).toBe(0)
			grid.filter.set({ column: 'name', operator: 'contains', text: 'Birch' })
			binding.refresh()
			expect(disabledField.value).toBe('Birch')
			expect(readOnlyField.value).toBe('Birch')
		} finally {
			binding.destroy()
			grid.destroy()
			root.remove()
		}
	})

	it('binds only scoped text and search inputs and leaves every other filter element alone', () => {
		const { root, element, body } = createNativeTableFixture(true)
		const searchField = document.createElement('input')
		searchField.type = 'search'
		searchField.setAttribute('data-table-filter', 'name')
		const defaultField = document.createElement('input')
		defaultField.setAttribute('data-table-filter', 'name')
		const numberField = document.createElement('input')
		numberField.type = 'number'
		numberField.value = '5'
		numberField.setAttribute('data-table-filter', 'name')
		const checkbox = document.createElement('input')
		checkbox.type = 'checkbox'
		checkbox.setAttribute('data-table-filter', 'name')
		const area = document.createElement('textarea')
		area.value = 'authored'
		area.setAttribute('data-table-filter', 'name')
		const select = document.createElement('select')
		select.innerHTML = '<option value="kept">Kept</option>'
		select.setAttribute('data-table-filter', 'name')
		const nested = document.createElement('table')
		nested.innerHTML =
			'<caption><input type="text" data-table-filter="name" value="nested"></caption>'
		requireValue(body.rows[0]).insertCell().append(nested)
		root.prepend(searchField, defaultField, numberField, checkbox, area, select)
		const projection = readTable(element)
		const grid = createGrid(projection.schema, { rows: projection.rows })
		const errors = createRecorder<readonly [unknown]>()
		const binding = createTableBinding(element, grid, {
			scope: root,
			on: { error: errors.handler },
		})
		try {
			grid.filter.set({ column: 'name', operator: 'contains', text: 'Ash' })
			binding.refresh()
			expect(searchField.value).toBe('Ash')
			expect(defaultField.value).toBe('Ash')
			expect(numberField.value).toBe('5')
			expect(area.value).toBe('authored')
			expect(select.value).toBe('kept')
			const nestedField = requireValue(nested.querySelector<HTMLInputElement>('input'))
			expect(nestedField.value).toBe('nested')
			numberField.value = '9'
			numberField.dispatchEvent(new InputEvent('input', { bubbles: true }))
			checkbox.dispatchEvent(new InputEvent('input', { bubbles: true }))
			area.value = 'other'
			area.dispatchEvent(new InputEvent('input', { bubbles: true }))
			select.dispatchEvent(new InputEvent('input', { bubbles: true }))
			nestedField.value = 'Cedar'
			nestedField.dispatchEvent(new InputEvent('input', { bubbles: true }))
			expect(grid.filter.filter('name')).toStrictEqual({
				column: 'name',
				operator: 'contains',
				text: 'Ash',
			})
			expect(errors.count).toBe(0)
		} finally {
			binding.destroy()
			grid.destroy()
			root.remove()
		}
	})

	it('synchronizes two fields for one column, clears non-contains filters, and spares active compositions on render', async () => {
		const { root, element } = createNativeTableFixture(true)
		const first = document.createElement('input')
		first.type = 'text'
		first.setAttribute('data-table-filter', 'name')
		const second = document.createElement('input')
		second.type = 'search'
		second.setAttribute('data-table-filter', 'name')
		root.prepend(first, second)
		const projection = readTable(element)
		const grid = createGrid(projection.schema, { rows: projection.rows })
		const binding = createTableBinding(element, grid, { scope: root })
		try {
			await userEvent.type(first, 'Ash')
			await waitForCondition('second field synced', () => second.value === 'Ash')
			grid.filter.set({ column: 'name', operator: 'equals', value: 'Ash' })
			binding.refresh()
			expect(first.value).toBe('')
			expect(second.value).toBe('')
			grid.filter.set({ column: 'name', operator: 'between', minimum: 'A', maximum: 'C' })
			binding.refresh()
			expect(first.value).toBe('')
			expect(second.value).toBe('')
			first.dispatchEvent(new CompositionEvent('compositionstart', { bubbles: true }))
			first.value = 'ce'
			grid.filter.set({ column: 'name', operator: 'contains', text: 'Birch' })
			binding.refresh()
			expect(first.value).toBe('ce')
			expect(second.value).toBe('Birch')
		} finally {
			binding.destroy()
			grid.destroy()
			root.remove()
		}
	})

	it('preserves case-sensitive contains by default and honors a host CellMatcher when supplied', async () => {
		const { root, element } = createNativeTableFixture(true)
		const field = document.createElement('input')
		field.type = 'text'
		field.setAttribute('data-table-filter', 'name')
		root.prepend(field)
		const projection = readTable(element)
		const strict = createGrid(projection.schema, { rows: projection.rows })
		const strictBinding = createTableBinding(element, strict, { scope: root })
		try {
			await userEvent.type(field, 'ash')
			expect(strict.count).toBe(0)
		} finally {
			strictBinding.destroy()
			strict.destroy()
		}
		const loose = createGrid(projection.schema, {
			rows: projection.rows,
			matchers: { name: matchTextLoosely },
		})
		const looseBinding = createTableBinding(element, loose, { scope: root })
		try {
			await userEvent.clear(field)
			await userEvent.type(field, 'ash')
			expect(loose.count).toBe(1)
			expect(loose.view.map((row) => row.id)).toStrictEqual(['ash'])
		} finally {
			looseBinding.destroy()
			loose.destroy()
			root.remove()
		}
	})

	it('restores filter field values on destroy only where the binding last write still stands and stops listening', () => {
		const { root, element } = createNativeTableFixture(true)
		const restored = document.createElement('input')
		restored.type = 'text'
		restored.value = 'Authored'
		restored.setAttribute('data-table-filter', 'name')
		const kept = document.createElement('input')
		kept.type = 'search'
		kept.value = 'Initial'
		kept.setAttribute('data-table-filter', 'name')
		root.prepend(restored, kept)
		const projection = readTable(element)
		const grid = createGrid(projection.schema, { rows: projection.rows })
		const binding = createTableBinding(element, grid, { scope: root })
		try {
			expect(restored.value).toBe('')
			expect(kept.value).toBe('')
			grid.filter.set({ column: 'name', operator: 'contains', text: 'Ash' })
			binding.refresh()
			expect(restored.value).toBe('Ash')
			expect(kept.value).toBe('Ash')
			kept.value = 'Caller edit'
			binding.destroy()
			expect(restored.value).toBe('Authored')
			expect(kept.value).toBe('Caller edit')
			restored.value = 'Cedar'
			restored.dispatchEvent(new InputEvent('input', { bubbles: true }))
			restored.dispatchEvent(new CompositionEvent('compositionend', { bubbles: true }))
			expect(grid.filter.filter('name')).toStrictEqual({
				column: 'name',
				operator: 'contains',
				text: 'Ash',
			})
		} finally {
			binding.destroy()
			grid.destroy()
			root.remove()
		}
	})

	it('preserves typed filter text on destroy and keeps the authored value when spaces surround the active filter', async () => {
		const { root, element } = createNativeTableFixture(true)
		const typed = document.createElement('input')
		typed.type = 'text'
		typed.value = 'Authored'
		typed.setAttribute('data-table-filter', 'name')
		root.prepend(typed)
		const projection = readTable(element)
		const firstGrid = createGrid(projection.schema, { rows: projection.rows })
		const firstBinding = createTableBinding(element, firstGrid, { scope: root })
		try {
			expect(typed.value).toBe('')
			await userEvent.type(typed, 'Ash')
			firstBinding.refresh()
			firstBinding.destroy()
			expect(typed.value).toBe('Ash')
		} finally {
			firstBinding.destroy()
			firstGrid.destroy()
		}
		typed.remove()
		const padded = document.createElement('input')
		padded.type = 'text'
		padded.value = '  Ash  '
		padded.setAttribute('data-table-filter', 'name')
		root.prepend(padded)
		const secondGrid = createGrid(projection.schema, { rows: projection.rows })
		secondGrid.filter.set({ column: 'name', operator: 'contains', text: 'Ash' })
		const secondBinding = createTableBinding(element, secondGrid, { scope: root })
		try {
			expect(padded.value).toBe('  Ash  ')
			await userEvent.clear(padded)
			await userEvent.type(padded, 'Cedar')
			secondBinding.refresh()
			secondGrid.filter.set({ column: 'name', operator: 'contains', text: 'Birch' })
			secondBinding.refresh()
			expect(padded.value).toBe('Birch')
			secondBinding.destroy()
			expect(padded.value).toBe('  Ash  ')
		} finally {
			secondBinding.destroy()
			secondGrid.destroy()
			root.remove()
		}
	})

	it('keeps the row limit that a person chose when the binding is destroyed', async () => {
		const { root, element } = createNativeTableFixture(true)
		const projection = readTable(element)
		const limit = requireValue(root.querySelector<HTMLSelectElement>('select[data-table-limit]'))
		limit.value = '1'
		const grid = createGrid(projection.schema, { rows: projection.rows, limit: 1 })
		const binding = createTableBinding(element, grid, { scope: root })
		try {
			await userEvent.selectOptions(limit, '2')
			binding.refresh()
			expect(grid.pagination.limit).toBe(2)
			binding.destroy()
			expect(limit.value).toBe('2')
		} finally {
			binding.destroy()
			grid.destroy()
			root.remove()
		}
	})

	it('leaves out scoped controls that belong to a nested table inside the bound table body', () => {
		const { root, element, body } = createNativeTableFixture(true)
		const projection = readTable(element)
		const grid = createGrid(projection.schema, { rows: projection.rows, limit: 2 })
		grid.expansion.expand('cedar')
		const errors = createRecorder<readonly [unknown]>()
		const binding = createTableBinding(element, grid, {
			scope: root,
			detail: renderTableFixtureDetail,
			on: { error: errors.handler },
		})
		try {
			const detailCell = requireValue(body.rows[1]?.cells[0])
			const nestedScope = document.createElement('section')
			nestedScope.innerHTML =
				'<input type="text" data-table-filter="name" value="inner"><input type="checkbox" data-table-page><select data-table-limit><option value="1">1</option><option value="2">2</option></select><button type="button" data-table-move="next">Inner next</button><button type="button" data-table-expand="page" aria-expanded="authored">Inner details</button><output data-table-range>Inner range</output><table><tbody><tr><td>Child</td></tr></tbody></table>'
			detailCell.append(nestedScope)
			const innerField = requireValue(
				nestedScope.querySelector<HTMLInputElement>('input[data-table-filter]'),
			)
			const innerPage = requireValue(
				nestedScope.querySelector<HTMLInputElement>('input[data-table-page]'),
			)
			const innerLimit = requireValue(
				nestedScope.querySelector<HTMLSelectElement>('select[data-table-limit]'),
			)
			const innerNext = requireValue(
				nestedScope.querySelector<HTMLButtonElement>('button[data-table-move="next"]'),
			)
			const innerExpand = requireValue(
				nestedScope.querySelector<HTMLButtonElement>('button[data-table-expand="page"]'),
			)
			const innerRange = requireValue(
				nestedScope.querySelector<HTMLOutputElement>('output[data-table-range]'),
			)
			grid.filter.set({ column: 'name', operator: 'contains', text: 'r' })
			binding.refresh()
			expect(innerField.value).toBe('inner')
			expect(innerLimit.value).toBe('1')
			expect(innerExpand.getAttribute('aria-expanded')).toBe('authored')
			expect(innerRange.value).toBe('Inner range')
			expect(innerPage.checked).toBe(false)
			innerField.value = 'Ash'
			innerField.dispatchEvent(new InputEvent('input', { bubbles: true }))
			innerLimit.value = '1'
			innerLimit.dispatchEvent(new Event('change', { bubbles: true }))
			innerPage.checked = true
			innerPage.dispatchEvent(new Event('change', { bubbles: true }))
			innerNext.click()
			innerExpand.click()
			expect(grid.filter.filter('name')).toStrictEqual({
				column: 'name',
				operator: 'contains',
				text: 'r',
			})
			expect(grid.pagination.limit).toBe(2)
			expect(grid.pagination.page).toBe(1)
			expect(grid.selection.keys.size).toBe(0)
			expect([...grid.expansion.keys]).toStrictEqual(['cedar'])
			expect(errors.count).toBe(0)
		} finally {
			binding.destroy()
			grid.destroy()
			root.remove()
		}
	})

	it('ignores input with isComposing false during composition and applies once across compositionend orders', () => {
		const { root, element } = createNativeTableFixture(true)
		const field = document.createElement('input')
		field.type = 'text'
		field.setAttribute('data-table-filter', 'name')
		root.prepend(field)
		const projection = readTable(element)
		const grid = createGrid(projection.schema, { rows: projection.rows, limit: 1 })
		grid.pagination.move(2)
		const filters = createRecorder<readonly [readonly GridFilter[]]>()
		const errors = createRecorder<readonly [unknown]>()
		grid.emitter.on('filter', filters.handler)
		const binding = createTableBinding(element, grid, {
			scope: root,
			on: { error: errors.handler },
		})
		try {
			field.dispatchEvent(new CompositionEvent('compositionstart', { bubbles: true }))
			field.value = 'r'
			field.dispatchEvent(new InputEvent('input', { bubbles: true, isComposing: false }))
			expect(grid.filter.filters()).toStrictEqual([])
			expect(filters.count).toBe(0)
			expect(grid.pagination.page).toBe(2)
			field.dispatchEvent(new CompositionEvent('compositionend', { bubbles: true }))
			expect(grid.filter.filter('name')).toStrictEqual({
				column: 'name',
				operator: 'contains',
				text: 'r',
			})
			expect(filters.count).toBe(1)
			expect(grid.pagination.page).toBe(1)
			field.dispatchEvent(new CompositionEvent('compositionstart', { bubbles: true }))
			field.value = 'Ash'
			field.dispatchEvent(new CompositionEvent('compositionend', { bubbles: true }))
			field.dispatchEvent(new InputEvent('input', { bubbles: true, isComposing: false }))
			expect(grid.filter.filter('name')).toStrictEqual({
				column: 'name',
				operator: 'contains',
				text: 'Ash',
			})
			expect(filters.count).toBe(2)
			expect(errors.count).toBe(0)
		} finally {
			binding.destroy()
			grid.destroy()
			root.remove()
		}
	})

	it('clears composition tracking on render when a filter field leaves the document and returns', () => {
		const { root, element } = createNativeTableFixture(true)
		const field = document.createElement('input')
		field.type = 'text'
		field.setAttribute('data-table-filter', 'name')
		root.prepend(field)
		const projection = readTable(element)
		const grid = createGrid(projection.schema, { rows: projection.rows })
		const binding = createTableBinding(element, grid, { scope: root })
		try {
			field.dispatchEvent(new CompositionEvent('compositionstart', { bubbles: true }))
			field.remove()
			binding.refresh()
			root.prepend(field)
			grid.filter.set({ column: 'name', operator: 'contains', text: 'Ash' })
			binding.refresh()
			expect(field.value).toBe('Ash')
		} finally {
			binding.destroy()
			grid.destroy()
			root.remove()
		}
	})

	it('emits GridError with CELL when filter text exceeds the contains string limit', () => {
		const { root, element } = createNativeTableFixture(true)
		const field = document.createElement('input')
		field.type = 'text'
		field.setAttribute('data-table-filter', 'name')
		root.prepend(field)
		const projection = readTable(element)
		const grid = createGrid(projection.schema, { rows: projection.rows })
		const errors = createRecorder<readonly [unknown]>()
		const binding = createTableBinding(element, grid, {
			scope: root,
			on: { error: errors.handler },
		})
		try {
			field.value = 'x'.repeat(STRING_LIMIT + 1)
			field.dispatchEvent(new InputEvent('input', { bubbles: true }))
			expect(errors.count).toBe(1)
			expect(isGridError(errors.calls[0]?.[0])).toBe(true)
			expect(isTableBindingError(errors.calls[0]?.[0])).toBe(false)
			expect(
				errors.calls.map(([error]) => (isGridError(error) ? error.code : undefined)),
			).toStrictEqual(['CELL'])
			expect(grid.filter.filters()).toStrictEqual([])
		} finally {
			binding.destroy()
			grid.destroy()
			root.remove()
		}
	})

	it('leaves an equals or between filter in force when an empty filter input or compositionend fires', () => {
		const { root, element } = createNativeTableFixture(true)
		const field = document.createElement('input')
		field.type = 'text'
		field.setAttribute('data-table-filter', 'name')
		root.prepend(field)
		const projection = readTable(element)
		const grid = createGrid(projection.schema, { rows: projection.rows, limit: 1 })
		grid.filter.set({ column: 'name', operator: 'equals', value: 'Cedar' })
		const binding = createTableBinding(element, grid, { scope: root })
		try {
			expect(field.value).toBe('')
			field.value = ''
			field.dispatchEvent(new InputEvent('input', { bubbles: true }))
			field.value = '   '
			field.dispatchEvent(new CompositionEvent('compositionend', { bubbles: true }))
			expect(grid.filter.filter('name')).toStrictEqual({
				column: 'name',
				operator: 'equals',
				value: 'Cedar',
			})
			grid.filter.set({ column: 'name', operator: 'between', minimum: 'A', maximum: 'Z' })
			grid.pagination.move(2)
			field.value = 'other'
			binding.refresh()
			expect(field.value).toBe('')
			field.value = ''
			field.dispatchEvent(new InputEvent('input', { bubbles: true }))
			field.value = '   '
			field.dispatchEvent(new CompositionEvent('compositionend', { bubbles: true }))
			expect(grid.filter.filter('name')).toStrictEqual({
				column: 'name',
				operator: 'between',
				minimum: 'A',
				maximum: 'Z',
			})
			expect(grid.pagination.page).toBe(2)
		} finally {
			binding.destroy()
			grid.destroy()
			root.remove()
		}
	})

	it('matches every observed row-place matrix case and fires every row-place rule row', () => {
		const matrix = parseMatrix('table', tableMatrixMarkdown)
		const rowPlaceMatrix = filterMatrixRows(matrix, (row) =>
			row.checks.some((check) => check.field === 'surface' && check.value === 'row-place'),
		)
		const cases = collectTableRowPlaceCases(TABLE_ROW_PLACE_SUBJECTS)
		const distinct = filterMatrixDistinct(cases)
		expect(distinct.length).toBe(cases.length)
		expect(scanMatrixIdle(rowPlaceMatrix, TABLE_ROW_PLACE_SUBJECTS, 'ruled')).toStrictEqual([])
		expect(scanMatrixCases(matrix, distinct, 'ruled')).toStrictEqual([])
		expect(scanMatrixCases(matrix, distinct, 'today')).toStrictEqual([])
	})

	it('moves an authored row in store order when the page reorders it with insertBefore or moveBefore', async () => {
		const { root, element, body } = createNativeTableFixture(true)
		const projection = readTable(element)
		const grid = createGrid(projection.schema, { rows: projection.rows })
		const binding = createTableBinding(element, grid)
		try {
			const cedar = requireValue(body.rows[0])
			const ash = requireValue(body.rows[1])
			const birch = requireValue(body.rows[2])
			body.insertBefore(birch, cedar)
			await waitForCondition(
				'insertBefore move reaches core',
				() => grid.rows.rows()[0]?.id === 'birch',
			)
			expect(grid.rows.rows().map((row) => row.id)).toStrictEqual(['birch', 'cedar', 'ash'])
			body.insertBefore(birch, ash)
			await waitForCondition(
				'forward insertBefore move reaches core',
				() => grid.rows.rows()[1]?.id === 'birch',
			)
			expect(grid.rows.rows().map((row) => row.id)).toStrictEqual(['cedar', 'birch', 'ash'])
			body.moveBefore(ash, cedar)
			await waitForCondition(
				'moveBefore move reaches core',
				() => grid.rows.rows()[0]?.id === 'ash',
			)
			expect(grid.rows.rows().map((row) => row.id)).toStrictEqual(['ash', 'cedar', 'birch'])
			body.moveBefore(ash, null)
			await waitForCondition(
				'moveBefore end move reaches core',
				() => grid.rows.rows()[2]?.id === 'ash',
			)
			expect(grid.rows.rows().map((row) => row.id)).toStrictEqual(['cedar', 'birch', 'ash'])
		} finally {
			binding.destroy()
			grid.destroy()
			root.remove()
		}
	})

	it('places inserted and moved rows before the single render that follows reconciliation', async () => {
		const { root, element, body } = createNativeTableFixture(true)
		const projection = readTable(element)
		const grid = createGrid(projection.schema, { rows: projection.rows })
		const binding = createTableBinding(element, grid)
		const timeline = createRecorder<readonly [string]>()
		const renders = createRecorder()
		try {
			grid.emitter.on('write', (key) => timeline.handler(`write:${key}`))
			binding.emitter.on('render', () => {
				renders.handler()
				timeline.handler(
					`render:${grid.rows
						.rows()
						.map((row) => row.id)
						.join(',')}`,
				)
			})
			const cedar = requireValue(body.rows[0])
			const ash = requireValue(body.rows[1])
			const birch = requireValue(body.rows[2])
			const elm = createTableFixtureRow({ id: 'elm', name: 'Elm', age: 25 })
			body.insertBefore(elm, ash)
			body.insertBefore(birch, cedar)
			await waitForCondition('reconcile renders once', () => renders.count === 1)
			await waitForDelay(20)
			expect(renders.count).toBe(1)
			expect(timeline.calls.at(-1)).toStrictEqual(['render:birch,cedar,elm,ash'])
			expect(timeline.calls.filter(([entry]) => entry.startsWith('render:'))).toHaveLength(1)
		} finally {
			binding.destroy()
			grid.destroy()
			root.remove()
		}
	})

	it('skips a detail row as a follower when placing inserted or moved rows', async () => {
		const { root, element, body } = createNativeTableFixture(true)
		const projection = readTable(element)
		const grid = createGrid(projection.schema, { rows: projection.rows })
		const binding = createTableBinding(element, grid, { detail: renderTableFixtureDetail })
		try {
			const cedar = requireValue(body.rows[0])
			const birch = requireValue(body.rows[2])
			grid.expansion.expand(['cedar', 'birch'])
			binding.refresh()
			const cedarDetail = requireValue(cedar.nextElementSibling)
			const birchDetail = requireValue(birch.nextElementSibling)
			const elm = createTableFixtureRow({ id: 'elm', name: 'Elm', age: 25 })
			body.insertBefore(elm, cedarDetail)
			await waitForCondition(
				'row inserted before mid detail reaches core',
				() => grid.rows.row('elm') !== undefined,
			)
			expect(grid.rows.rows().map((row) => row.id)).toStrictEqual(['cedar', 'elm', 'ash', 'birch'])
			const oak = createTableFixtureRow({ id: 'oak', name: 'Oak', age: 35 })
			body.insertBefore(oak, birchDetail)
			await waitForCondition(
				'row inserted before final detail reaches core',
				() => grid.rows.row('oak') !== undefined,
			)
			expect(grid.rows.rows().map((row) => row.id)).toStrictEqual([
				'cedar',
				'elm',
				'ash',
				'birch',
				'oak',
			])
			body.insertBefore(cedar, birchDetail)
			await waitForCondition(
				'row moved before final detail lands before oak',
				() => grid.rows.rows()[3]?.id === 'cedar',
			)
			expect(grid.rows.rows().map((row) => row.id)).toStrictEqual([
				'elm',
				'ash',
				'birch',
				'cedar',
				'oak',
			])
		} finally {
			binding.destroy()
			grid.destroy()
			root.remove()
		}
	})

	it('ignores rows inserted or moved inside a nested table cell', async () => {
		const { root, element, body } = createNativeTableFixture(true)
		const projection = readTable(element)
		const grid = createGrid(projection.schema, { rows: projection.rows })
		const binding = createTableBinding(element, grid)
		const writes = createRecorder<readonly [string]>()
		try {
			const cedar = requireValue(body.rows[0])
			const nested = document.createElement('table')
			nested.innerHTML =
				'<tbody><tr data-table-key="inner-1"><td>One</td></tr><tr data-table-key="inner-2"><td>Two</td></tr></tbody>'
			cedar.insertCell().append(nested)
			binding.refresh()
			grid.emitter.on('write', writes.handler)
			const nestedBody = requireValue(nested.tBodies[0])
			const innerOne = requireValue(nestedBody.rows[0])
			const innerTwo = requireValue(nestedBody.rows[1])
			const innerThree = document.createElement('tr')
			innerThree.setAttribute('data-table-key', 'inner-3')
			innerThree.insertCell().textContent = 'Three'
			nestedBody.insertBefore(innerThree, innerOne)
			nestedBody.insertBefore(innerTwo, innerThree)
			binding.refresh()
			await waitForDelay(20)
			expect(grid.rows.rows().map((row) => row.id)).toStrictEqual(['cedar', 'ash', 'birch'])
			expect(writes.count).toBe(0)
		} finally {
			binding.destroy()
			grid.destroy()
			root.remove()
		}
	})

	it('updates store order for inserted and moved rows under a sort while keeping the view sorted', async () => {
		const { root, element, body } = createNativeTableFixture(true)
		const projection = readTable(element)
		const grid = createGrid(projection.schema, { rows: projection.rows })
		const binding = createTableBinding(element, grid)
		try {
			const ash = requireValue(body.rows[1])
			const birch = requireValue(body.rows[2])
			grid.sort.set({ column: 'name', direction: 'ascending' })
			binding.refresh()
			const elm = createTableFixtureRow({ id: 'elm', name: 'Elm', age: 25 })
			body.insertBefore(elm, birch)
			await waitForCondition('sorted insert reaches core', () => grid.rows.row('elm') !== undefined)
			expect(grid.rows.rows().map((row) => row.id)).toStrictEqual(['cedar', 'ash', 'elm', 'birch'])
			expect(grid.view.map((row) => row.id)).toStrictEqual(['ash', 'birch', 'cedar', 'elm'])
			expect(readTableFixtureKeys(body)).toStrictEqual(['ash', 'birch', 'cedar', 'elm'])
			body.insertBefore(birch, ash)
			await waitForCondition('sorted move reaches core', () => grid.rows.rows()[1]?.id === 'birch')
			expect(grid.rows.rows().map((row) => row.id)).toStrictEqual(['cedar', 'birch', 'ash', 'elm'])
			expect(grid.view.map((row) => row.id)).toStrictEqual(['ash', 'birch', 'cedar', 'elm'])
			expect(readTableFixtureKeys(body)).toStrictEqual(['ash', 'birch', 'cedar', 'elm'])
			grid.sort.remove()
			binding.refresh()
			expect(readTableFixtureKeys(body)).toStrictEqual(['cedar', 'birch', 'ash', 'elm'])
		} finally {
			binding.destroy()
			grid.destroy()
			root.remove()
		}
	})

	it('writes nothing to row order on a cell edit, a same-place move, a binding write, or a refresh', async () => {
		const { root, element, body } = createNativeTableFixture(true)
		const projection = readTable(element)
		const grid = createGrid(projection.schema, { rows: projection.rows })
		const binding = createTableBinding(element, grid)
		const writes = createRecorder<readonly [string]>()
		try {
			const cedar = requireValue(body.rows[0])
			const ash = requireValue(body.rows[1])
			const birch = requireValue(body.rows[2])
			grid.emitter.on('write', writes.handler)
			body.insertBefore(cedar, ash)
			body.append(birch)
			binding.refresh()
			await waitForDelay(20)
			expect(writes.count).toBe(0)
			expect(grid.rows.rows().map((row) => row.id)).toStrictEqual(['cedar', 'ash', 'birch'])
			grid.sort.set({ column: 'name', direction: 'ascending' })
			binding.refresh()
			expect(writes.count).toBe(0)
			expect(grid.rows.rows().map((row) => row.id)).toStrictEqual(['cedar', 'ash', 'birch'])
			requireValue(cedar.querySelector('[data-table-column="age"]')).textContent = '35'
			await waitForCondition('cell edit reaches core', () => grid.rows.row('cedar')?.age === 35)
			expect(writes.calls).toStrictEqual([['cedar']])
			expect(grid.rows.rows().map((row) => row.id)).toStrictEqual(['cedar', 'ash', 'birch'])
			grid.filter.set({ column: 'name', operator: 'contains', text: 'Ash' })
			grid.pagination.resize(1)
			binding.refresh()
			binding.refresh()
			await waitForDelay(20)
			expect(writes.calls).toStrictEqual([['cedar']])
			expect(grid.rows.rows().map((row) => row.id)).toStrictEqual(['cedar', 'ash', 'birch'])
		} finally {
			binding.destroy()
			grid.destroy()
			root.remove()
		}
	})

	it('matches the page order after one turn that inserts, moves, and removes several rows', async () => {
		const { root, element, body } = createNativeTableFixture(true)
		const projection = readTable(element)
		const grid = createGrid(projection.schema, { rows: projection.rows })
		const binding = createTableBinding(element, grid)
		try {
			const cedar = requireValue(body.rows[0])
			const ash = requireValue(body.rows[1])
			const birch = requireValue(body.rows[2])
			const elm = createTableFixtureRow({ id: 'elm', name: 'Elm', age: 25 })
			const oak = createTableFixtureRow({ id: 'oak', name: 'Oak', age: 35 })
			const pine = createTableFixtureRow({ id: 'pine', name: 'Pine', age: 45 })
			ash.remove()
			body.insertBefore(birch, cedar)
			body.insertBefore(elm, birch)
			body.insertBefore(oak, cedar)
			body.append(pine)
			await waitForCondition(
				'mixed turn settles in core',
				() => grid.rows.row('pine') !== undefined && grid.rows.row('ash') === undefined,
			)
			expect(grid.rows.rows().map((row) => row.id)).toStrictEqual([
				'elm',
				'birch',
				'oak',
				'cedar',
				'pine',
			])
			expect(readTableFixtureKeys(body)).toStrictEqual(['elm', 'birch', 'oak', 'cedar', 'pine'])
		} finally {
			binding.destroy()
			grid.destroy()
			root.remove()
		}
	})
})
