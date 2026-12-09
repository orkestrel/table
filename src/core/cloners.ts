import type { GridRow, GridSchema } from './types.js'
import { attempt, cloneJSONRecord, isContractError } from '@orkestrel/contract'
import { GridError, isGridError } from './errors.js'
import { auditGrid } from './helpers.js'
import { isStructuralGridSchema } from './validators.js'

/**
 * Clones one row into an owned frozen snapshot.
 *
 * @param row - The row to own.
 * @returns A frozen copy of the row's cells.
 */
export function cloneRow(row: GridRow): GridRow {
	return Object.freeze({ ...row })
}

/**
 * Clones a whole schema into an owned frozen snapshot, freezing every nested column, choice list,
 * choice, and `meta`; raises `SCHEMA` for a `meta` it cannot own.
 *
 * @param schema - The schema to own.
 * @returns A frozen schema with every nested column, choice, list, and metadata record owned.
 */
export function cloneGridSchema(schema: GridSchema): GridSchema {
	return Object.freeze({
		...schema,
		columns: Object.freeze(
			schema.columns.map((column) => {
				const owned =
					column.meta === undefined ? undefined : attempt(() => cloneJSONRecord(column.meta))
				if (owned !== undefined && !owned.success) {
					if (!isContractError(owned.error)) throw owned.error
					throw new GridError(
						'SCHEMA',
						`column "${column.key}" has metadata that cannot be owned`,
						{ column: column.key },
					)
				}
				const meta = owned === undefined ? {} : { meta: owned.value }

				if (column.cell === 'choice') {
					return Object.freeze({
						...column,
						...meta,
						choices: Object.freeze(column.choices.map((choice) => Object.freeze({ ...choice }))),
					})
				}

				return Object.freeze({ ...column, ...meta })
			}),
		),
	})
}

/**
 * Clones, freezes, and audits one grid schema into an owned snapshot, throwing a {@link GridError}
 * instance with the `SCHEMA` code on refusal.
 *
 * @param schema - The grid schema value to own and audit.
 * @returns An owned, frozen, audited {@link GridSchema} record.
 * @throws Thrown when the `schema` argument is not a structurally valid and semantically sound
 *   grid schema, as a {@link GridError} instance with the `SCHEMA` code.
 *
 * @example
 * ```ts
 * import { ownGridSchema } from '@orkestrel/table'
 *
 * const owned = ownGridSchema({ key: 'id', columns: [{ key: 'id', cell: 'text' }] })
 * Object.isFrozen(owned) // true
 * ```
 */
export function ownGridSchema(schema: unknown): GridSchema {
	const unusable = 'The schema is not a grid schema'
	const owned = isStructuralGridSchema(schema) ? attempt(() => cloneGridSchema(schema)) : undefined
	if (owned !== undefined && !owned.success && isGridError(owned.error)) throw owned.error
	if (owned === undefined || !owned.success) {
		throw new GridError('SCHEMA', `The grid schema is unusable: ${unusable}`, {
			problems: [unusable],
		})
	}

	const problems = isStructuralGridSchema(owned.value) ? auditGrid(owned.value) : [unusable]
	if (problems.length > 0) {
		throw new GridError('SCHEMA', `The grid schema is unusable: ${problems.join('; ')}`, {
			problems: [...problems],
		})
	}

	return owned.value
}
