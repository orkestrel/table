import type { EmitterInterface } from '@orkestrel/emitter'
import type {
	GridEventMap,
	GridOrder,
	GridSchema,
	SortManagerInterface,
	SortManagerOptions,
} from '../types.js'
import {
	INTRINSICS,
	isArray,
	isFunction,
	isUndefined,
	notOf,
	pinMembers,
	requiredOption,
	resolveOptionFields,
} from '@orkestrel/contract'
import { ownGridSchema } from '../cloners.js'
import { GridError } from '../errors.js'
import { extractColumn, matchesTerms, mergeTerms, removeTerms } from '../helpers.js'
import { isGridEmitter } from '../validators.js'

/**
 * Manages the ordered sort terms of one grid.
 *
 * @example
 * ```ts
 * import type { GridEventMap, GridOrder } from '@orkestrel/table'
 * import { createEmitter } from '@orkestrel/emitter'
 * import { SortManager } from '@orkestrel/table'
 *
 * const state: { orders: readonly GridOrder[] } = { orders: [] }
 * const manager = new SortManager({
 * 	schema: { key: 'id', columns: [{ key: 'id', cell: 'text' }] },
 * 	emitter: createEmitter<GridEventMap>(),
 * 	gate: () => undefined,
 * 	read: () => state.orders,
 * 	write: (next) => {
 * 		state.orders = next
 * 	},
 * })
 * manager.set({ column: 'id', direction: 'ascending' })
 * manager.orders() // [{ column: 'id', direction: 'ascending' }]
 * ```
 */
export class SortManager implements SortManagerInterface {
	static readonly #fields = INTRINSICS.freeze({
		schema: requiredOption(notOf(isUndefined), { normalize: ownGridSchema }),
		emitter: requiredOption(isGridEmitter),
		gate: requiredOption(isFunction),
		read: requiredOption(SortManager.#isRead),
		write: requiredOption(isFunction),
	})

	readonly #schema: GridSchema
	readonly #emitter: EmitterInterface<GridEventMap>
	readonly #gate: () => void
	readonly #read: () => readonly GridOrder[]
	readonly #write: (orders: readonly GridOrder[]) => void

	/**
	 * Creates a sort manager over one grid's private term store.
	 *
	 * @param options - The grid schema, emitter, lifecycle gate, and sort-term store callbacks.
	 */
	constructor(options: SortManagerOptions) {
		const resolved = resolveOptionFields(options, SortManager.#fields, { door: 'SortManager' })
		this.#schema = resolved.schema
		this.#emitter = resolved.emitter
		this.#gate = resolved.gate
		this.#read = resolved.read
		this.#write = resolved.write
	}

	/** Finds one column's sort term. */
	order(column: string): GridOrder | undefined {
		const order = this.#read().find((candidate) => candidate.column === column)
		return order === undefined ? undefined : Object.freeze({ ...order })
	}

	/** Reads every sort term as an owned frozen snapshot. */
	orders(): readonly GridOrder[] {
		return Object.freeze(this.#read().map((order) => Object.freeze({ ...order })))
	}

	/** Sorts by several columns. */
	set(orders: readonly GridOrder[]): void
	/** Sorts by one column. */
	set(order: GridOrder): void
	/** Sorts by one column or several. */
	set(input: GridOrder | readonly GridOrder[]): void {
		this.#gate()
		const requested = isArray(input) ? input : [input]
		for (const order of requested) this.#require(order.column)

		const next = mergeTerms(this.#read(), requested)
		if (matchesTerms(next, this.#read(), (order, other) => order.direction === other.direction)) {
			return
		}

		this.#write(next)
		this.#emitter.emit('sort', this.orders())
	}

	/** Stops sorting by every column. */
	remove(): void
	/** Stops sorting by one column. */
	remove(column: string): boolean
	/** Stops sorting by several columns. */
	remove(columns: readonly string[]): boolean
	/** Stops sorting by one or more columns. */
	remove(input?: string | readonly string[]): void | boolean {
		this.#gate()
		const columns =
			input === undefined
				? this.#schema.columns.map((column) => column.key)
				: isArray(input)
					? input
					: [input]
		for (const column of columns) {
			if (extractColumn(this.#schema, column) === undefined) return false
		}

		const next = removeTerms(this.#read(), columns)
		if (next.length !== this.#read().length) {
			this.#write(next)
			this.#emitter.emit('sort', this.orders())
		}

		return input === undefined ? undefined : true
	}

	#require(column: string): void {
		if (extractColumn(this.#schema, column) === undefined) {
			throw new GridError('COLUMN', `The schema declares no column named "${column}"`, { column })
		}
	}

	static #isRead(value: unknown): value is () => readonly GridOrder[] {
		return isFunction(value)
	}

	static {
		pinMembers(SortManager.prototype, 'SortManager')
	}
}
