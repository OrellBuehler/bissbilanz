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

// credits_exhausted: the provider account has no credit left (OpenRouter 402); an admin has to top it up.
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

export class ClaudeApiError extends Error {
	readonly kind: ClaudeApiErrorKind;
	readonly status?: number;
	readonly requestId?: string;
	readonly retryable: boolean;
	// What a 400 was about, read from the API's error message. Only the topic is
	// kept: the message itself can echo request content.
	readonly topic?: ClaudeApiErrorTopic;
	// How long the API asked to wait before the next try (retry-after), if it said.
	readonly retryAfterMs?: number;
	constructor(init: {
		kind: ClaudeApiErrorKind;
		status?: number;
		requestId?: string;
		retryable: boolean;
		topic?: ClaudeApiErrorTopic;
		retryAfterMs?: number;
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
	}
}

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
