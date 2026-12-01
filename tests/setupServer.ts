import type { Matrix, MatrixTransitionOptions } from '@orkestrel/test'
import { resolveRoot } from '@orkestrel/test'
import { readMatrix } from '@orkestrel/test/server'
import { fileURLToPath } from 'node:url'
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
