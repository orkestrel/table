import type { EmitterInterface } from '@orkestrel/emitter'
import type { GridEventMap, GridKey, KeyManagerInterface, KeyManagerOptions } from '../types.js'
import {
	INTRINSICS,
	isFunction,
	pinMembers,
	requiredOption,
	resolveOptionFields,
} from '@orkestrel/contract'
import { computeKeys } from '../helpers.js'
import { isGridEmitter } from '../validators.js'

/**
 * Manages the key set one grid axis holds, and announces moves on its configured event.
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
export class KeyManager implements KeyManagerInterface {
	static readonly #fields = INTRINSICS.freeze({
		emitter: requiredOption(isGridEmitter),
		event: requiredOption(KeyManager.#isEvent),
		gate: requiredOption(isFunction),
		keys: requiredOption(KeyManager.#isKeys),
		read: requiredOption(KeyManager.#isRead),
		write: requiredOption(isFunction),
	})

	readonly #emitter: EmitterInterface<GridEventMap>
	readonly #event: 'select' | 'expand'
	readonly #gate: () => void
	readonly #keys: () => readonly GridKey[]
	readonly #read: () => ReadonlySet<GridKey>
	readonly #write: (keys: ReadonlySet<GridKey>) => void

	/**
	 * Creates a key-set shell over one grid's private store.
	 *
	 * @param options - The axis event, emitter, lifecycle gate, row-key reader, and backing store callbacks.
	 */
	constructor(options: KeyManagerOptions) {
		const resolved = resolveOptionFields(options, KeyManager.#fields, { door: 'KeyManager' })
		this.#emitter = resolved.emitter
		this.#event = resolved.event
		this.#gate = resolved.gate
		this.#keys = resolved.keys
		this.#read = resolved.read
		this.#write = resolved.write
	}

	/** Holds an owned copy of the keys held on this axis. */
	get keys(): ReadonlySet<GridKey> {
		return new Set(this.#read())
	}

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
	): boolean | undefined {
		this.#gate()
		const previous = this.#read()
		const next = computeKeys(this.#keys(), previous, input, include)
		if (next === undefined) return false
		if (next !== previous) {
			this.#write(next)
			this.#emitter.emit(this.#event, new Set(next))
		}

		return input === undefined ? undefined : true
	}

	static #isEvent(value: unknown): value is 'select' | 'expand' {
		return value === 'select' || value === 'expand'
	}

	static #isKeys(value: unknown): value is () => readonly GridKey[] {
		return isFunction(value)
	}

	static #isRead(value: unknown): value is () => ReadonlySet<GridKey> {
		return isFunction(value)
	}

	static {
		pinMembers(KeyManager.prototype, 'KeyManager')
	}
}
