import { describe, expect, it } from 'vitest';
import {
	emptyPlan,
	finishedToolPlan,
	isEmptyPlan,
	mergePlans,
	planOf,
	planOfRun,
	scopeOf
} from '$lib/chat/refresh-plan';
import type { ChatMessage, ChatMessagePart } from '$lib/chat/types';

const tool = (
	id: string,
	status: string,
	changed: string[],
	changes?: ChatMessagePart['changes']
) => ({ type: 'tool', toolUseId: id, status, changed, changes }) as ChatMessagePart;

const message = (runId: string, parts: ChatMessagePart[]): ChatMessage =>
	({ id: `m-${runId}`, runId, role: 'assistant', status: 'completed', parts }) as ChatMessage;

describe('planOf', () => {
	it('reads scoped changes and treats a domain without scope as everything', () => {
		const plan = planOf(
			['entries', 'goals'],
			[{ domain: 'entries', dates: ['2026-12-19'] }, { domain: 'weight' }]
		);
		expect(scopeOf(plan, 'entries')).toEqual({
			everything: false,
			dates: new Set(['2026-12-19']),
			ids: new Set()
		});
		expect(scopeOf(plan, 'goals')?.everything).toBe(true);
		expect(scopeOf(plan, 'weight')?.everything).toBe(true);
		expect(scopeOf(plan, 'sleep')).toBeNull();
	});

	it('adds up several changes of one domain', () => {
		const plan = planOf(null, [
			{ domain: 'entries', dates: ['2026-12-18'] },
			{ domain: 'entries', dates: ['2026-12-19'], ids: ['e1'] }
		]);
		expect(scopeOf(plan, 'entries')).toEqual({
			everything: false,
			dates: new Set(['2026-12-18', '2026-12-19']),
			ids: new Set(['e1'])
		});
	});

	it('is empty without anything changed', () => {
		expect(isEmptyPlan(planOf(undefined, undefined))).toBe(true);
		expect(isEmptyPlan(planOf([], []))).toBe(true);
		expect(isEmptyPlan(planOf(['goals'], []))).toBe(false);
		expect(isEmptyPlan(emptyPlan)).toBe(true);
	});
});

describe('mergePlans', () => {
	it('adds scopes up and never subtracts', () => {
		const merged = mergePlans(
			planOf(null, [{ domain: 'entries', dates: ['2026-12-18'] }]),
			planOf(['entries', 'goals'], [])
		);
		expect(scopeOf(merged, 'entries')?.everything).toBe(true);
		expect(scopeOf(merged, 'goals')?.everything).toBe(true);
	});

	it('returns the first plan when the second has nothing', () => {
		const plan = planOf(['goals'], []);
		expect(mergePlans(plan, emptyPlan)).toBe(plan);
	});
});

describe('planOfRun', () => {
	it('reads the tool parts of the messages of one run', () => {
		const plan = planOfRun(
			[
				message('r1', [tool('t1', 'ok', ['weight']), { type: 'text', text: 'x' }]),
				message('r2', [tool('t2', 'ok', ['goals'])])
			],
			'r1'
		);
		expect([...plan.keys()]).toEqual(['weight']);
	});
});

describe('finishedToolPlan', () => {
	it('plans only the tools that finished since the earlier messages', () => {
		const before = [message('r1', [tool('t1', 'ok', ['weight']), tool('t2', 'running', [])])];
		const after = [
			message('r1', [tool('t1', 'ok', ['weight']), tool('t2', 'ok', ['goals'])]),
			message('r2', [tool('t3', 'error', ['sleep']), tool('t4', 'running', ['reminders'])])
		];
		expect([...finishedToolPlan(before, after).keys()].sort()).toEqual(['goals', 'sleep']);
		expect(isEmptyPlan(finishedToolPlan(after, after))).toBe(true);
	});
});
