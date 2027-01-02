import { apiFetch } from '$lib/utils/api';
import type { LayoutLoad } from './$types';

export const load: LayoutLoad = async () => {
	// A server without MCP has no such address.
	const { status } = await apiFetch('/api/mcp/status');
	return { mcpEnabled: status !== 404 };
};
