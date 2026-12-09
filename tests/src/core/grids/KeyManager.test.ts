import type { GridEventMap, GridKey } from '@src/core'
import { ContractError } from '@orkestrel/contract'
import { createEmitter } from '@orkestrel/emitter'
import { createRecorder } from '@orkestrel/test'
import { KeyManager } from '@src/core'
import { describe, expect, it } from 'vitest'
import {
	createPartialEmitterStub,
	KeyStore,
	noopCallback,
	readEmptyArray,
	readEmptyKeySet,
} from '../../../setup.js'

const rows: readonly GridKey[] = ['1', '2', '3']

describe('KeyManager', () => {
	it('applies the 0/1/N forms over the keys a caller may address', () => {
		const emitter = createEmitter<GridEventMap>()
		const held = new KeyStore()
		const keys = new KeyManager({
			emitter,
			event: 'select',
			gate: () => undefined,
			keys: () => rows,
			read: () => held.keys,
			write: (next) => {
				held.keys = next
			},
		})

		expect(keys.change('1', () => true)).toBe(true)
		expect(keys.change(['2', '3'], () => true)).toBe(true)
		expect(keys.change(undefined, () => false)).toBeUndefined()
		expect(keys.keys.size).toBe(0)
	})

	it('refuses a batch naming an unknown key without moving the set', () => {
		const emitter = createEmitter<GridEventMap>()
		const held = new KeyStore(['1'])
		const keys = new KeyManager({
			emitter,
			event: 'expand',
			gate: () => undefined,
			keys: () => rows,
			read: () => held.keys,
			write: (next) => {
				held.keys = next
			},
		})

		expect(keys.change(['2', 'missing'], () => true)).toBe(false)
		expect([...keys.keys]).toStrictEqual(['1'])
	})

	it('announces its own event only when the set moves', () => {
		const emitter = createEmitter<GridEventMap>()
		const expansions = createRecorder<GridEventMap['expand']>()
		const selections = createRecorder<GridEventMap['select']>()
		emitter.on('expand', expansions.handler)
		emitter.on('select', selections.handler)
		const held = new KeyStore()
		const keys = new KeyManager({
			emitter,
			event: 'expand',
			gate: () => undefined,
			keys: () => rows,
			read: () => held.keys,
			write: (next) => {
				held.keys = next
			},
		})

		keys.change('1', () => true)
		keys.change('1', () => true)

		expect(expansions.count).toBe(1)
		expect(selections.count).toBe(0)
	})

	it('hands back an owned key set and passes the gate throw through', () => {
		const emitter = createEmitter<GridEventMap>()
		const held = new KeyStore(['1'])
		const open = new KeyManager({
			emitter,
			event: 'select',
			gate: () => undefined,
			keys: () => rows,
			read: () => held.keys,
			write: (next) => {
				held.keys = next
			},
		})
		const closed = new KeyManager({
			emitter,
			event: 'select',
			gate: () => {
				throw new Error('gated')
			},
			keys: () => rows,
			read: () => held.keys,
			write: (next) => {
				held.keys = next
			},
		})

		expect(open.keys).not.toBe(held.keys)
		expect([...open.keys]).toStrictEqual(['1'])
		expect(() => closed.change('2', () => true)).toThrow('gated')
		expect([...open.keys]).toStrictEqual(['1'])
	})

	it('refuses malformed options, unknown keys, symbol keys, and legacy positional calls with ContractError', () => {
		const emitter = createEmitter<GridEventMap>()
		const base = {
			emitter,
			event: 'select',
			gate: noopCallback,
			keys: readEmptyArray,
			read: readEmptyKeySet,
			write: noopCallback,
		}
		const invalidOptions: readonly unknown[] = [
			null,
			{ ...base, extra: true },
			{ ...base, [Symbol('extra')]: true },
			{ ...base, emitter: createPartialEmitterStub() },
			{ ...base, event: 'sort' },
			{ ...base, keys: 'not-a-function' },
		]

		for (const candidate of invalidOptions) {
			expect(() => Reflect.construct(KeyManager, [candidate])).toThrow(ContractError)
		}
		expect(() =>
			Reflect.construct(KeyManager, [
				emitter,
				'select',
				() => undefined,
				() => rows,
				() => new Set<GridKey>(),
				() => undefined,
			]),
		).toThrow(ContractError)
		expect(Object.getOwnPropertyDescriptor(KeyManager.prototype, 'change')?.configurable).toBe(
			false,
		)
	})
})
