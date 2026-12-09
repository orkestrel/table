import type { GridSchema } from '@src/core'
import { attempt } from '@orkestrel/contract'
import { cloneRow, cloneGridSchema, isGridError, ownGridSchema } from '@src/core'
import { createAccessorSchema, createGridSchema } from '../../setup.js'
import { describe, expect, it } from 'vitest'

describe('grid cloners', () => {
	it('owns and freezes a row without changing its scalar cells', () => {
		const row = { id: '1', name: 'Ada', age: 36 }
		const clone = cloneRow(row)

		row.name = 'Changed'

		expect(clone).toStrictEqual({ id: '1', name: 'Ada', age: 36 })
		expect(clone).not.toBe(row)
		expect(Object.isFrozen(clone)).toBe(true)
	})

	it('owns and freezes every nested column, choice, list, and metadata record', () => {
		const schema = createGridSchema()
		const meta = schema.columns[2]?.meta
		const clone = cloneGridSchema(schema)

		expect(clone).toEqual(schema)
		expect(clone).not.toBe(schema)
		expect(clone.columns).not.toBe(schema.columns)
		expect(clone.columns[0]).not.toBe(schema.columns[0])
		expect(clone.columns[2]?.meta).not.toBe(meta)
		expect(Object.isFrozen(clone)).toBe(true)
		expect(Object.isFrozen(clone.columns)).toBe(true)
		expect(clone.columns.every((column) => Object.isFrozen(column))).toBe(true)
		expect(clone.columns[4]?.cell === 'choice' && Object.isFrozen(clone.columns[4].choices)).toBe(
			true,
		)
		expect(
			clone.columns[4]?.cell === 'choice' &&
				clone.columns[4].choices.every((entry) => Object.isFrozen(entry)),
		).toBe(true)
		expect(Object.isFrozen(clone.columns[2]?.meta)).toBe(true)
	})

	it('keeps caller mutations out of nested choice and metadata snapshots', () => {
		const meta = { renderer: { align: 'end' } }
		const choices = [{ value: 'live', label: 'Live' }]
		const schema: GridSchema = {
			key: 'id',
			columns: [
				{ cell: 'text', key: 'id', meta },
				{ cell: 'choice', key: 'status', choices },
			],
		}
		const clone = cloneGridSchema(schema)

		meta.renderer.align = 'start'
		choices[0] = { value: 'draft', label: 'Draft' }

		expect(clone.columns[0]?.meta).toEqual({ renderer: { align: 'end' } })
		expect(clone.columns[1]?.cell === 'choice' ? clone.columns[1].choices : []).toEqual([
			{ value: 'live', label: 'Live' },
		])
	})

	it('translates metadata ownership refusal into a schema-coded GridError', () => {
		const schema: GridSchema = createAccessorSchema()
		const outcome = attempt(() => cloneGridSchema(schema))
		const error = outcome.success ? undefined : outcome.error

		expect(isGridError(error)).toBe(true)
		expect(isGridError(error) ? error.code : undefined).toBe('SCHEMA')
		expect(isGridError(error) ? error.context?.column : undefined).toBe('id')
	})

	it('owns, freezes, and audits a valid schema without holding reachable symbol cache state', () => {
		const schema: GridSchema = { key: 'id', columns: [{ cell: 'text', key: 'id' }] }
		const owned = ownGridSchema(schema)

		expect(Object.getOwnPropertySymbols(ownGridSchema)).toStrictEqual([])
		expect(owned).toStrictEqual({ key: 'id', columns: [{ cell: 'text', key: 'id' }] })
		expect(owned).not.toBe(schema)
		expect(Object.isFrozen(owned)).toBe(true)
		expect(Object.isFrozen(owned.columns)).toBe(true)
		expect(Object.isFrozen(owned.columns[0])).toBe(true)
	})

	it('refuses invalid and caller-frozen invalid schemas with a schema-coded GridError', () => {
		const frozenInvalid = Object.freeze({ columns: Object.freeze([]) })
		const missingKey = Object.freeze({
			key: 'missing',
			columns: Object.freeze([Object.freeze({ cell: 'text', key: 'id' })]),
		})

		for (const candidate of ['bad', { columns: [] }, frozenInvalid, missingKey]) {
			const outcome = attempt(() => ownGridSchema(candidate))
			const error = outcome.success ? undefined : outcome.error
			expect(isGridError(error)).toBe(true)
			expect(isGridError(error) ? error.code : undefined).toBe('SCHEMA')
		}
	})
})
