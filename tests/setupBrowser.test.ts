import { describe, expect, it } from 'vitest'
import { requireValue } from '@orkestrel/test'
import {
	buildTableBrowserScenarios,
	CallbackControl,
	collectTableBrowserCases,
	collectTableFilterFieldCases,
	createNativeTableFixture,
	createTableBrowserHarness,
	driveTableBrowserCase,
	driveTableFilterFieldCase,
	readTableFixtureKeys,
	renderTableFixtureDetail,
	renderTableFixtureRow,
	TableBrowserHarness,
} from './setupBrowser.js'

describe('native table fixtures', () => {
	it('builds connected fixtures and patches values without replacing actions', () => {
		const { root, body, element } = createNativeTableFixture(true)
		try {
			expect(element.isConnected).toBe(true)
			expect(root.querySelector<HTMLOutputElement>('output[data-table-range]')?.value).toBe(
				'Authored range',
			)
			expect(root.querySelectorAll('button[data-table-move]')).toHaveLength(2)
			expect(root.querySelector<HTMLSelectElement>('select[data-table-limit]')?.value).toBe('')
			expect(root.querySelector('[data-table-expand="page"]')?.textContent).toBe('Page details')
			expect(readTableFixtureKeys(body)).toEqual(['cedar', 'ash', 'birch'])
			const row = requireValue(body.rows[0])
			const button = row.querySelector('button')
			renderTableFixtureRow(row, { id: 'cedar', name: 'Updated', age: 32 })
			expect(row.cells[1]?.textContent).toBe('Updated')
			expect(row.querySelector('button')).toBe(button)
			const detail = body.insertRow()
			detail.insertCell()
			renderTableFixtureDetail(detail, { id: 'cedar', name: 'Updated' })
			expect(detail.textContent).toBe('Details for Updated')
			expect(readTableFixtureKeys(body)).toHaveLength(3)
		} finally {
			root.remove()
		}
	})

	it('tracks callback refusal and stop flags on CallbackControl', () => {
		const control = new CallbackControl(true)

		expect(control.refused).toBe(true)
		expect(control.stopped).toBe(false)
		control.accept()
		control.stop()
		expect(control.refused).toBe(false)
		expect(control.stopped).toBe(true)
	})

	it('drives TableBrowserHarness, matrix cases, and browser scenarios', async () => {
		const harness = createTableBrowserHarness('authored')
		try {
			expect(harness).toBeInstanceOf(TableBrowserHarness)
			await harness.arrange('bound')
			expect(harness.state).toBe('bound')
			expect(await harness.act('change-limit', 'valid')).toBe('applied')
			expect(harness.state).toBe('paged')
		} finally {
			harness.destroy()
		}

		const observed = await driveTableBrowserCase({
			surface: 'browser',
			from: 'paged',
			event: 'click-move',
			ownership: 'model',
			input: 'valid',
		})
		expect(observed.observed).toStrictEqual({ to: 'tail', outcome: 'applied' })

		const collected = await collectTableBrowserCases([
			{
				surface: 'browser',
				from: 'bound',
				event: 'destroy',
				ownership: 'authored',
				input: 'valid',
			},
			{
				surface: 'browser',
				from: 'paged',
				event: 'dom-insert-hidden',
				ownership: 'authored',
				input: 'valid',
			},
			{
				surface: 'browser',
				from: 'empty',
				event: 'dom-insert-hidden',
				ownership: 'authored',
				input: 'valid',
			},
			{
				surface: 'browser',
				from: 'paged',
				event: 'dom-remove-hidden',
				ownership: 'authored',
				input: 'valid',
			},
			{
				surface: 'browser',
				from: 'empty',
				event: 'dom-remove-hidden',
				ownership: 'authored',
				input: 'valid',
			},
		])
		expect(collected).toHaveLength(5)
		expect(collected.map((entry) => entry.observed)).toStrictEqual([
			{ to: 'destroyed', outcome: 'applied' },
			{ to: 'paged', outcome: 'applied' },
			{ to: 'empty', outcome: 'applied' },
			{ to: 'bound', outcome: 'applied' },
			{ to: 'empty', outcome: 'applied' },
		])
		expect(buildTableBrowserScenarios().length).toBeGreaterThan(0)
	})

	it('drives filter-field matrix cases with page, filter, error count, and code observations', () => {
		const applied = driveTableFilterFieldCase({
			surface: 'filter-field',
			event: 'input',
			composition: 'idle',
			prior: 'absent',
			text: 'changed',
			column: 'declared',
		})
		expect(applied.observed).toStrictEqual({
			outcome: 'applied',
			page: 'first',
			filter: 'changed',
			errors: 'zero',
			code: 'absent',
		})

		const collected = collectTableFilterFieldCases([
			{
				surface: 'filter-field',
				event: 'input',
				composition: 'idle',
				prior: 'equals',
				text: 'empty',
				column: 'declared',
			},
			{
				surface: 'filter-field',
				event: 'compositionend',
				composition: 'active',
				prior: 'other',
				text: 'changed',
				column: 'refused',
			},
		])
		expect(collected.map((entry) => entry.observed)).toStrictEqual([
			{
				outcome: 'ignored',
				page: 'kept',
				filter: 'equals',
				errors: 'zero',
				code: 'absent',
			},
			{
				outcome: 'refused',
				page: 'kept',
				filter: 'other',
				errors: 'one',
				code: 'STRUCTURE',
			},
		])

		expect(() =>
			driveTableFilterFieldCase({
				surface: 'filter-field',
				event: 'unknown',
				composition: 'idle',
				prior: 'absent',
				text: 'empty',
				column: 'declared',
			}),
		).toThrow('Unknown filter-field event')
	})
})
