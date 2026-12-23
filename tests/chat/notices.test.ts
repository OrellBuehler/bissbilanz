import { describe, expect, it } from 'vitest';
import { ChatApiError } from '$lib/chat/errors';
import {
	noticeForCapability,
	noticeForFailure,
	noticeForHold,
	noticeForMessage,
	notice,
	offersNewChat,
	returnsToComposer
} from '$lib/chat/notices';

describe('noticeForMessage', () => {
	it.each([
		['in_progress', null, null],
		['completed', null, null],
		['completed', 'output_limit', 'cut_off'],
		['completed', 'iteration_limit', 'iteration_limit'],
		['completed', 'something_new', 'incomplete'],
		['failed', 'not_configured', 'unavailable'],
		['failed', 'disabled', 'unavailable'],
		['failed', 'no_access', 'unavailable'],
		['failed', 'user_budget_exhausted', 'budget_exhausted'],
		['failed', 'global_budget_exhausted', 'budget_exhausted'],
		['failed', 'refusal', 'refusal'],
		['failed', 'conversation_too_long', 'conversation_too_long'],
		['failed', 'images_unsupported', 'images_unsupported'],
		['failed', 'api_error', 'failed'],
		['failed', 'internal_error', 'failed'],
		['failed', null, 'failed'],
		['cancelled', 'superseded', null],
		['cancelled', 'action_expired', 'action_expired'],
		['cancelled', 'user_cancelled', 'stopped'],
		['cancelled', null, 'stopped'],
		['interrupted', 'server_restart', 'interrupted'],
		['a_status_from_the_future', null, 'interrupted']
	])('%s / %s reads as %s', (status, reason, kind) => {
		expect(noticeForMessage(status, reason)?.kind ?? null).toBe(kind);
	});
});

describe('noticeForCapability', () => {
	it('has nothing to say while chat is open or nothing is known', () => {
		expect(noticeForCapability(null)).toBeNull();
		expect(noticeForCapability(undefined)).toBeNull();
		expect(noticeForCapability({ available: true })).toBeNull();
	});

	it.each([
		'not_configured',
		'disabled',
		'no_access',
		'user_budget_exhausted',
		'global_budget_exhausted'
	])('names %s', (reason) => {
		expect(noticeForCapability({ available: false, blockedReason: reason })?.kind).toBe(reason);
	});

	it('says "not available right now" for a reason it does not know or none', () => {
		expect(noticeForCapability({ available: false, blockedReason: 'new_reason' })?.kind).toBe(
			'unavailable'
		);
		expect(noticeForCapability({ available: false })?.kind).toBe('unavailable');
	});
});

describe('noticeForFailure', () => {
	const rejected = (
		status: number,
		code?: string,
		error = 'Server words',
		retryAfter: number | null = null
	) => new ChatApiError(status, { error, ...(code ? { code } : {}) }, retryAfter);

	it.each([
		['budget_exhausted', 'budget_exhausted'],
		['chat_unavailable', 'unavailable'],
		['conversation_too_long', 'conversation_too_long'],
		['images_unsupported', 'images_unsupported'],
		['run_active', 'run_active'],
		['invalid_image', 'invalid_image'],
		['upload_quota_exceeded', 'upload_quota'],
		['conversation_not_found', 'conversation_missing'],
		['run_not_found', 'conversation_missing'],
		['action_not_found', 'action_not_pending'],
		['action_not_pending', 'action_not_pending'],
		['action_expired', 'action_expired'],
		['message_id_conflict', 'failed'],
		['conversation_exists', 'failed'],
		['run_not_active', 'failed']
	])('maps the code %s to %s', (code, kind) => {
		expect(noticeForFailure(rejected(409, code)).kind).toBe(kind);
	});

	it('carries Retry-After of the daily limit and of the rate limit', () => {
		expect(noticeForFailure(rejected(429, 'daily_limit_reached', 'x', 3600))).toEqual({
			kind: 'daily_limit',
			retryAfter: 3600
		});
		expect(noticeForFailure(rejected(429, 'daily_limit_reached'))).toEqual({ kind: 'daily_limit' });
		expect(noticeForFailure(rejected(429, undefined, 'x', 30))).toEqual({
			kind: 'rate_limited',
			retryAfter: 30
		});
		expect(noticeForFailure(rejected(429))).toEqual({ kind: 'rate_limited' });
	});

	it('falls back on the status when the code is unknown or missing', () => {
		expect(noticeForFailure(rejected(401)).kind).toBe('signed_out');
		expect(noticeForFailure(rejected(403)).kind).toBe('unavailable');
		expect(noticeForFailure(rejected(404)).kind).toBe('conversation_missing');
		expect(noticeForFailure(rejected(502)).kind).toBe('failed');
	});

	it('passes on the server words for a code it does not know', () => {
		expect(noticeForFailure(rejected(400, 'brand_new_code', 'Something specific'))).toEqual({
			kind: 'server',
			message: 'Something specific'
		});
		expect(noticeForFailure(new ChatApiError(400, null, null)).kind).toBe('failed');
	});

	it('tells photo upload failures, a lost connection and anything else apart', () => {
		expect(noticeForFailure(new Error('photo_upload_failed')).kind).toBe('photo_upload');
		expect(noticeForFailure(new TypeError('Failed to fetch')).kind).toBe('offline');
		expect(noticeForFailure(new Error('boom')).kind).toBe('failed');
		expect(noticeForFailure('text').kind).toBe('failed');
	});
});

describe('noticeForHold', () => {
	it.each([
		[null, undefined],
		['stopped', 'held_stopped'],
		['chat_unavailable', 'unavailable'],
		['budget_exhausted', 'budget_exhausted'],
		['conversation_too_long', 'conversation_too_long'],
		['something_new', 'held']
	])('says why a queued message waits: %s', (reason, kind) => {
		expect(noticeForHold(reason)?.kind).toBe(kind);
	});

	it('reads a full queue from the error code', () => {
		const error = new ChatApiError(409, { error: 'x', code: 'queue_full' }, null);
		expect(noticeForFailure(error).kind).toBe('queue_full');
	});
});

describe('what a notice asks for', () => {
	it('offers a new chat when this one cannot go on', () => {
		expect(offersNewChat(notice('conversation_too_long'))).toBe(true);
		expect(offersNewChat(notice('images_unsupported'))).toBe(true);
		expect(offersNewChat(notice('failed'))).toBe(false);
	});

	it('gives the message back to the composer when sending it again cannot work', () => {
		expect(returnsToComposer(notice('upload_quota'))).toBe(true);
		expect(returnsToComposer(notice('invalid_image'))).toBe(true);
		expect(returnsToComposer(notice('offline'))).toBe(false);
	});
});
