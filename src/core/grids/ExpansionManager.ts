import type { ExpansionManagerInterface, ExpansionManagerOptions, GridKey } from '../types.js'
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
 * Manages the keys of the rows somebody has opened.
 *
 * @example
 * ```ts
 * import type { GridEventMap, GridKey } from '@orkestrel/table'
 * import { createEmitter } from '@orkestrel/emitter'
 * import { ExpansionManager } from '@orkestrel/table'
 *
 * const state: { held: ReadonlySet<GridKey> } = { held: new Set() }
 * const manager = new ExpansionManager({
 * 	emitter: createEmitter<GridEventMap>(),
 * 	gate: () => undefined,
 * 	keys: () => ['1'],
 * 	read: () => state.held,
 * 	write: (next) => {
 * 		state.held = next
 * 	},
 * })
 * manager.expand('1') // true
 * ```
 */
export class ExpansionManager implements ExpansionManagerInterface {
	static readonly #fields = INTRINSICS.freeze({
		emitter: requiredOption(isGridEmitter),
		gate: requiredOption(isFunction),
		keys: requiredOption(ExpansionManager.#isKeys),
		read: requiredOption(ExpansionManager.#isRead),
		write: requiredOption(isFunction),
	})

	readonly #keys: KeyManager

	/**
	 * Creates an expansion manager over one grid's private stores.
	 *
	 * @param options - The emitter, lifecycle gate, row-key reader, and expansion store callbacks.
	 */
	constructor(options: ExpansionManagerOptions) {
		const resolved = resolveOptionFields(options, ExpansionManager.#fields, {
			door: 'ExpansionManager',
		})
		this.#keys = new KeyManager({
			emitter: resolved.emitter,
			event: 'expand',
			gate: resolved.gate,
			keys: resolved.keys,
			read: resolved.read,
			write: resolved.write,
		})
	}

	/** Returns the keys of the rows opened. */
	get keys(): ReadonlySet<GridKey> {
		return this.#keys.keys
	}

	/** Opens every row the grid holds. */
	expand(): void
	/** Opens one row. */
	expand(key: GridKey): boolean
	/** Opens several rows. */
	expand(keys: readonly GridKey[]): boolean
	/** Opens one or more rows. */
	expand(input?: GridKey | readonly GridKey[]): void | boolean {
		return this.#keys.change(input, () => true)
	}

	/** Closes every row. */
	clear(): void
	/** Closes one row. */
	clear(key: GridKey): boolean
	/** Closes several rows. */
	clear(keys: readonly GridKey[]): boolean
	/** Closes one or more rows. */
	clear(input?: GridKey | readonly GridKey[]): void | boolean {
		return this.#keys.change(input, () => false)
	}

	/** Opens one row or closes it when already open. */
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
		pinMembers(ExpansionManager.prototype, 'ExpansionManager')
	}
}
