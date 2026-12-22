import type { ClaudeFailureCode } from '../schema';

export type ClaudeGateCode = Extract<
	ClaudeFailureCode,
	'not_configured' | 'disabled' | 'no_access' | 'user_budget_exhausted' | 'global_budget_exhausted'
>;

export class ClaudeGateError extends Error {
	readonly code: ClaudeGateCode;
	readonly requiredUsd: number | null;
	constructor(code: ClaudeGateCode, requiredUsd: number | null = null) {
		super(`Claude is not available: ${code}`);
		this.name = 'ClaudeGateError';
		this.code = code;
		this.requiredUsd = requiredUsd;
	}
}

export class ClaudeProcessorChangedError extends Error {
	constructor() {
		super('The user no longer routes AI tasks to Claude');
		this.name = 'ClaudeProcessorChangedError';
	}
}

// credits_exhausted: the provider account has no credit left or reached a spend limit; an admin has
// to top it up or raise the limit.
// no_provider: no provider serves the model within the routing rules (data collection denied, the
// catalog price as max_price); an admin raises the model's prices or picks another model.
export type ClaudeApiErrorKind =
	| 'timeout'
	| 'connection'
	| 'rate_limited'
	| 'server'
	| 'invalid_request'
	| 'auth'
	| 'credits_exhausted'
	| 'no_provider'
	| 'other';

// images_unsupported never reaches the API: the model of the call cannot read photos.
// refusal: the provider declined the request as an error instead of a refusal stop reason.
export type ClaudeApiErrorTopic =
	'prompt_too_long' | 'web_fetch' | 'images_unsupported' | 'refusal';

export type ClaudeApiErrorDetail = { type: string; message: string };

const DETAIL_MAX_CHARS = 300;

// The API's error message names positions, ids and tool names; a value it quotes
// can echo the request, and so can a URL (web fetch takes them from the user's
// message) or an opaque token, so those are blanked.
export function scrubApiErrorMessage(message: string): string {
	const scrubbed = message
		.replace(/\bsk-[\w-]+/g, 'sk-…')
		.replace(/\b[a-z][\w+.-]*:\/\/[^\s`"']*/gi, '…')
		.replace(/`([^`]*)`/g, (quoted, inner: string) =>
			/^[\w.-]{1,64}$/.test(inner) ? quoted : '`…`'
		)
		.replace(/"[^"]*"|'[^']*'/g, '"…"')
		.replace(/[A-Za-z0-9+/=]{48,}/g, '…');
	return scrubbed.length > DETAIL_MAX_CHARS
		? `${scrubbed.slice(0, DETAIL_MAX_CHARS - 1)}…`
		: scrubbed;
}

/** The error type and scrubbed message of an API error body ({ error: { type, message } }). */
export function apiErrorDetail(body: unknown): ClaudeApiErrorDetail | undefined {
	const error = body && typeof body === 'object' ? (body as { error?: unknown }).error : null;
	if (!error || typeof error !== 'object') return undefined;
	const { type, error_type: errorType, message } = error as Record<string, unknown>;
	const kind = typeof errorType === 'string' ? errorType : typeof type === 'string' ? type : null;
	const text = typeof message === 'string' ? scrubApiErrorMessage(message) : '';
	if (!kind && !text) return undefined;
	return { type: kind ?? 'unknown', message: text };
}

export class ClaudeApiError extends Error {
	readonly kind: ClaudeApiErrorKind;
	readonly status?: number;
	readonly requestId?: string;
	readonly retryable: boolean;
	// What a 400 was about, read from the API's error message.
	readonly topic?: ClaudeApiErrorTopic;
	// How long the API asked to wait before the next try (retry-after), if it said.
	readonly retryAfterMs?: number;
	// The API's error type and scrubbed message, for Sentry's extra only: not in
	// the error message and not enumerable, so a serialized error never carries it.
	declare readonly detail?: ClaudeApiErrorDetail;
	constructor(init: {
		kind: ClaudeApiErrorKind;
		status?: number;
		requestId?: string;
		retryable: boolean;
		topic?: ClaudeApiErrorTopic;
		retryAfterMs?: number;
		detail?: ClaudeApiErrorDetail;
	}) {
		super(
			`Claude API error: ${init.kind}` +
				(init.status === undefined ? '' : ` (${init.status})`) +
				(init.requestId ? ` request_id=${init.requestId}` : '')
		);
		this.name = 'ClaudeApiError';
		this.kind = init.kind;
		this.status = init.status;
		this.requestId = init.requestId;
		this.retryable = init.retryable;
		this.topic = init.topic;
		this.retryAfterMs = init.retryAfterMs;
		Object.defineProperty(this, 'detail', { value: init.detail, enumerable: false });
	}
}

export const apiErrorExtra = (error: ClaudeApiError): Record<string, string> =>
	error.detail ? { apiErrorType: error.detail.type, apiErrorMessage: error.detail.message } : {};

export class ClaudeAbortedError extends Error {
	constructor() {
		super('Claude call aborted');
		this.name = 'ClaudeAbortedError';
	}
}

export class LeaseLostError extends Error {
	constructor() {
		super('Task run lease lost');
		this.name = 'LeaseLostError';
	}
}
