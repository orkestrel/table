import type { GridColumn, GridEventMap, GridOrder } from '@src/core'
import { ContractError } from '@orkestrel/contract'
import { createEmitter } from '@orkestrel/emitter'
import { createRecorder } from '@orkestrel/test'
import { SortManager } from '@src/core'
import { describe, expect, it } from 'vitest'
import {
	compareTextByLength,
	createGridFixture,
	createPartialEmitterStub,
	noopCallback,
	readEmptyArray,
	readGridError,
} from '../../../setup.js'

describe('SortManager', () => {
	it('sets one or many terms and replaces a term in place', () => {
		const grid = createGridFixture()

		grid.sort.set({ column: 'name', direction: 'ascending' })
		grid.sort.set([
			{ column: 'age', direction: 'descending' },
			{ column: 'name', direction: 'descending' },
		])

		expect(grid.sort.order('name')).toStrictEqual({ column: 'name', direction: 'descending' })
		expect(grid.sort.orders()).toStrictEqual([
			{ column: 'name', direction: 'descending' },
			{ column: 'age', direction: 'descending' },
		])
	})

	it('returns fresh frozen term snapshots', () => {
		const grid = createGridFixture()
		grid.sort.set({ column: 'age', direction: 'ascending' })

		expect(grid.sort.orders()).not.toBe(grid.sort.orders())
		expect(Object.isFrozen(grid.sort.orders())).toBe(true)
		expect(Object.isFrozen(grid.sort.order('age'))).toBe(true)
	})

	it('refuses an undeclared column atomically', () => {
		const grid = createGridFixture()
		grid.sort.set({ column: 'name', direction: 'ascending' })

		expect(
			readGridError(() =>
				grid.sort.set([
					{ column: 'age', direction: 'ascending' },
					{ column: 'missing', direction: 'ascending' },
				]),
			),
		).toBe('COLUMN')
		expect(grid.sort.orders()).toStrictEqual([{ column: 'name', direction: 'ascending' }])
	})

	it('removes zero, one, or many terms and keeps no-ops silent', () => {
		const grid = createGridFixture()
		const sorts = createRecorder<GridEventMap['sort']>()
		grid.sort.set([
			{ column: 'name', direction: 'ascending' },
			{ column: 'age', direction: 'descending' },
		])
		grid.emitter.on('sort', sorts.handler)

		grid.sort.set([])
		expect(grid.sort.remove([])).toBe(true)
		expect(grid.sort.remove('status')).toBe(true)
		expect(grid.sort.remove(['age', 'missing'])).toBe(false)
		expect(grid.sort.remove('age')).toBe(true)
		grid.sort.remove()
		grid.sort.remove()

		expect(grid.sort.orders()).toStrictEqual([])
		expect(sorts.count).toBe(2)
	})

	it('routes a column through its comparator override in both directions', () => {
		const grid = createGridFixture({ comparators: { name: compareTextByLength } })

		grid.sort.set({ column: 'name', direction: 'ascending' })
		expect(grid.view.map((row) => row.name)).toStrictEqual(['Ada', 'Lin', 'Alan', 'Grace'])
		grid.sort.set({ column: 'name', direction: 'descending' })
		expect(grid.view.map((row) => row.name)).toStrictEqual(['Grace', 'Alan', 'Ada', 'Lin'])
	})

	it('constructs standalone, isolates post-construction schema mutations, and refuses invalid inputs', () => {
		const emitter = createEmitter<GridEventMap>()
		const sorts = createRecorder<GridEventMap['sort']>()
		emitter.on('sort', sorts.handler)
		const columns: GridColumn[] = [
			{ cell: 'text', key: 'id' },
			{ cell: 'text', key: 'name' },
		]
		const schema = { key: 'id', columns }
		const state: { orders: readonly GridOrder[] } = { orders: [] }
		const manager = new SortManager({
			schema,
			emitter,
			gate: () => undefined,
			read: () => state.orders,
			write: (next) => {
				state.orders = next
			},
		})

		columns.push({ cell: 'number', key: 'injected' })
		manager.set({ column: 'name', direction: 'ascending' })
		expect(manager.orders()).toStrictEqual([{ column: 'name', direction: 'ascending' }])
		expect(sorts.count).toBe(1)
		expect(readGridError(() => manager.set({ column: 'injected', direction: 'ascending' }))).toBe(
			'COLUMN',
		)

		expect(
			readGridError(() =>
				Reflect.construct(SortManager, [
					{
						schema: { columns: [] },
						emitter,
						gate: () => undefined,
						read: () => [],
						write: () => undefined,
					},
				]),
			),
		).toBe('SCHEMA')

		const base = {
			schema: { key: 'id', columns: [{ cell: 'text', key: 'id' }] },
			emitter,
			gate: noopCallback,
			read: readEmptyArray,
			write: noopCallback,
		}
		for (const candidate of [
			null,
			{ ...base, extra: true },
			{ ...base, [Symbol('extra')]: true },
			{ ...base, schema: undefined },
			{ ...base, emitter: createPartialEmitterStub() },
		]) {
			expect(() => Reflect.construct(SortManager, [candidate])).toThrow(ContractError)
		}
		expect(() =>
			Reflect.construct(SortManager, [
				base.schema,
				emitter,
				() => undefined,
				() => [],
				() => undefined,
			]),
		).toThrow(ContractError)
		expect(Object.getOwnPropertyDescriptor(SortManager.prototype, 'set')?.configurable).toBe(false)
	})
})
