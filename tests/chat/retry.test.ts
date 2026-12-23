import { describe, expect, it } from 'vitest';
import {
	isRetryPrompt,
	isRetryable,
	offersRetry,
	questionAnsweredBy,
	questionOf,
	retryPrompt,
	type RetryContext
} from '$lib/chat/retry';
import type { ChatMessage, ChatRun } from '$lib/chat/types';

const NOW = '2026-12-19T10:00:00Z';

const message = (
	id: string,
	role: string,
	status: string,
	text: string | null,
	overrides: Partial<ChatMessage> = {}
): ChatMessage => ({
	id,
	conversationId: 'c1',
	role,
	status,
	reason: null,
	runId: null,
	parts: text === null ? [{ type: 'image', url: '/uploads/a.webp' }] : [{ type: 'text', text }],
	createdAt: NOW,
	updatedAt: NOW,
	...overrides
});

const context = (overrides: Partial<RetryContext> = {}): RetryContext => ({
	isLast: true,
	run: null,
	hasPending: false,
	canSend: true,
	userMessages: 3,
	...overrides
});

describe('which endings offer a second try', () => {
	it.each([
		['interrupted', 'server_restart', true],
		['failed', 'api_error', true],
		['failed', 'internal_error', true],
		['failed', 'a_reason_from_the_future', true],
		['failed', null, true],
		['failed', 'refusal', false],
		['failed', 'not_configured', false],
		['failed', 'disabled', false],
		['failed', 'no_access', false],
		['failed', 'user_budget_exhausted', false],
		['failed', 'global_budget_exhausted', false],
		['failed', 'conversation_too_long', false],
		['failed', 'images_unsupported', false],
		['cancelled', 'user_cancelled', false],
		['completed', null, false]
	])('%s / %s: %s', (status, reason, expected) => {
		expect(isRetryable(status, reason)).toBe(expected);
	});
});

describe('offersRetry', () => {
	const failed = message('a1', 'assistant', 'failed', '', { reason: 'api_error' });

	it('offers it on the last failed answer', () => {
		expect(offersRetry(failed, context())).toBe(true);
	});

	it('offers nothing when it is not the last, cannot send, is sending or a run is active', () => {
		expect(offersRetry(failed, context({ isLast: false }))).toBe(false);
		expect(offersRetry(failed, context({ canSend: false }))).toBe(false);
		expect(offersRetry(failed, context({ hasPending: true }))).toBe(false);
		expect(offersRetry(failed, context({ run: { status: 'running' } as ChatRun }))).toBe(false);
		expect(offersRetry(failed, context({ run: { status: 'completed' } as ChatRun }))).toBe(true);
	});

	it('offers nothing on a user message or a full chat', () => {
		expect(offersRetry(message('u1', 'user', 'completed', 'Hi'), context())).toBe(false);
		expect(offersRetry(failed, context({ userMessages: 40 }))).toBe(false);
		expect(offersRetry(failed, context({ userMessages: 39 }))).toBe(true);
	});
});

describe('the prompt', () => {
	it('is in the language of the app', () => {
		expect(retryPrompt('en')).toBe('Please try again.');
		expect(retryPrompt('de')).toBe('Bitte versuch es noch einmal.');
		expect(retryPrompt('de-CH')).toBe('Bitte versuch es noch einmal.');
		expect(retryPrompt('DE')).toBe('Bitte versuch es noch einmal.');
		expect(retryPrompt('fr')).toBe('Please try again.');
	});

	it('is recognised in either language, trimmed', () => {
		expect(isRetryPrompt(' Please try again. ')).toBe(true);
		expect(isRetryPrompt('Bitte versuch es noch einmal.')).toBe(true);
		expect(isRetryPrompt('Please try again later')).toBe(false);
	});
});

describe('the question a new chat carries', () => {
	const thread = [
		message('u1', 'user', 'completed', 'Log yogurt', { runId: 'r1' }),
		message('a1', 'assistant', 'completed', 'Done', { runId: 'r1' }),
		message('u2', 'user', 'completed', 'Log granola', { runId: 'r2' }),
		message('a2', 'assistant', 'failed', '', { runId: 'r2', reason: 'conversation_too_long' }),
		message('u3', 'user', 'completed', 'Please try again.', { runId: 'r3' })
	];

	it('is the last question that is not a try again', () => {
		expect(questionOf(thread)).toBe('Log granola');
		expect(questionOf([])).toBeNull();
	});

	it('is nothing when the last question was photos alone, never an older one', () => {
		expect(
			questionOf([...thread.slice(0, 2), message('u4', 'user', 'completed', null)])
		).toBeNull();
	});

	it('is the question the answer stood for', () => {
		expect(questionAnsweredBy(thread[3], thread)).toBe('Log granola');
		expect(questionAnsweredBy(thread[1], thread)).toBe('Log yogurt');
		expect(questionAnsweredBy(null, thread)).toBe('Log granola');
		expect(
			questionAnsweredBy(message('x', 'assistant', 'failed', '', { runId: 'unknown' }), thread)
		).toBe('Log granola');
	});
});
