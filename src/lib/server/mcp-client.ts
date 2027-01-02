import type { RequestEvent } from '@sveltejs/kit';
import type { Session, User } from './db';
import { config } from './env';
import { AuthError } from './local-auth/errors';
import { securityRoute } from './local-auth/route';

/** A route of Settings › MCP: web sessions only, and only where the server has MCP on. */
export function mcpClientRoute<E extends RequestEvent>(
	handler: (event: E, user: User, session: Session) => Promise<Response>
) {
	return securityRoute((event: E, user, session) => {
		if (!config.mcp.enabled) throw new AuthError('not_available');
		return handler(event, user, session);
	});
}

const LOCAL_HOSTS = ['localhost', '127.0.0.1', '[::1]'];

/** What a user may add to their own client: https, or http on this computer. */
export function isClientRedirect(uri: string): boolean {
	if (!URL.canParse(uri)) return false;
	const { protocol, hostname } = new URL(uri);
	return protocol === 'https:' || (protocol === 'http:' && LOCAL_HOSTS.includes(hostname));
}
