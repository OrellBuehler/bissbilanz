import type { ClientPlatform } from '$lib/client-version';

/**
 * Lowest app version the API still serves, per platform. Raise one only after
 * that platform's store release with the replacement has been out long enough
 * (docs/api-stability.md); older builds then get 426 and an update prompt.
 * Then run `bun backend/tools/export-constants.ts`, which writes the Go server's copy.
 * Requests without version headers (old builds, MCP, scripts) are never blocked.
 * scripts/api/check-released.ts keeps the API compatible with every release from here on.
 */
export const MIN_CLIENT_VERSIONS: Partial<Record<ClientPlatform, string>> = {};
