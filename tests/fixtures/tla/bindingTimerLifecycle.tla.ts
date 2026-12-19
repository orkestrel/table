// Traces: src/browser/TableBinding.ts:138-204
// Traces: src/browser/TableBinding.ts:562-615

interface BindingTimerLifecycleState {
	lifecycle: 'live' | 'destroyed'
	pendingTimer: boolean
	announceTimer: boolean
	pendingCallback: boolean
	rendering: boolean
	renderDepth: number
	docRange: 'r1' | 'r2'
	scheduledRange: 'none' | 'r1' | 'r2'
	announcedRange: 'none' | 'r1' | 'r2'
	docAtAnnounce: 'none' | 'r1' | 'r2'
	announcedLifecycle: 'none' | 'live' | 'destroyed'
}

const state: BindingTimerLifecycleState = {
	lifecycle: 'live',
	pendingTimer: false,
	announceTimer: false,
	pendingCallback: false,
	rendering: false,
	renderDepth: 0,
	docRange: 'r1',
	scheduledRange: 'none',
	announcedRange: 'none',
	docAtAnnounce: 'none',
	announcedLifecycle: 'none',
}

export function mutateDoc(range: 'r1' | 'r2'): void {
	if (state.lifecycle !== 'live') return
	state.docRange = range
	if (!state.pendingTimer) state.pendingTimer = true
}

export function beginRefresh(): void {
	if (state.lifecycle !== 'live') return
	if (state.rendering) {
		state.pendingTimer = true
		return
	}
	state.pendingTimer = false
	state.rendering = true
	state.renderDepth = state.renderDepth + 1
	state.scheduledRange = state.docRange
	state.announceTimer = true
	state.pendingCallback = true
}

export function endRefresh(): void {
	if (!state.rendering) return
	state.rendering = false
	state.renderDepth = state.renderDepth - 1
}

export function firePending(): void {
	if (!state.pendingTimer) return
	state.pendingTimer = false
	if (state.lifecycle !== 'live' || state.rendering) return
	state.rendering = true
	state.renderDepth = state.renderDepth + 1
	state.scheduledRange = state.docRange
	state.announceTimer = true
	state.pendingCallback = true
}

export function fireAnnouncement(): void {
	if (!state.announceTimer && !state.pendingCallback) return
	state.announceTimer = false
	state.pendingCallback = false
	if (state.lifecycle === 'destroyed') return
	if (state.scheduledRange !== state.docRange) {
		state.pendingTimer = true
		return
	}
	state.announcedRange = state.scheduledRange
	state.docAtAnnounce = state.docRange
	state.announcedLifecycle = state.lifecycle
}

export function destroyBinding(): void {
	if (state.lifecycle === 'destroyed') return
	state.lifecycle = 'destroyed'
	state.pendingTimer = false
	state.announceTimer = false
	state.rendering = false
	state.renderDepth = 0
}

export function noTimersArmedAfterDestroy(): boolean {
	return state.lifecycle !== 'destroyed' || (!state.pendingTimer && !state.announceTimer)
}

export function noAnnouncementAfterDestroy(): boolean {
	return state.announcedLifecycle !== 'destroyed'
}

export function noStaleAnnouncement(): boolean {
	return state.announcedRange === state.docAtAnnounce
}

export function noConcurrentRender(): boolean {
	return state.renderDepth <= 1
}
