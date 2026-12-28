import { COLUMN_CELLS } from '@src/core'
import type { TLACase } from '@orkestrel/test'
import {
	appendMatrixConflict,
	createTeardown,
	dropMatrixRow,
	executeScenarios,
	filterMatrixDistinct,
	filterMatrixRows,
	renderTLAFindings,
	replaceMatrixOutcome,
	replaceMatrixWhy,
	scanMatrix,
	scanMatrixCases,
	scanMatrixIdle,
	scanMatrixSpoken,
	scanMatrixTransitions,
	scanMatrixUnlisted,
} from '@orkestrel/test'
import { listTLASpecs, readTLASpec, scanTLA, scanTLACitations } from '@orkestrel/test/server'
import * as tla from 'tla'
import { describe, expect, it } from 'vitest'
import {
	BINDING_LIFECYCLE_EVENTS,
	BINDING_LIFECYCLE_STATES,
	BINDING_OWNERSHIPS,
	buildTableCoreScenarios,
	collectTableCoreCases,
	collectTableFilterCases,
	CORE_GRID_EVENTS,
	CORE_GRID_STATES,
	createTableCoreHarness,
	FILTER_FIELD_COLUMNS,
	FILTER_FIELD_COMPOSITIONS,
	FILTER_FIELD_EVENTS,
	FILTER_FIELD_PRIORS,
	FILTER_FIELD_TEXTS,
	FILTER_OPERATORS,
	ROW_PLACE_ACTS,
	ROW_PLACE_FOLLOWERS,
	ROW_PLACE_VIEWS,
	TABLE_BROWSER_SUBJECTS,
	TABLE_FILTER_FIELD_SUBJECTS,
	TABLE_MATRIX_SURFACES,
	TABLE_ROW_PLACE_SUBJECTS,
} from './setup.js'
import {
	BINDING_TRANSITION_OPTIONS,
	CORE_TRANSITION_OPTIONS,
	readTableMatrix,
	TABLE_MATRIX_SPOKEN,
	TLA_CASES,
	TLA_FIXTURES_DIRECTORY,
	WORKSPACE_ROOT,
} from './setupServer.js'

describe('table decision matrix', () => {
	const matrix = readTableMatrix()
	const coreMatrix = filterMatrixRows(matrix, (row) =>
		row.checks.some((check) => check.field === 'surface' && check.value === 'core'),
	)
	const browserMatrix = filterMatrixRows(matrix, (row) =>
		row.checks.some((check) => check.field === 'surface' && check.value === 'browser'),
	)
	const coreCases = collectTableCoreCases()
	const filterCases = collectTableFilterCases()
	const nodeCases = [...coreCases, ...filterCases]
	const allSubjects = [
		...nodeCases.map((entry) => entry.subject),
		...TABLE_BROWSER_SUBJECTS,
		...TABLE_FILTER_FIELD_SUBJECTS,
		...TABLE_ROW_PLACE_SUBJECTS,
	]

	it('passes structural validation and static conflict checks', () => {
		expect(scanMatrix(matrix)).toStrictEqual([])
	})

	it('satisfies core and browser state-transition completeness, determinism, reachability, and sink guards', () => {
		expect(scanMatrixTransitions(coreMatrix, CORE_TRANSITION_OPTIONS)).toStrictEqual([])
		expect(scanMatrixTransitions(browserMatrix, BINDING_TRANSITION_OPTIONS)).toStrictEqual([])
	})

	it('covers every declared surface, cell, operator, ownership, state, event, composition, prior, text, and column in its condition columns', () => {
		expect(scanMatrixUnlisted(matrix, 'surface', TABLE_MATRIX_SURFACES)).toStrictEqual([])
		expect(scanMatrixUnlisted(matrix, 'cell', COLUMN_CELLS)).toStrictEqual([])
		expect(scanMatrixUnlisted(matrix, 'operator', FILTER_OPERATORS)).toStrictEqual([])
		expect(scanMatrixUnlisted(matrix, 'ownership', BINDING_OWNERSHIPS)).toStrictEqual([])
		expect(
			scanMatrixUnlisted(matrix, 'from', [...CORE_GRID_STATES, ...BINDING_LIFECYCLE_STATES]),
		).toStrictEqual([])
		expect(
			scanMatrixUnlisted(matrix, 'event', [
				...CORE_GRID_EVENTS,
				...BINDING_LIFECYCLE_EVENTS,
				...FILTER_FIELD_EVENTS,
			]),
		).toStrictEqual([])
		expect(scanMatrixUnlisted(matrix, 'composition', FILTER_FIELD_COMPOSITIONS)).toStrictEqual([])
		expect(scanMatrixUnlisted(matrix, 'prior', FILTER_FIELD_PRIORS)).toStrictEqual([])
		expect(scanMatrixUnlisted(matrix, 'text', FILTER_FIELD_TEXTS)).toStrictEqual([])
		expect(scanMatrixUnlisted(matrix, 'column', FILTER_FIELD_COLUMNS)).toStrictEqual([])
		expect(scanMatrixUnlisted(matrix, 'act', ROW_PLACE_ACTS)).toStrictEqual([])
		expect(scanMatrixUnlisted(matrix, 'follower', ROW_PLACE_FOLLOWERS)).toStrictEqual([])
		expect(scanMatrixUnlisted(matrix, 'view', ROW_PLACE_VIEWS)).toStrictEqual([])
	})

	it('executes core StateScenario transitions sequentially against real Grid instances', async () => {
		const teardown = createTeardown()
		try {
			await expect(
				executeScenarios(buildTableCoreScenarios(), () => {
					const harness = createTableCoreHarness()
					teardown.add(() => harness.destroy())
					return harness
				}),
			).resolves.toBeUndefined()
		} finally {
			await teardown.destroy()
		}
	})

	it('matches every observed real Grid and filter case with zero unread or conflicting outcomes', () => {
		const distinct = filterMatrixDistinct(nodeCases)
		expect(distinct.length).toBe(nodeCases.length)
		expect(scanMatrixCases(matrix, distinct, 'ruled')).toStrictEqual([])
		expect(scanMatrixCases(matrix, distinct, 'today')).toStrictEqual([])
	})

	it('exercises every active rule row across the supplied core, filter, and browser subjects', () => {
		expect(scanMatrixIdle(matrix, allSubjects, 'ruled')).toStrictEqual([])
		expect(scanMatrixIdle(matrix, allSubjects, 'today')).toStrictEqual([])
	})

	it('grounds every prose rationale concept in its checked condition columns', () => {
		expect(scanMatrixSpoken(matrix, TABLE_MATRIX_SPOKEN)).toStrictEqual([])
	})
})

describe('planted negative controls', () => {
	const matrix = readTableMatrix()
	const coreMatrix = filterMatrixRows(matrix, (row) =>
		row.checks.some((check) => check.field === 'surface' && check.value === 'core'),
	)
	const coreCases = collectTableCoreCases()
	const filterCases = collectTableFilterCases()
	const allSubjects = [
		...coreCases.map((entry) => entry.subject),
		...filterCases.map((entry) => entry.subject),
		...TABLE_BROWSER_SUBJECTS,
		...TABLE_FILTER_FIELD_SUBJECTS,
		...TABLE_ROW_PLACE_SUBJECTS,
	]

	it('catches a dropped transition row as a missing state-event cell', () => {
		const dropped = dropMatrixRow(coreMatrix, 'table-1')
		const findings = scanMatrixTransitions(dropped, CORE_TRANSITION_OPTIONS)

		expect(findings.some((finding) => finding.detail.includes('missing transition cell'))).toBe(
			true,
		)
	})

	it('catches an overlapping conflicting outcome row through scanMatrix', () => {
		const conflicted = appendMatrixConflict(matrix, 'table-1', 'outcome', 'refused', 'table-9999')
		const findings = scanMatrix(conflicted)

		expect(findings.some((finding) => finding.rule === 'conflict')).toBe(true)
	})

	it('catches a non-terminal sink and an unreachable state through scanMatrixTransitions', () => {
		const sinkMatrix = [
			'table-40',
			'table-42',
			'table-43',
			'table-45',
			'table-46',
			'table-47',
		].reduce((acc, id) => replaceMatrixOutcome(acc, id, 'to', 'later-page'), coreMatrix)
		const unreachableMatrix = replaceMatrixOutcome(coreMatrix, 'table-32', 'to', 'first-page')
		const sinkFindings = scanMatrixTransitions(sinkMatrix, CORE_TRANSITION_OPTIONS)
		const unreachableFindings = scanMatrixTransitions(unreachableMatrix, CORE_TRANSITION_OPTIONS)

		expect(sinkFindings.some((finding) => finding.detail.includes('no outgoing exit'))).toBe(true)
		expect(
			unreachableFindings.some((finding) => finding.detail.includes('unreachable from initial')),
		).toBe(true)
	})

	it('catches an unlisted catalog event through scanMatrixUnlisted', () => {
		const findings = scanMatrixUnlisted(matrix, 'event', [...CORE_GRID_EVENTS, 'unlisted_event'])

		expect(findings.map((finding) => finding.id)).toStrictEqual(['unlisted_event'])
	})

	it('catches an unreached rule row through scanMatrixIdle when its subjects are omitted', () => {
		const reduced = allSubjects.filter(
			(subject) =>
				!(
					subject.surface === 'core' &&
					subject.from === 'empty' &&
					subject.event === 'row-add' &&
					subject.input === 'valid'
				),
		)
		const findings = scanMatrixIdle(matrix, reduced, 'ruled')

		expect(findings.some((finding) => finding.id === 'table-1')).toBe(true)
	})

	it('catches an observed outcome mismatch through scanMatrixCases', () => {
		const [sample] = coreCases
		if (sample === undefined) throw new Error('Expected core cases')
		const wrong = {
			...sample,
			observed: { to: 'destroyed', outcome: 'refused' },
		}

		expect(scanMatrixCases(matrix, [wrong], 'today').length).toBeGreaterThan(0)
	})

	it('catches ungrounded prose concepts through scanMatrixSpoken', () => {
		const faulted = replaceMatrixWhy(
			matrix,
			'table-1',
			'Admits authored row without ownership check.',
		)
		const findings = scanMatrixSpoken(faulted, TABLE_MATRIX_SPOKEN)

		expect(findings.some((finding) => finding.id === 'table-1')).toBe(true)
	})
})

describe('TLA-ts concurrency models', () => {
	it('lists every tracked TLA-ts specification 1:1 with TLA_CASES', () => {
		const names = TLA_CASES.map((entry: TLACase) => entry.name)
		expect(listTLASpecs(TLA_FIXTURES_DIRECTORY)).toStrictEqual(
			names.toSorted((left, right) => left.localeCompare(right, 'en')),
		)
	})

	it.for(TLA_CASES)(
		'verifies $name TLA-ts model and negative controls',
		{ timeout: 60_000 },
		async (entry) => {
			const source = readTLASpec(TLA_FIXTURES_DIRECTORY, entry.name)
			expect(renderTLAFindings(scanTLACitations(WORKSPACE_ROOT, entry, source))).toBe('')
			const result = await scanTLA(tla, entry, source)
			expect(renderTLAFindings(result.findings)).toBe('')
			expect(result.distinct).toBeGreaterThan(0)
		},
	)
})
