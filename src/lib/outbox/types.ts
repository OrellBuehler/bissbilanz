export type OutboxKind = 'chat' | 'chat-change' | 'ai-task' | 'ai-reply' | 'ai-change';

/**
 * Something the user sent that the server has not accepted yet. It stays on the
 * device, photos included, until it is through, refused or taken back.
 */
export type OutboxItem<Payload = unknown, Refusal = unknown> = {
	id: string;
	kind: OutboxKind;
	/** Items of one lane go out one after the other, in the order they were written. */
	lane: string;
	/** When the user sent it, in ms. */
	createdAt: number;
	payload: Payload;
	attempts: number;
	/** Not before this moment, in ms; 0 is any time. */
	nextAttemptAt: number;
	/** Not before this moment either, because the user is changing it. */
	heldUntil: number;
	/** Failures that blame the request, not a server that is down. */
	serverErrors: number;
	/** Why the server will not take it as it is: it waits for the user. */
	refusal: Refusal | null;
};

export type OutboxState = 'sending' | 'waiting' | 'refused';

/** How the first attempt ended: accepted, kept for later, or refused. */
export type SubmitResult = 'sent' | 'waiting' | 'refused';

export type Sender<Payload = unknown, Refusal = unknown> = {
	send: (item: OutboxItem<Payload, Refusal>) => Promise<void>;
	/** An item that waits for the user holds back what was written after it in its lane. */
	holdsLane: boolean;
	/**
	 * What to keep of a failure the user has to deal with; null while the same
	 * request can still go through. `final` asks after too many failures in a row.
	 */
	refusalOf: (error: unknown, final: boolean) => Refusal | null;
	/** Refused while nobody waits for the result any more; without it, the user gets a note. */
	refusedLate?: (item: OutboxItem<Payload, Refusal>) => void;
	/** Another tab sent it or took it back. */
	goneElsewhere?: (item: OutboxItem<Payload, Refusal>) => void;
};

export type OutboxStore = {
	all: () => Promise<OutboxItem[]>;
	get: (id: string) => Promise<OutboxItem | undefined>;
	put: (item: OutboxItem) => Promise<void>;
	remove: (ids: string[]) => Promise<void>;
};
