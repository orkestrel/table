import type { Matrix, MatrixTransitionOptions, MatrixValue } from '@orkestrel/test'
import { resolveRoot } from '@orkestrel/test'
import { readMatrix } from '@orkestrel/test/server'
import { fileURLToPath } from 'node:url'
import type { TableMatrixSurface } from './setup.js'
import {
	BINDING_LIFECYCLE_EVENTS,
	BINDING_LIFECYCLE_GUARDS,
	BINDING_LIFECYCLE_STATES,
	CORE_GRID_EVENTS,
	CORE_GRID_GUARDS,
	CORE_GRID_STATES,
} from './setup.js'

/** Holds the workspace root URL anchored from `tests/setupServer.ts`. */
export const WORKSPACE_ROOT: URL = resolveRoot(import.meta)

/** Holds the path to the Markdown decision matrices directory. */
export const TABLE_MATRICES_DIRECTORY: string = fileURLToPath(
	new URL('tests/fixtures/matrices', WORKSPACE_ROOT),
)

/** Configures `scanMatrixTransitions` for the `Grid` core lifecycle rows. */
export const CORE_TRANSITION_OPTIONS: MatrixTransitionOptions = Object.freeze({
	states: CORE_GRID_STATES,
	events: CORE_GRID_EVENTS,
	initial: Object.freeze(['empty']),
	terminal: Object.freeze(['destroyed']),
	guards: CORE_GRID_GUARDS,
	time: 'ruled',
})

/** Configures `scanMatrixTransitions` for the `TableBinding` browser synchronization rows. */
export const BINDING_TRANSITION_OPTIONS: MatrixTransitionOptions = Object.freeze({
	states: BINDING_LIFECYCLE_STATES,
	events: BINDING_LIFECYCLE_EVENTS,
	initial: Object.freeze(['bound']),
	terminal: Object.freeze(['destroyed']),
	guards: BINDING_LIFECYCLE_GUARDS,
	time: 'ruled',
})

/** Pairs domain concepts invoked in `why` prose with the condition columns that ground them. */
export const TABLE_MATRIX_SPOKEN: ReadonlyArray<readonly [RegExp, readonly string[]]> =
	Object.freeze([
		[/\bauthored\b|\bmodel\b/iu, ['ownership']],
		[/\bprevented\b|\bmalformed\b|\bundeclared\b|\binvalid\b|\bvalid\b/iu, ['input']],
		[/\bterminal\b|\bdestroyed\b/iu, ['from']],
		[/\boperator\b|\bcontains\b|\bbetween\b|\bequals\b/iu, ['operator']],
		[/\bcolumn\s+cell\b|\bcolumn\s+cells\b/iu, ['cell']],
	])

/**
 * Reads and parses the `table` Markdown decision matrix.
 *
 * @returns The parsed `table` matrix.
 */
export function readTableMatrix(): Matrix {
	return readMatrix(TABLE_MATRICES_DIRECTORY, 'table')
}

/**
 * Filters `matrix` to the rows scoped to one `surface` (`core`, `filter`, or `browser`).
 *
 * @param matrix - The source matrix.
 * @param surface - The target surface name.
 * @returns A matrix copy carrying only rows belonging to `surface`.
 */
export function filterTableMatrixSurface(matrix: Matrix, surface: TableMatrixSurface): Matrix {
	return {
		...matrix,
		rows: matrix.rows.filter((row) =>
			row.checks.some((check) => check.field === 'surface' && check.value === surface),
		),
	}
}

/**
 * Returns a copy of `matrix` with one row removed, as a negative control for missing rules.
 *
 * @param matrix - The source matrix.
 * @param id - The row identifier to omit.
 * @returns A matrix copy lacking `id`.
 */
export function dropTableMatrixRow(matrix: Matrix, id: string): Matrix {
	return {
		...matrix,
		rows: matrix.rows.filter((row) => row.id !== id),
	}
}

/**
 * Returns a copy of `matrix` with a duplicate row concluding a conflicting outcome value.
 *
 * @param matrix - The source matrix.
 * @param id - The row identifier to duplicate with a conflicting outcome.
 * @param key - The outcome column name to alter.
 * @param value - The conflicting scalar outcome value.
 * @returns A matrix copy carrying the conflicting duplicate row.
 */
export function conflictTableMatrixRow(
	matrix: Matrix,
	id: string,
	key: string,
	value: MatrixValue,
): Matrix {
	const target = matrix.rows.find((row) => row.id === id)
	if (target === undefined) throw new Error(`Missing matrix row: ${id}`)
	return {
		...matrix,
		rows: [
			...matrix.rows,
			{
				...target,
				id: `${matrix.scope}-9999`,
				outcomes: target.outcomes.map((outcome) =>
					outcome.key === key ? { key, value } : outcome,
				),
			},
		],
	}
}

/**
 * Returns a copy of `matrix` whose `later-page` state loops on itself, forming a non-terminal sink.
 *
 * @param matrix - The source matrix.
 * @returns A matrix copy with a non-terminal sink at `later-page`.
 */
export function createSinkTableMatrix(matrix: Matrix): Matrix {
	return {
		...matrix,
		rows: matrix.rows.map((row) =>
			row.checks.some((check) => check.field === 'from' && check.value === 'later-page')
				? {
						...row,
						outcomes: row.outcomes.map((outcome) =>
							outcome.key === 'to' ? { key: 'to', value: 'later-page' } : outcome,
						),
					}
				: row,
		),
	}
}

/**
 * Returns a copy of `matrix` where transitions into `later-page` redirect to `first-page`, leaving `later-page` unreachable.
 *
 * @param matrix - The source matrix.
 * @returns A matrix copy where `later-page` cannot be reached from `initial`.
 */
export function createUnreachableTableMatrix(matrix: Matrix): Matrix {
	return {
		...matrix,
		rows: matrix.rows.map((row) =>
			row.outcomes.some((outcome) => outcome.key === 'to' && outcome.value === 'later-page')
				? {
						...row,
						outcomes: row.outcomes.map((outcome) =>
							outcome.key === 'to' && outcome.value === 'later-page'
								? { key: 'to', value: 'first-page' }
								: outcome,
						),
					}
				: row,
		),
	}
}

/**
 * Returns a copy of `matrix` whose `table-1` rationale speaks of `authored` without guarding `ownership`.
 *
 * @param matrix - The source matrix.
 * @returns A matrix copy with an ungrounded `why` rationale on `table-1`.
 */
export function createSpokenFaultTableMatrix(matrix: Matrix): Matrix {
	return {
		...matrix,
		rows: matrix.rows.map((row) =>
			row.id === 'table-1' ? { ...row, why: 'Admits authored row without ownership check.' } : row,
		),
	}
}
