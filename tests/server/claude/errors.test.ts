import { describe, expect, test } from 'vitest';
import {
	ClaudeApiError,
	apiErrorDetail,
	apiErrorExtra,
	scrubApiErrorMessage
} from '$lib/server/claude/errors';

describe('scrubApiErrorMessage', () => {
	test.each([
		[
			'keeps positions, ids and backticked names',
			'messages.3.content.0: unexpected `tool_use_id` found in `tool_result` blocks: toolu_01AbC',
			'messages.3.content.0: unexpected `tool_use_id` found in `tool_result` blocks: toolu_01AbC'
		],
		[
			'blanks quoted values',
			`messages.1.content.0.text: "Skyr 200 g" and 'Banana' are not allowed`,
			'messages.1.content.0.text: "…" and "…" are not allowed'
		],
		[
			'blanks backticked text that is more than a name',
			'unexpected value `my lunch today` in `messages.1`',
			'unexpected value `…` in `messages.1`'
		],
		[
			'blanks URLs, bare or backticked',
			'could not fetch `https://shop.example/skyr` or http://x.example/a?b=c (blocked)',
			'could not fetch `…` or … (blocked)'
		],
		[
			'keeps tool names and ids in backticks',
			'but no `web_fetch` tool was provided for `srvtoolu_01Ab`',
			'but no `web_fetch` tool was provided for `srvtoolu_01Ab`'
		],
		['blanks API keys', 'sk-ant-api03-abc_def-123 is not valid', 'sk-… is not valid'],
		[
			'blanks long opaque tokens such as signatures or base64',
			`Invalid signature ${'A'.repeat(60)} in thinking block`,
			'Invalid signature … in thinking block'
		]
	])('%s', (_name, message, scrubbed) => {
		expect(scrubApiErrorMessage(message)).toBe(scrubbed);
	});

	test('cuts a long message to 300 characters', () => {
		const scrubbed = scrubApiErrorMessage(`${'word '.repeat(100)}end`);
		expect(scrubbed).toHaveLength(300);
		expect(scrubbed.endsWith('…')).toBe(true);
		expect(scrubApiErrorMessage('short')).toBe('short');
	});
});

describe('apiErrorDetail', () => {
	test('reads the type and scrubbed message of an API error body', () => {
		expect(
			apiErrorDetail({
				type: 'error',
				error: { type: 'invalid_request_error', message: 'text "secret" must be non-empty' }
			})
		).toEqual({ type: 'invalid_request_error', message: 'text "…" must be non-empty' });
	});

	test("prefers OpenRouter's error_type", () => {
		expect(
			apiErrorDetail({
				error: { type: 'api_error', error_type: 'provider_unavailable', message: 'x' }
			})
		).toEqual({ type: 'provider_unavailable', message: 'x' });
	});

	test.each([
		[
			'a type without a message',
			{ error: { type: 'overloaded_error' } },
			{ type: 'overloaded_error', message: '' }
		],
		[
			'a message without a type',
			{ error: { message: 'down' } },
			{ type: 'unknown', message: 'down' }
		],
		['an empty error', { error: {} }, undefined],
		['a string error', { error: 'boom' }, undefined],
		['no body', undefined, undefined],
		['a body that is not an object', 'Bad Gateway', undefined]
	])('reads %s', (_name, body, detail) => {
		expect(apiErrorDetail(body)).toEqual(detail);
	});
});

describe('the detail of a ClaudeApiError', () => {
	const detail = { type: 'invalid_request_error', message: 'messages.1: invalid' };

	test('is for Sentry extra only, never in the message or a serialized error', () => {
		const error = new ClaudeApiError({
			kind: 'invalid_request',
			status: 400,
			retryable: false,
			detail
		});
		expect(error.detail).toEqual(detail);
		expect(error.message).toBe('Claude API error: invalid_request (400)');
		expect(JSON.stringify(error)).not.toContain('messages.1');
		expect(Object.keys(error)).not.toContain('detail');
		expect(apiErrorExtra(error)).toEqual({
			apiErrorType: 'invalid_request_error',
			apiErrorMessage: 'messages.1: invalid'
		});
	});

	test('adds nothing to the extra when the API sent none', () => {
		const error = new ClaudeApiError({ kind: 'server', status: 500, retryable: true });
		expect(error.detail).toBeUndefined();
		expect(apiErrorExtra(error)).toEqual({});
	});
});
