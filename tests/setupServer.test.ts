import { parseMatrix, scanMatrix, scanMatrixSpoken, scanMatrixTransitions } from '@orkestrel/test'
import { describe, expect, it } from 'vitest'
import {
	BINDING_TRANSITION_OPTIONS,
	conflictTableMatrixRow,
	CORE_TRANSITION_OPTIONS,
	createSinkTableMatrix,
	createSpokenFaultTableMatrix,
	createUnreachableTableMatrix,
	dropTableMatrixRow,
	filterTableMatrixSurface,
	readTableMatrix,
	TABLE_MATRICES_DIRECTORY,
	TABLE_MATRIX_SPOKEN,
	WORKSPACE_ROOT,
} from './setupServer.js'

const SYNTHETIC_MATRIX = parseMatrix(
	'sample',
	[
		'# Sample',
		'',
		'Whether a sample transition holds.',
		'',
		'## Reading',
		'',
		'- A row matches when every condition cell holds.',
		'',
		'## Axes',
		'',
		'| column  | part      | from     |',
		'| ------- | --------- | -------- |',
		'| surface | condition | core     |',
		'| from    | condition | state    |',
		'| event   | condition | door     |',
		'| input   | condition | validity |',
		'| to      | outcome   | next     |',
		'| outcome | outcome   | result   |',
		'',
		'## Rules',
		'',
		'| id       | surface | from       | event | input | to         | outcome | why            | state | today |',
		'| -------- | ------- | ---------- | ----- | ----- | ---------- | ------- | -------------- | ----- | ----- |',
		'| sample-1 | core    | empty      | go    | valid | later-page | moved   | Moves forward. | holds |       |',
		'| sample-2 | core    | later-page | back  | valid | empty      | back    | Moves back.    | holds |       |',
	].join('\n'),
)

describe('server matrix helpers', () => {
	it('anchors the workspace root and matrix directory and reads the real table matrix', () => {
		const matrix = readTableMatrix()

		expect(WORKSPACE_ROOT.protocol).toBe('file:')
		expect(TABLE_MATRICES_DIRECTORY.endsWith('matrices')).toBe(true)
		expect(matrix.scope).toBe('table')
		expect(matrix.rows.length).toBeGreaterThan(0)
		expect(CORE_TRANSITION_OPTIONS.initial).toStrictEqual(['empty'])
		expect(BINDING_TRANSITION_OPTIONS.initial).toStrictEqual(['bound'])
	})

	it('drops a named row or filters by surface without mutating the source', () => {
		const dropped = dropTableMatrixRow(SYNTHETIC_MATRIX, 'sample-1')
		const coreOnly = filterTableMatrixSurface(readTableMatrix(), 'core')

		expect(SYNTHETIC_MATRIX.rows).toHaveLength(2)
		expect(dropped.rows.map((row) => row.id)).toStrictEqual(['sample-2'])
		expect(coreOnly.rows.length).toBeGreaterThan(0)
		expect(
			coreOnly.rows.every((row) =>
				row.checks.some((check) => check.field === 'surface' && check.value === 'core'),
			),
		).toBe(true)
	})

	it('introduces a conflicting duplicate row caught by scanMatrix', () => {
		const conflicted = conflictTableMatrixRow(SYNTHETIC_MATRIX, 'sample-1', 'outcome', 'clashed')

		expect(scanMatrix(conflicted).some((finding) => finding.rule === 'conflict')).toBe(true)
		expect(() => conflictTableMatrixRow(SYNTHETIC_MATRIX, 'missing', 'outcome', 'x')).toThrow(
			'Missing matrix row: missing',
		)
	})

	it('creates a non-terminal sink and an unreachable state mutation caught by scanMatrixTransitions', () => {
		const miniOptions = {
			states: ['empty', 'later-page'],
			events: ['go', 'back'],
			initial: ['empty'],
			guards: [{ surface: 'core', input: 'valid' }],
		}
		const sink = createSinkTableMatrix(SYNTHETIC_MATRIX)
		const unreachable = createUnreachableTableMatrix(SYNTHETIC_MATRIX)

		expect(
			scanMatrixTransitions(sink, miniOptions).some((finding) =>
				finding.detail.includes('no outgoing exit'),
			),
		).toBe(true)
		expect(
			scanMatrixTransitions(unreachable, miniOptions).some((finding) =>
				finding.detail.includes('unreachable from initial'),
			),
		).toBe(true)
	})

	it('introduces an ungrounded spoken concept caught by scanMatrixSpoken', () => {
		const tableMatrix = readTableMatrix()
		const faulted = createSpokenFaultTableMatrix(tableMatrix)

		expect(
			scanMatrixSpoken(faulted, TABLE_MATRIX_SPOKEN).some((finding) => finding.id === 'table-1'),
		).toBe(true)
	})
})
