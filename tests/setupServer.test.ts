import { describe, expect, it } from 'vitest'
import {
	BINDING_TRANSITION_OPTIONS,
	CORE_TRANSITION_OPTIONS,
	readTableMatrix,
	TABLE_MATRICES_DIRECTORY,
	TABLE_MATRIX_SPOKEN,
	WORKSPACE_ROOT,
} from './setupServer.js'

describe('server matrix helpers', () => {
	it('anchors the workspace root and matrix directory and reads the real table matrix', () => {
		const matrix = readTableMatrix()

		expect(WORKSPACE_ROOT.protocol).toBe('file:')
		expect(TABLE_MATRICES_DIRECTORY.endsWith('matrices')).toBe(true)
		expect(matrix.scope).toBe('table')
		expect(matrix.rows.length).toBeGreaterThan(0)
		expect(CORE_TRANSITION_OPTIONS.initial).toStrictEqual(['empty'])
		expect(BINDING_TRANSITION_OPTIONS.initial).toStrictEqual(['bound'])
		expect(TABLE_MATRIX_SPOKEN.length).toBeGreaterThan(0)
	})
})
