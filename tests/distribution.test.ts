import { cpSync } from 'node:fs'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import {
	buildDistributionCases,
	checkDistributionBrowser,
	createDistributionSuite,
	readDistributionOutput,
	runDistributionNode,
	writeDistributionFile,
} from './setupDistribution.js'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

const DISTRIBUTION_SUITE = createDistributionSuite()

describe('installed package consumer', () => {
	const cases = buildDistributionCases(DISTRIBUTION_SUITE).map((row) => [row.label, row] as const)

	beforeAll(() => DISTRIBUTION_SUITE.start())

	afterAll(() => DISTRIBUTION_SUITE.destroy())

	it.for(cases)('proves the package %s', async ([, row], context) => {
		const observation = await row.observe(context)
		expect(observation.actual).toStrictEqual(observation.expected)
	})

	it('publishes what it declares to a real browser [requires a browser]', async (context) => {
		expect(await checkDistributionBrowser(DISTRIBUTION_SUITE.read(context), context)).toStrictEqual(
			[],
		)
	})

	it('recognizes branded errors across packed copies and module formats', (context) => {
		const stage = DISTRIBUTION_SUITE.read(context)
		const copy = join(stage.consumer, 'node_modules', '@orkestrel', 'table-copy')
		cpSync(stage.installed, copy, { recursive: true })
		const driver = join(stage.consumer, 'errors.mjs')
		writeDistributionFile(
			driver,
			`import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
const require = createRequire(import.meta.url)
const original = await import('@orkestrel/table')
const common = require('@orkestrel/table')
const copied = await import(${JSON.stringify(pathToFileURL(join(copy, 'dist/src/core/index.js')).href)})
const browser = await import('@orkestrel/table/browser')
const browserCopied = await import(${JSON.stringify(pathToFileURL(join(copy, 'dist/src/browser/index.js')).href)})
for (const [entries, name, guard, code] of [
	[[original, common, copied], 'GridError', 'isGridError', 'SCHEMA'],
	[[browser, browserCopied], 'TableBindingError', 'isTableBindingError', 'STRUCTURE'],
]) {
	assert.equal(new Set(entries.map((entry) => entry[name])).size, entries.length)
	for (const producer of entries) {
		const ErrorClass = producer[name]
		const error = new ErrorClass(code, 'packed error')
		const brand = Symbol.for('@orkestrel/table.' + name)
		const descriptor = Object.getOwnPropertyDescriptor(error, brand)
		assert.equal(descriptor.value, error)
		assert.equal(descriptor.enumerable, false)
		assert.equal(descriptor.writable, false)
		class Derived extends ErrorClass {}
		const derived = new Derived(code, 'subclass')
		derived.name = 'Derived'
		const lookalike = Object.assign(new Error('look-alike'), { code })
		const plain = {}
		Object.defineProperty(plain, brand, { value: plain })
		for (const consumer of entries) {
			assert.equal(consumer[guard](error), true)
			assert.equal(consumer[guard](derived), true)
			assert.equal(consumer[guard](lookalike), false)
			assert.equal(consumer[guard](new Proxy(error, {})), false)
			assert.equal(consumer[guard](plain), false)
		}
	}
}
`,
		)
		const result = runDistributionNode([driver], stage.consumer)
		expect(readDistributionOutput(result)).toBe('')
		expect(result.status).toBe(0)
	})
})
