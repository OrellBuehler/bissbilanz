import { error } from '@sveltejs/kit';
import type { PageLoad } from './$types';

export type ConnectedApp = {
	clientId: string;
	clientName: string | null;
	approvedAt: string | null;
};

type McpClient = {
	clientId: string;
	/** Only in the answer that created the client. */
	clientSecret: string | null;
	serverUrl: string;
	redirectUris: string[];
	apps: ConnectedApp[];
};

export const load: PageLoad = async ({ fetch }) => {
	const response = await fetch('/api/auth/mcp-client');
	if (!response.ok) error(response.status, 'Failed to load');
	const client: McpClient = await response.json();
	return client;
};
