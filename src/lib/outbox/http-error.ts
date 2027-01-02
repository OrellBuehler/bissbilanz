/** A request of the outbox that the server answered with an error status. */
export class OutboxHttpError extends Error {
	constructor(
		message: string,
		readonly status: number,
		readonly code: string | null = null,
		readonly retryAfter: number | null = null
	) {
		super(message);
		this.name = 'OutboxHttpError';
	}

	static of(message: string, response: Response, body?: unknown): OutboxHttpError {
		const code = (body as { code?: unknown } | null | undefined)?.code;
		const retryAfter = Number(response.headers.get('Retry-After'));
		return new OutboxHttpError(
			message,
			response.status,
			typeof code === 'string' ? code : null,
			retryAfter > 0 ? retryAfter : null
		);
	}

	/** For a plain fetch: reads the code out of the answer, unless a proxy's page came instead. */
	static async read(message: string, response: Response): Promise<OutboxHttpError> {
		const body = await response.text();
		return OutboxHttpError.of(
			message,
			response,
			body.startsWith('{') ? (JSON.parse(body) as unknown) : undefined
		);
	}
}
