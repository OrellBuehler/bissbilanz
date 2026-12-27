// Records what the TypeScript server makes of an environment, for backend/internal/config. Run from
// the repository root: backend/tools/bun.sh backend/tools/config-vectors.ts backend/internal/config/testdata/vectors.json
import { join } from 'node:path';

const envFile = join(import.meta.dirname, '../../src/lib/server/env.ts');
const base = {
	DATABASE_URL: 'postgres://u:p@h/db',
	SESSION_SECRET: 'x'.repeat(32),
	PUBLIC_APP_URL: 'https://app.test',
	LOCAL_ACCOUNTS_ENABLED: 'true'
};
const infomaniak = {
	INFOMANIAK_CLIENT_ID: 'a',
	INFOMANIAK_CLIENT_SECRET: 'b',
	INFOMANIAK_REDIRECT_URI: 'c'
};
const apple = {
	APPLE_SERVICES_ID: 'a',
	APPLE_TEAM_ID: 'b',
	APPLE_KEY_ID: 'c',
	APPLE_PRIVATE_KEY: 'd'
};
const apns = {
	APNS_KEY_ID: 'ABCDEFGHIJ',
	APNS_TEAM_ID: '0123456789',
	APNS_PRIVATE_KEY: ' -----BEGIN PRIVATE KEY-----\nx ',
	APNS_BUNDLE_ID: 'com.example.app'
};
const without = { ...base, LOCAL_ACCOUNTS_ENABLED: undefined };
const envs: Record<string, string | undefined>[] = [
	{},
	base,
	without,
	{ ...base, SESSION_SECRET: 'short' },
	{ ...base, SESSION_SECRET: '😀'.repeat(16) },
	{ ...base, SESSION_SECRET: '   ' },
	{ ...base, DATABASE_URL: 'mysql://x' },
	{ ...base, DATABASE_URL: 'postgresql://x' },
	{ ...without, ...infomaniak },
	{ ...without, INFOMANIAK_CLIENT_ID: 'a' },
	{ ...without, GOOGLE_CLIENT_ID: 'a' },
	{ ...without, GOOGLE_CLIENT_ID: 'a', GOOGLE_CLIENT_SECRET: 'b' },
	{ ...without, ...apple },
	{ ...without, ...apple, APPLE_KEY_ID: '' },
	...['TRUE', ' true ', 'yes', 'false', ''].map((v) => ({ ...base, LOCAL_ACCOUNTS_ENABLED: v })),
	...['TRUE', 'false', 'no', ' '].map((v) => ({ ...base, LOCAL_SIGNUP_ENABLED: v })),
	...['a@b.ch, @c.ch', 'x', 'a@b', ' , ', '@c.ch,b c@d.ch'].map((v) => ({
		...base,
		SIGNUP_ALLOWED_EMAILS: v
	})),
	{ ...base, SIGNUP_ALLOWED_EMAILS: '@c.ch', LOCAL_SIGNUP_ENABLED: 'true' },
	{ ...base, VAPID_PUBLIC_KEY: 'a' },
	{ ...base, VAPID_PUBLIC_KEY: ' a ', VAPID_PRIVATE_KEY: 'b', VAPID_SUBJECT: 'mailto:x' },
	{ ...base, VAPID_PUBLIC_KEY: 'a', VAPID_PRIVATE_KEY: 'b', VAPID_SUBJECT: 'http://x' },
	{ ...base, ...apns },
	{ ...base, ...apns, APNS_KEY_ID: 'abc', APNS_PRIVATE_KEY: 'x', APNS_BUNDLE_ID: 'x' },
	{ ...base, APNS_KEY_ID: 'ABCDEFGHIJ' },
	...[
		'claude-x-1',
		'gpt',
		'openrouter:a/b',
		'openrouter:a/b:free',
		'openrouter:a/b:online',
		'openrouter:a/b:x.y',
		'openrouter:a',
		`openrouter:a/${'b'.repeat(198)}`,
		`openrouter:a/${'b'.repeat(199)}`
	].flatMap((v) => [
		{ ...base, CLAUDE_MODEL: v },
		{ ...base, CLAUDE_MODEL: ` ${v} `, OPENROUTER_API_KEY: 'k', ANTHROPIC_API_KEY: ' k ' }
	]),
	...['0', '10000', '10001', '-1', 'x', '5', '1e3', ' 7.5 ', 'Infinity', '0x10'].flatMap((v) => [
		{ ...base, CLAUDE_GLOBAL_MONTHLY_BUDGET_USD: v },
		{ ...base, CLAUDE_DEFAULT_USER_BUDGET_USD: v }
	]),
	...['low', 'max', 'Low', 'x'].map((v) => ({ ...base, CLAUDE_EFFORT: v })),
	...['0', '1', '50', '51', '1.5', 'x', ' 3 ', '10', '11'].flatMap((v) => [
		{ ...base, CLAUDE_MAX_ITERATIONS: v },
		{ ...base, CLAUDE_MAX_WEB_SEARCHES: v },
		{ ...base, CLAUDE_MAX_WEB_FETCHES: v }
	]),
	...['true', 'FALSE', 'off', ''].map((v) => ({ ...base, SWISS_FOOD_DATABASE_ENABLED: v })),
	{ ...base, TEST_MODE: 'true' },
	{ ...base, TEST_MODE: 'true', NODE_ENV: 'production', TEST_AUTH_TOKEN: 't' },
	{ ...base, TEST_MODE: 'true', TEST_AUTH_TOKEN: 't', TEST_USER_ID: 'u' },
	{ ...base, TEST_MODE: 'TRUE' },
	{ ...base, MCP_ENDPOINT_ENABLED: 'true', APP_VERSION: '1.2.3', FDC_API_KEY: ' f ' },
	{ ...base, APP_VERSION: '', PUBLIC_APP_URL: 'http://localhost:4000' },
	{
		...base,
		DATABASE_POOL_MAX: '9',
		DATABASE_IDLE_TIMEOUT_SECONDS: 'x',
		DATABASE_STATEMENT_TIMEOUT_MS: '',
		DATABASE_APPLICATION_NAME: 'n'
	}
];

const read = `
const { validateEnv, config } = await import(${JSON.stringify(envFile)});
console.log(JSON.stringify({ problems: validateEnv(), config }));
`;
const vectors = await Promise.all(
	envs.map(async (env) => {
		const clean = Object.fromEntries(Object.entries(env).filter(([, v]) => v !== undefined));
		const child = Bun.spawn(['bun', '--no-env-file', '-e', read], {
			env: { PATH: process.env.PATH, HOME: process.env.HOME, ...clean } as Record<string, string>,
			cwd: '/tmp',
			stderr: 'inherit'
		});
		return { env: clean, ...JSON.parse(await new Response(child.stdout).text()) };
	})
);
await Bun.write(process.argv[2], JSON.stringify(vectors, null, 1));
