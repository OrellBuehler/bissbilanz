import { ChatPartType, ChatStatus, type ChatChange, type ChatMessage } from './types';

/** What changed in one domain: everything, or only the listed diary days and record ids. */
export type ChatChangeScope = {
	everything: boolean;
	dates: ReadonlySet<string>;
	ids: ReadonlySet<string>;
};

/**
 * The data the assistant changed, per domain (docs/ai-chat.md §10), merged across events so a
 * burst of tool calls costs one refresh. A domain in `changed` without an entry in `changes`,
 * or an entry with neither dates nor ids, means the whole domain. Plans are only ever added up,
 * never subtracted: a later write to a day that was already refreshed needs another refresh.
 */
export type ChatRefreshPlan = ReadonlyMap<string, ChatChangeScope>;

export const emptyPlan: ChatRefreshPlan = new Map();

const scopeIsEmpty = (scope: ChatChangeScope): boolean =>
	!scope.everything && scope.dates.size === 0 && scope.ids.size === 0;

const addScopes = (a: ChatChangeScope, b: ChatChangeScope): ChatChangeScope => ({
	everything: a.everything || b.everything,
	dates: new Set([...a.dates, ...b.dates]),
	ids: new Set([...a.ids, ...b.ids])
});

const NONE: ChatChangeScope = { everything: false, dates: new Set(), ids: new Set() };
const EVERYTHING: ChatChangeScope = { everything: true, dates: new Set(), ids: new Set() };

export const isEmptyPlan = (plan: ChatRefreshPlan): boolean =>
	[...plan.values()].every(scopeIsEmpty);

export function mergePlans(a: ChatRefreshPlan, b: ChatRefreshPlan): ChatRefreshPlan {
	if (isEmptyPlan(b)) return a;
	const merged = new Map(a);
	for (const [domain, scope] of b) merged.set(domain, addScopes(merged.get(domain) ?? NONE, scope));
	return merged;
}

export function planOf(
	changed: readonly string[] | null | undefined,
	changes: readonly ChatChange[] | null | undefined
): ChatRefreshPlan {
	const scopes = new Map<string, ChatChangeScope>();
	for (const change of changes ?? []) {
		const dates = new Set(change.dates ?? []);
		const ids = new Set(change.ids ?? []);
		const scope =
			dates.size === 0 && ids.size === 0 ? EVERYTHING : { everything: false, dates, ids };
		scopes.set(change.domain, addScopes(scopes.get(change.domain) ?? NONE, scope));
	}
	for (const domain of changed ?? []) if (!scopes.has(domain)) scopes.set(domain, EVERYTHING);
	return scopes;
}

/** What a run changed, read back from the tool parts of its messages (the run itself may be gone). */
export function planOfRun(messages: readonly ChatMessage[], runId: string): ChatRefreshPlan {
	return messages
		.filter((message) => message.runId === runId)
		.flatMap((message) => message.parts)
		.filter((part) => part.type === ChatPartType.tool)
		.reduce((plan, part) => mergePlans(plan, planOf(part.changed, part.changes)), emptyPlan);
}

/**
 * What the tools that finished while a conversation was not followed changed: the tool parts
 * that are done in `next` but were not (or did not exist) in `previous`.
 */
export function finishedToolPlan(
	previous: readonly ChatMessage[],
	next: readonly ChatMessage[]
): ChatRefreshPlan {
	const seen = new Set(
		previous
			.flatMap((message) => message.parts)
			.filter((part) => part.type === ChatPartType.tool && part.status !== ChatStatus.toolRunning)
			.map((part) => part.toolUseId)
	);
	return next
		.flatMap((message) => message.parts)
		.filter(
			(part) =>
				part.type === ChatPartType.tool &&
				part.status !== ChatStatus.toolRunning &&
				!seen.has(part.toolUseId)
		)
		.reduce((plan, part) => mergePlans(plan, planOf(part.changed, part.changes)), emptyPlan);
}

/** The scope of `domain` when the plan holds something for it. */
export function scopeOf(plan: ChatRefreshPlan, domain: string): ChatChangeScope | null {
	const scope = plan.get(domain);
	return scope && !scopeIsEmpty(scope) ? scope : null;
}
