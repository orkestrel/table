import type { EmitterInterface } from '@orkestrel/emitter'
import type {
	GridEventMap,
	GridKey,
	PaginationManagerInterface,
	PaginationManagerOptions,
} from '../types.js'
import {
	groupOption,
	INTRINSICS,
	isFiniteNumber,
	isFunction,
	pinMembers,
	requiredOption,
	resolveOptionFields,
} from '@orkestrel/contract'
import { isGridEmitter } from '../validators.js'

/**
 * Manages the page arithmetic over one grid's filtered rows.
 *
 * @example
 * ```ts
 * import type { GridEventMap } from '@orkestrel/table'
 * import { createEmitter } from '@orkestrel/emitter'
 * import { PaginationManager } from '@orkestrel/table'
 *
 * const state: { page: number; limit: number | undefined } = { page: 1, limit: 2 }
 * const manager = new PaginationManager({
 * 	emitter: createEmitter<GridEventMap>(),
 * 	gate: () => undefined,
 * 	total: () => 4,
 * 	keys: () => ['1', '2', '3', '4'],
 * 	page: {
 * 		read: () => state.page,
 * 		write: (next) => {
 * 			state.page = next
 * 		},
 * 	},
 * 	limit: {
 * 		read: () => state.limit,
 * 		write: (next) => {
 * 			state.limit = next
 * 		},
 * 	},
 * })
 * manager.move(2)
 * manager.page // 2
 * ```
 */
export class PaginationManager implements PaginationManagerInterface {
	static readonly #fields = INTRINSICS.freeze({
		emitter: requiredOption(isGridEmitter),
		gate: requiredOption(isFunction),
		total: requiredOption(PaginationManager.#isTotal),
		keys: requiredOption(PaginationManager.#isKeys),
		page: groupOption({
			read: requiredOption(PaginationManager.#isReadPage),
			write: requiredOption(isFunction),
		}),
		limit: groupOption({
			read: requiredOption(PaginationManager.#isReadLimit),
			write: requiredOption(isFunction),
		}),
	})

	readonly #emitter: EmitterInterface<GridEventMap>
	readonly #gate: () => void
	readonly #total: () => number
	readonly #keys: () => readonly GridKey[]
	readonly #readPage: () => number
	readonly #writePage: (page: number) => void
	readonly #readLimit: () => number | undefined
	readonly #writeLimit: (limit: number | undefined) => void

	/**
	 * Creates a pagination manager over one grid's private stores.
	 *
	 * @param options - The emitter, lifecycle gate, row-count reader, ordered-key reader, and grouped page and limit callbacks.
	 */
	constructor(options: PaginationManagerOptions) {
		const resolved = resolveOptionFields(options, PaginationManager.#fields, {
			door: 'PaginationManager',
		})
		this.#emitter = resolved.emitter
		this.#gate = resolved.gate
		this.#total = resolved.total
		this.#keys = resolved.keys
		this.#readPage = resolved.page.read
		this.#writePage = resolved.page.write
		this.#readLimit = resolved.limit.read
		this.#writeLimit = resolved.limit.write

		const limit = this.#readLimit()
		if (limit !== undefined) this.#writeLimit(this.#normalize(limit))
	}

	/** Returns the page shown, counted from one. */
	get page(): number {
		return this.#readLimit() === undefined ? 1 : this.#readPage()
	}

	/** Returns the number of rows one page holds. */
	get limit(): number | undefined {
		return this.#readLimit()
	}

	/** Returns the number of filtered rows skipped before this page. */
	get offset(): number {
		const limit = this.#readLimit()
		return limit === undefined ? 0 : (this.#readPage() - 1) * limit
	}

	/** Returns the number of pages filled by the filtered rows. */
	get count(): number {
		const limit = this.#readLimit()
		return limit === undefined ? 1 : Math.max(1, Math.ceil(this.#total() / limit))
	}

	/** Shows another page, clamped to the pages that exist. */
	move(page: number): void {
		this.#gate()
		const next =
			this.#readLimit() === undefined || Number.isNaN(page)
				? 1
				: Math.min(this.count, Math.max(1, Math.trunc(page)))
		if (next === this.#readPage()) return
		this.#writePage(next)
		this.#emitter.emit('paginate', next)
	}

	/** Finds the page that holds one row under the current filter and sort. */
	locate(key: GridKey): number | undefined {
		const index = this.#keys().indexOf(key)
		const limit = this.#readLimit()
		if (index === -1) return undefined
		return limit === undefined ? 1 : Math.floor(index / limit) + 1
	}

	/** Changes the page size while keeping the first row previously shown. */
	resize(limit?: number): void {
		this.#gate()
		const previous = this.#readLimit()
		const nextLimit = limit === undefined ? undefined : this.#normalize(limit)
		if (previous === nextLimit) return

		const anchor = previous === undefined ? 0 : (this.#readPage() - 1) * previous
		this.#writeLimit(nextLimit)
		const nextPage =
			nextLimit === undefined
				? 1
				: Math.min(Math.max(1, Math.floor(anchor / nextLimit) + 1), this.count)
		this.#writePage(nextPage)
		this.#emitter.emit('paginate', nextPage)
	}

	#normalize(value: number): number {
		return isFiniteNumber(value) ? Math.max(1, Math.trunc(value)) : 1
	}

	static #isTotal(value: unknown): value is () => number {
		return isFunction(value)
	}

	static #isKeys(value: unknown): value is () => readonly GridKey[] {
		return isFunction(value)
	}

	static #isReadPage(value: unknown): value is () => number {
		return isFunction(value)
	}

	static #isReadLimit(value: unknown): value is () => number | undefined {
		return isFunction(value)
	}

	static {
		pinMembers(PaginationManager.prototype, 'PaginationManager')
	}
}
