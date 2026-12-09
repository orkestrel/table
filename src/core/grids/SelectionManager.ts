import type { GridKey, SelectionManagerInterface, SelectionManagerOptions } from '../types.js'
import {
	INTRINSICS,
	isFunction,
	pinMembers,
	requiredOption,
	resolveOptionFields,
} from '@orkestrel/contract'
import { isGridEmitter } from '../validators.js'
import { KeyManager } from './KeyManager.js'

/**
 * Manages the keys of the rows somebody has picked.
 *
 * @example
 * ```ts
 * import type { GridEventMap, GridKey } from '@orkestrel/table'
 * import { createEmitter } from '@orkestrel/emitter'
 * import { SelectionManager } from '@orkestrel/table'
 *
 * const state: { held: ReadonlySet<GridKey> } = { held: new Set() }
 * const manager = new SelectionManager({
 * 	emitter: createEmitter<GridEventMap>(),
 * 	gate: () => undefined,
 * 	keys: () => ['1'],
 * 	read: () => state.held,
 * 	write: (next) => {
 * 		state.held = next
 * 	},
 * })
 * manager.select('1') // true
 * ```
 */
export class SelectionManager implements SelectionManagerInterface {
	static readonly #fields = INTRINSICS.freeze({
		emitter: requiredOption(isGridEmitter),
		gate: requiredOption(isFunction),
		keys: requiredOption(SelectionManager.#isKeys),
		read: requiredOption(SelectionManager.#isRead),
		write: requiredOption(isFunction),
	})

	readonly #keys: KeyManager

	/**
	 * Creates a selection manager over one grid's private stores.
	 *
	 * @param options - The emitter, lifecycle gate, row-key reader, and selection store callbacks.
	 */
	constructor(options: SelectionManagerOptions) {
		const resolved = resolveOptionFields(options, SelectionManager.#fields, {
			door: 'SelectionManager',
		})
		this.#keys = new KeyManager({
			emitter: resolved.emitter,
			event: 'select',
			gate: resolved.gate,
			keys: resolved.keys,
			read: resolved.read,
			write: resolved.write,
		})
	}

	/** Returns the keys of the rows picked. */
	get keys(): ReadonlySet<GridKey> {
		return this.#keys.keys
	}

	/** Picks every row the grid holds. */
	select(): void
	/** Picks one row. */
	select(key: GridKey): boolean
	/** Picks several rows. */
	select(keys: readonly GridKey[]): boolean
	/** Picks one or more rows. */
	select(input?: GridKey | readonly GridKey[]): void | boolean {
		return this.#keys.change(input, () => true)
	}

	/** Drops every pick. */
	clear(): void
	/** Drops one pick. */
	clear(key: GridKey): boolean
	/** Drops several picks. */
	clear(keys: readonly GridKey[]): boolean
	/** Drops one or more picks. */
	clear(input?: GridKey | readonly GridKey[]): void | boolean {
		return this.#keys.change(input, () => false)
	}

	/** Picks one row or drops it when already picked. */
	toggle(key: GridKey): boolean
	/** Turns several rows around independently. */
	toggle(keys: readonly GridKey[]): boolean
	/** Turns one or more rows around independently. */
	toggle(input: GridKey | readonly GridKey[]): boolean {
		return this.#keys.change(input, (included) => !included) === true
	}

	static #isKeys(value: unknown): value is () => readonly GridKey[] {
		return isFunction(value)
	}

	static #isRead(value: unknown): value is () => ReadonlySet<GridKey> {
		return isFunction(value)
	}

	static {
		pinMembers(SelectionManager.prototype, 'SelectionManager')
	}
}
