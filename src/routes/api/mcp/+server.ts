import { randomUUID } from 'crypto';
import * as Sentry from '@sentry/sveltekit';
import type { RequestHandler } from './$types';
import { WebStandardStreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js';
import { isInitializeRequest } from '@modelcontextprotocol/sdk/types.js';
import { config } from '$lib/server/env';
import { validateAccessToken } from '$lib/server/oauth';
import { createMcpServer } from '$lib/server/mcp/server';
import { enforceUserSessionCap, sweepExpiredSessions } from '$lib/server/mcp/sweep';
import { rateLimitMcp } from '$lib/server/rate-limit';
import { noteRateLimited, retryAfterSeconds } from '$lib/server/errors';
import { annotateRequestSpan } from '$lib/server/request-telemetry';

const MCP_SERVER_NAME = 'bissbilanz';
const REQUIRED_SCOPE = 'mcp:access';
const SESSION_TTL_MS = 60 * 60 * 1000;
const CLEANUP_INTERVAL_MS = 10 * 60 * 1000;
const MAX_SESSIONS = 1000;
const MAX_SESSIONS_PER_USER = 5;

type SessionState = {
	transport: WebStandardStreamableHTTPServerTransport;
	userId: string;
	lastActivity: number;
};

const sessionTransports = new Map<string, SessionState>();

setInterval(() => sweepExpiredSessions(sessionTransports, SESSION_TTL_MS), CLEANUP_INTERVAL_MS);

function getBaseUrl(url: URL): string {
	const base = config.app.url || url.origin;
	return base.replace(/\/$/, '');
}

function getResourceMetadataUrl(url: URL): string {
	return `${getBaseUrl(url)}/.well-known/oauth-protected-resource/api/mcp`;
}

function buildWwwAuthenticateHeader(
	resourceMetadataUrl: string,
	options?: { error?: string; errorDescription?: string }
): string {
	const parts = [
		`Bearer realm="${MCP_SERVER_NAME}"`,
		`resource_metadata="${resourceMetadataUrl}"`,
		`scope="${REQUIRED_SCOPE}"`
	];

	if (options?.error) {
		parts.push(`error="${options.error}"`);
	}
	if (options?.errorDescription) {
		const escaped = options.errorDescription.replace(/"/g, "'");
		parts.push(`error_description="${escaped}"`);
	}

	return parts.join(', ');
}

function unauthorizedResponse(url: URL, message: string): Response {
	return new Response(JSON.stringify({ error: 'unauthorized', message }), {
		status: 401,
		headers: {
			'Content-Type': 'application/json',
			'WWW-Authenticate': buildWwwAuthenticateHeader(getResourceMetadataUrl(url), {
				error: 'invalid_token',
				errorDescription: message
			})
		}
	});
}

function jsonRpcError(
	status: number,
	code: number,
	message: string,
	id: unknown = null,
	headers: Record<string, string> = {}
): Response {
	return new Response(
		JSON.stringify({
			jsonrpc: '2.0',
			id,
			error: { code, message }
		}),
		{
			status,
			headers: { 'Content-Type': 'application/json', ...headers }
		}
	);
}

/**
 * Notes on the request's span why it was turned away. The status alone does not
 * say: a 400 is a request without a session as much as one the transport refused.
 * The reasons avoid the words Sentry redacts, see `clientIdentity`.
 */
function refused(reason: string, response: Response, attributes: Record<string, string> = {}) {
	annotateRequestSpan({ 'mcp.refusal': reason, ...attributes });
	return response;
}

const ATTRIBUTE_MAX_LENGTH = 120;

/** The JSON-RPC methods of a request body, for the span of a refused request. */
function requestMethods(body: unknown): string {
	const messages: unknown[] = Array.isArray(body) ? body : [body];
	const methods = messages.map((message) =>
		message !== null &&
		typeof message === 'object' &&
		'method' in message &&
		typeof message.method === 'string'
			? message.method
			: 'none'
	);
	return [...new Set(methods)].join(',').slice(0, ATTRIBUTE_MAX_LENGTH);
}

/** Lets the transport answer, and notes its reason when it refuses the request. */
async function handleWith(
	transport: WebStandardStreamableHTTPServerTransport,
	request: Request,
	parsedBody?: unknown
): Promise<Response> {
	const response = await transport.handleRequest(request, { parsedBody });
	if (response.status < 400) return response;
	return refused('transport', response, {
		'mcp.refusal.message': (await refusalMessage(response)).slice(0, ATTRIBUTE_MAX_LENGTH)
	});
}

/** The message of the transport's JSON-RPC error, or the status when it sent none. */
async function refusalMessage(response: Response): Promise<string> {
	try {
		const body: unknown = await response.clone().json();
		if (
			body !== null &&
			typeof body === 'object' &&
			'error' in body &&
			body.error !== null &&
			typeof body.error === 'object' &&
			'message' in body.error &&
			typeof body.error.message === 'string'
		) {
			return body.error.message;
		}
	} catch (err) {
		Sentry.addBreadcrumb({
			category: 'mcp',
			level: 'info',
			message: 'The MCP transport refused a request without a JSON body',
			data: { status: response.status, error: String(err) }
		});
	}
	return `HTTP ${response.status}`;
}

function containsInitializeRequest(body: unknown): boolean {
	if (Array.isArray(body)) {
		return body.some((message) => isInitializeRequest(message));
	}
	return isInitializeRequest(body);
}

async function authenticateRequest(
	request: Request
): Promise<{ userId: string; clientId: string } | null> {
	const authHeader = request.headers.get('authorization');
	if (!authHeader || !authHeader.startsWith('Bearer ')) {
		return null;
	}

	const token = authHeader.slice(7);
	const result = await validateAccessToken(token);
	if (!result) return null;

	if (!result.scopes.includes(REQUIRED_SCOPE)) {
		return null;
	}

	return { userId: result.userId, clientId: result.clientId };
}

async function createSessionTransport(
	userId: string
): Promise<WebStandardStreamableHTTPServerTransport> {
	let transport!: WebStandardStreamableHTTPServerTransport;
	transport = new WebStandardStreamableHTTPServerTransport({
		sessionIdGenerator: () => randomUUID(),
		onsessioninitialized: (sessionId) => {
			sessionTransports.set(sessionId, { transport, userId, lastActivity: Date.now() });
		},
		onsessionclosed: (sessionId) => {
			sessionTransports.delete(sessionId);
		}
	});

	transport.onclose = () => {
		if (transport.sessionId) {
			sessionTransports.delete(transport.sessionId);
		}
	};

	const server = createMcpServer(userId);
	await server.connect(transport);
	return transport;
}

function getSessionTransport(
	sessionId: string,
	userId: string
): WebStandardStreamableHTTPServerTransport | null {
	const session = sessionTransports.get(sessionId);
	if (!session || session.userId !== userId) return null;
	session.lastActivity = Date.now();
	return session.transport;
}

export const POST: RequestHandler = async ({ request, url }) => {
	const auth = await authenticateRequest(request);
	if (!auth) {
		return refused('not_signed_in', unauthorizedResponse(url, 'Missing or invalid bearer token.'));
	}

	try {
		rateLimitMcp(auth.userId);
	} catch (err) {
		noteRateLimited(err);
		return refused(
			'rate_limited',
			jsonRpcError(429, -32000, 'Rate limit exceeded', null, {
				'Retry-After': String(retryAfterSeconds(err))
			})
		);
	}

	const sessionId = request.headers.get('mcp-session-id');

	if (sessionId) {
		const transport = getSessionTransport(sessionId, auth.userId);
		if (!transport) {
			return refused('connection_not_found', jsonRpcError(404, -32001, 'Session not found'));
		}
		return handleWith(transport, request);
	}

	// No session, so this must be an initialize request. The body is read once and
	// handed on: a clone would stay in memory (see `paraglideHandle`).
	let body: unknown;
	try {
		body = await request.json();
	} catch (err) {
		Sentry.captureException(err, { level: 'warning' });
		return refused('parse_error', jsonRpcError(400, -32700, 'Parse error: Invalid JSON'));
	}

	if (!containsInitializeRequest(body)) {
		return refused(
			'initialization_required',
			jsonRpcError(400, -32600, 'Invalid Request: Initialization required'),
			{ 'mcp.method': requestMethods(body) }
		);
	}

	enforceUserSessionCap(sessionTransports, auth.userId, MAX_SESSIONS_PER_USER);

	if (sessionTransports.size >= MAX_SESSIONS) {
		return refused('too_many_connections', jsonRpcError(503, -32000, 'Too many active sessions'));
	}

	const transport = await createSessionTransport(auth.userId);
	return handleWith(transport, request, body);
};

export const GET: RequestHandler = async ({ request, url }) => {
	const auth = await authenticateRequest(request);
	if (!auth) {
		return refused('not_signed_in', unauthorizedResponse(url, 'Missing or invalid bearer token.'));
	}

	const sessionId = request.headers.get('mcp-session-id');
	if (!sessionId) {
		return refused(
			'missing_connection_id',
			jsonRpcError(400, -32000, 'Missing mcp-session-id header')
		);
	}

	const transport = getSessionTransport(sessionId, auth.userId);
	if (!transport) {
		return refused('connection_not_found', jsonRpcError(404, -32001, 'Session not found'));
	}

	return handleWith(transport, request);
};

export const DELETE: RequestHandler = async ({ request, url }) => {
	const auth = await authenticateRequest(request);
	if (!auth) {
		return refused('not_signed_in', unauthorizedResponse(url, 'Missing or invalid bearer token.'));
	}

	const sessionId = request.headers.get('mcp-session-id');
	if (!sessionId) {
		return refused(
			'missing_connection_id',
			jsonRpcError(400, -32000, 'Missing mcp-session-id header')
		);
	}

	const transport = getSessionTransport(sessionId, auth.userId);
	if (!transport) {
		return refused('connection_not_found', jsonRpcError(404, -32001, 'Session not found'));
	}

	return handleWith(transport, request);
};
