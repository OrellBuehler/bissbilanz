import { beforeEach, describe, expect, test, vi } from 'vitest';
import type { CatalogEntry } from '$lib/server/claude/catalog-cache';

const h = vi.hoisted(() => ({
	loggerInfo: vi.fn(),
	openrouter: { apiKey: 'sk-or-test' as string | undefined },
	config: { model: 'claude-sonnet-5-5', configured: true, maxWebSearches: 3, maxWebFetches: 3 }
}));

vi.mock('@sentry/sveltekit', () => ({ logger: { info: h.loggerInfo } }));
vi.mock('$lib/server/db', () => ({ getDB: () => ({}) }));
vi.mock('$lib/server/claude/config', () => ({ claudeConfig: () => h.config }));
vi.mock('$lib/server/env', async (importOriginal) => {
	const actual = await importOriginal<typeof import('$lib/server/env')>();
	return {
		...actual,
		config: {
			...actual.config,
			get openrouter() {
				return h.openrouter;
			}
		}
	};
});

const { MODEL_PAUSE_MS, ModelRoute, PROVIDER_PAUSE_MS, modelOrder, resetPausesForTests } =
	await import('$lib/server/claude/fallback');
const { ClaudeAbortedError, ClaudeApiError, ClaudeGateError, ClaudeProcessorChangedError } =
	await import('$lib/server/claude/errors');
const cache = await import('$lib/server/claude/catalog-cache');

const SONNET = 'claude-sonnet-5-5';
const HAIKU = 'claude-haiku-5-5';
const GPT = 'openrouter:openai/gpt-5-mini';
const BLIND = 'openrouter:deepseek/deepseek-v4';

const entry = (id: string, overrides: Partial<CatalogEntry> = {}): CatalogEntry => ({
	id,
	providerModel: id.replace('openrouter:', ''),
	label: id,
	pricing: { input: 0.25, output: 2, cacheRead: 0.025, cacheWrite: 0.25 },
	contextLength: 400_000,
	maxOutputTokens: null,
	supportsTools: true,
	supportsImages: true,
	supportsReasoning: true,
	enabled: true,
	...overrides
});

type Kind = ConstructorParameters<typeof ClaudeApiError>[0]['kind'];
const RETRYABLE = new Set<Kind>(['timeout', 'connection', 'rate_limited', 'server']);
const failure = (
	kind: Kind,
	extra: Partial<ConstructorParameters<typeof ClaudeApiError>[0]> = {}
) => new ClaudeApiError({ kind, retryable: RETRYABLE.has(kind), ...extra });

const route = (list: string[], photos = false) => new ModelRoute(list, { feature: 'chat', photos });
const thrownBy = (action: () => unknown): unknown => {
	try {
		action();
	} catch (error) {
		return error;
	}
	throw new Error('nothing was thrown');
};

beforeEach(() => {
	vi.useRealTimers();
	resetPausesForTests();
	h.loggerInfo.mockReset();
	h.openrouter = { apiKey: 'sk-or-test' };
	h.config.configured = true;
	cache.replaceCatalog([entry(GPT), entry(BLIND, { supportsImages: false })]);
});

describe('the order of a list', () => {
	test('is the order the admin set, without what cannot run', () => {
		expect(modelOrder([GPT, SONNET, HAIKU], false)).toEqual([GPT, SONNET, HAIKU]);
		h.openrouter = { apiKey: undefined };
		expect(modelOrder([GPT, SONNET, HAIKU], false)).toEqual([SONNET, HAIKU]);
		h.config.configured = false;
		expect(modelOrder([GPT, SONNET, HAIKU], false)).toEqual([]);
	});

	test('leaves out models that cannot read photos when another one can', () => {
		expect(modelOrder([BLIND, SONNET], true)).toEqual([SONNET]);
		expect(modelOrder([BLIND, SONNET], false)).toEqual([BLIND, SONNET]);
		expect(modelOrder([BLIND], true)).toEqual([BLIND]);
	});
});

describe('ModelRoute', () => {
	test('is not configured when nothing in the list can run', () => {
		h.openrouter = { apiKey: undefined };
		expect(thrownBy(() => route([GPT]))).toMatchObject({ code: 'not_configured' });
	});

	test.each<Kind>([
		'credits_exhausted',
		'rate_limited',
		'server',
		'timeout',
		'connection',
		'no_provider',
		'auth'
	])('moves on after %s and logs it', (kind) => {
		const run = route([SONNET, GPT]);
		expect(run.model).toBe(SONNET);
		expect(run.hasNext(failure(kind))).toBe(true);
		expect(run.next(failure(kind))).toBe(GPT);
		expect(run.model).toBe(GPT);
		expect(h.loggerInfo).toHaveBeenCalledWith('Claude model switched', {
			feature: 'chat',
			from: SONNET,
			to: GPT,
			reason: kind
		});
	});

	test('moves on when the provider no longer knows the model or it cannot read photos', () => {
		expect(route([SONNET, GPT]).next(failure('invalid_request', { status: 404 }))).toBe(GPT);
		expect(
			route([BLIND, SONNET]).next(failure('invalid_request', { topic: 'images_unsupported' }))
		).toBe(SONNET);
	});

	test.each([
		['a rejected request', () => failure('invalid_request', { status: 400 })],
		['a refusal', () => failure('invalid_request', { topic: 'refusal' })],
		['the user budget', () => new ClaudeGateError('user_budget_exhausted')],
		['the kill switch', () => new ClaudeGateError('disabled')],
		['an abort', () => new ClaudeAbortedError()],
		['a changed processor', () => new ClaudeProcessorChangedError()],
		['a bug', () => new Error('boom')]
	])('does not move on after %s of the first choice', (_name, make) => {
		const run = route([SONNET, GPT]);
		const error = make();
		expect(run.hasNext(error)).toBe(false);
		expect(thrownBy(() => run.next(error))).toBe(error);
		expect(run.model).toBe(SONNET);
	});

	test('skips every other model of a provider without credit or with a rejected key', () => {
		expect(route([SONNET, HAIKU, GPT]).next(failure('credits_exhausted'))).toBe(GPT);
		resetPausesForTests();
		expect(route([SONNET, HAIKU, GPT]).next(failure('auth', { status: 401 }))).toBe(GPT);
		resetPausesForTests();
		expect(route([SONNET, HAIKU, GPT]).next(failure('auth', { status: 403 }))).toBe(HAIKU);
		resetPausesForTests();
		expect(route([SONNET, HAIKU, GPT]).next(failure('rate_limited'))).toBe(HAIKU);
		resetPausesForTests();
		expect(route([SONNET, HAIKU]).hasNext(failure('credits_exhausted'))).toBe(false);
	});

	test('a fallback that does not take the request is passed over, and the first failure counts', () => {
		const first = failure('credits_exhausted');
		const run = route([SONNET, GPT, BLIND]);
		run.next(first);
		expect(run.next(failure('invalid_request', { status: 400 }))).toBe(BLIND);
		expect(thrownBy(() => run.next(new ClaudeGateError('user_budget_exhausted')))).toBe(first);
		expect(run.model).toBe(BLIND);
	});

	test('a failure worth a later try is reported before one that is not', () => {
		const later = failure('server');
		const run = route([SONNET, GPT]);
		run.next(failure('credits_exhausted'));
		expect(thrownBy(() => run.next(later))).toBe(later);
	});

	test('a closed gate or a refusal on a fallback ends the run', () => {
		for (const error of [
			new ClaudeGateError('disabled'),
			new ClaudeGateError('no_access'),
			failure('invalid_request', { topic: 'refusal' })
		]) {
			resetPausesForTests();
			const run = route([SONNET, GPT, BLIND]);
			run.next(failure('server'));
			expect(thrownBy(() => run.next(error))).toBe(error);
		}
	});

	test('once a fallback answered, its own errors count', () => {
		const run = route([SONNET, GPT, BLIND]);
		run.next(failure('server'));
		run.succeeded();
		const rejected = failure('invalid_request', { status: 400 });
		expect(thrownBy(() => run.next(rejected))).toBe(rejected);
		const own = failure('rate_limited');
		expect(run.next(own)).toBe(BLIND);
		expect(thrownBy(() => run.next(failure('no_provider')))).toBe(own);
	});

	test('never leaves a list of one', () => {
		const error = failure('server');
		const run = route([SONNET]);
		expect(run.hasNext(error)).toBe(false);
		expect(thrownBy(() => run.next(error))).toBe(error);
		expect(run.model).toBe(SONNET);
	});
});

describe('pauses', () => {
	const at = (ms: number) => Date.now() + ms;

	test('a provider without credit goes last for ten minutes, in every list', () => {
		vi.useFakeTimers();
		route([SONNET, GPT]).next(failure('credits_exhausted'));
		expect(modelOrder([SONNET, HAIKU, GPT], false)).toEqual([GPT, SONNET, HAIKU]);
		expect(modelOrder([HAIKU], false)).toEqual([HAIKU]);
		expect(modelOrder([SONNET, GPT], false, at(PROVIDER_PAUSE_MS))).toEqual([SONNET, GPT]);
	});

	test('a model that failed goes last for a minute, or as long as the API asked', () => {
		vi.useFakeTimers();
		route([SONNET, GPT]).next(failure('server'));
		expect(modelOrder([SONNET, HAIKU, GPT], false)).toEqual([HAIKU, GPT, SONNET]);
		expect(modelOrder([SONNET, GPT], false, at(MODEL_PAUSE_MS))).toEqual([SONNET, GPT]);
		route([HAIKU, GPT]).next(failure('rate_limited', { retryAfterMs: 2 * MODEL_PAUSE_MS }));
		expect(modelOrder([HAIKU, GPT], false, at(MODEL_PAUSE_MS))).toEqual([GPT, HAIKU]);
		expect(modelOrder([HAIKU, GPT], false, at(2 * MODEL_PAUSE_MS))).toEqual([HAIKU, GPT]);
	});

	test('a request a model cannot take pauses nothing', () => {
		route([BLIND, SONNET]).next(failure('invalid_request', { topic: 'images_unsupported' }));
		expect(modelOrder([BLIND, SONNET], false)).toEqual([BLIND, SONNET]);
	});

	test('a run that starts on a fallback comes back to the paused first choice', () => {
		route([SONNET, GPT]).next(failure('server'));
		const run = route([SONNET, GPT]);
		expect(run.model).toBe(GPT);
		expect(run.next(new ClaudeGateError('user_budget_exhausted'))).toBe(SONNET);
	});
});
