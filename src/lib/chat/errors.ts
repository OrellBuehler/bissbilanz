import type { ChatNotice } from './notices';
import type { ChatErrorBody } from './types';

/** A chat request the server answered with an error status (docs/ai-chat.md §4). */
export class ChatApiError extends Error {
	constructor(
		readonly status: number,
		readonly body: ChatErrorBody | null,
		readonly retryAfter: number | null
	) {
		super(body?.error ?? `HTTP ${status}`);
		this.name = 'ChatApiError';
	}

	get code(): string | undefined {
		return this.body?.code;
	}
}

/** The stream stayed silent for longer than the server's heartbeat allows (docs/ai-chat.md §5.1). */
export class ChatStreamIdleError extends Error {
	constructor() {
		super('The event stream went silent');
		this.name = 'ChatStreamIdleError';
	}
}

/** A change the server refused, with what to tell the user about it. */
export class ChatRefusedError extends Error {
	constructor(readonly notice: ChatNotice) {
		super(notice.kind);
		this.name = 'ChatRefusedError';
	}
}

/** Retrying cannot help: no session, or the server refused the request itself. */
export const isPermanentFailure = (error: unknown): boolean =>
	error instanceof ChatApiError &&
	error.status >= 400 &&
	error.status < 500 &&
	error.status !== 408 &&
	error.status !== 429;
