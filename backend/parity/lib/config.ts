import { resolve } from 'node:path';

export const ROOT = resolve(import.meta.dirname, '../../..');
export const ADMIN_URL =
	process.env.PARITY_DATABASE_URL ?? 'postgres://parity:parity@localhost:55432/parity';
export const WORK_DIR = process.env.PARITY_WORK_DIR ?? resolve(ROOT, 'backend/.parity');

export type Side = 'ts' | 'go';
export const SIDES: Side[] = ['ts', 'go'];

/** Environment both servers get; a scenario's profile adds to it. */
export const BASE_ENV: Record<string, string> = {
	NODE_ENV: 'test',
	TZ: 'UTC',
	HOST: '127.0.0.1',
	SESSION_SECRET: 'parity-session-secret-0123456789abcdef',
	LOCAL_ACCOUNTS_ENABLED: 'true',
	MCP_ENDPOINT_ENABLED: 'true',
	TEST_MODE: 'true',
	TEST_AUTH_TOKEN: 'parity-test-token',
	BODY_SIZE_LIMIT: '250M',
	CONNECTION_IDLE_TIMEOUT: '255',
	APP_VERSION: '9.9.9'
};

/** The address both servers believe they have, so every absolute URL matches. */
export const PUBLIC_ORIGIN = 'http://parity.test';

/** The route a handler's file answers, such as `/api/foods/[id]`. */
export const routeOf = (file: string) => /\/src\/routes(\/.*)\/\+server\.ts$/.exec(file)?.[1];
