import { OPENROUTER_MODEL_PREFIX, isOpenRouterModelId } from './claude/model-ids';

type DatabaseEnv = Record<string, string | undefined>;

const toNumber = (value: string | undefined, fallback: number) => {
	const parsed = Number(value);
	return Number.isFinite(parsed) ? parsed : fallback;
};

// The idle timeout has to outlast the gap between two runs of the background
// sweeps (the shortest runs every 30 s). Below that every run, and the first
// requests of every app launch, open a new connection: a DNS lookup of the
// database host, a handshake and a type query before the first statement, and
// one failed lookup fails the run (BISSBILANZ-4K).
export const parseDatabaseConfig = (env: DatabaseEnv) => ({
	url: env.DATABASE_URL!,
	poolMax: toNumber(env.DATABASE_POOL_MAX, 5),
	idleTimeoutSeconds: toNumber(env.DATABASE_IDLE_TIMEOUT_SECONDS, 300),
	connectTimeoutSeconds: toNumber(env.DATABASE_CONNECT_TIMEOUT_SECONDS, 10),
	statementTimeoutMs: toNumber(env.DATABASE_STATEMENT_TIMEOUT_MS, 30_000),
	maxLifetimeSeconds: toNumber(env.DATABASE_MAX_LIFETIME_SECONDS, 1800),
	applicationName: env.DATABASE_APPLICATION_NAME ?? 'bissbilanz'
});

const REQUIRED_VARS = ['DATABASE_URL', 'SESSION_SECRET', 'PUBLIC_APP_URL'] as const;

const INFOMANIAK_VARS = [
	'INFOMANIAK_CLIENT_ID',
	'INFOMANIAK_CLIENT_SECRET',
	'INFOMANIAK_REDIRECT_URI'
] as const;

const SIGNUP_ENTRY = /^[^\s@,]*@[^\s@,]+\.[^\s@,]+$/;

/**
 * SIGNUP_ALLOWED_EMAILS: comma-separated addresses (`me@example.com`) and domains
 * (`@example.com`). Unset or blank means everyone may sign up; returns null then.
 */
export function parseSignupAllowlist(value: string | undefined): string[] | null {
	const entries = (value ?? '')
		.split(',')
		.map((entry) => entry.trim().toLowerCase())
		.filter((entry) => entry.length > 0);
	return entries.length > 0 ? entries : null;
}

type AuthEnv = Record<string, string | undefined>;

/**
 * Accounts with a username and password on this server (LOCAL_ACCOUNTS_ENABLED, off
 * unless it says true). LOCAL_SIGNUP_ENABLED decides whether people may create such an
 * account themselves; unset, they may, except on a server that limits sign-up with
 * SIGNUP_ALLOWED_EMAILS: a username proves no address, so it would get around the list.
 */
export function parseLocalAccounts(env: AuthEnv): { enabled: boolean; signup: boolean } {
	const enabled = env.LOCAL_ACCOUNTS_ENABLED?.trim().toLowerCase() === 'true';
	const signup = env.LOCAL_SIGNUP_ENABLED?.trim().toLowerCase();
	return {
		enabled,
		signup:
			enabled &&
			(signup ? signup === 'true' : parseSignupAllowlist(env.SIGNUP_ALLOWED_EMAILS) === null)
	};
}

const CLAUDE_DEFAULT_MODEL = 'claude-sonnet-5-5';
const CLAUDE_DEFAULT_GLOBAL_BUDGET_USD = 90;
const CLAUDE_DEFAULT_USER_BUDGET_USD = 10;
const CLAUDE_EFFORTS = ['low', 'medium', 'high', 'xhigh', 'max'] as const;
export type ClaudeEffort = (typeof CLAUDE_EFFORTS)[number];
const CLAUDE_DEFAULT_EFFORT: ClaudeEffort = 'medium';
const CLAUDE_DEFAULT_MAX_ITERATIONS = 20;
const CLAUDE_MAX_ITERATIONS_LIMIT = 50;
const CLAUDE_DEFAULT_MAX_WEB_SEARCHES = 8;
const CLAUDE_MAX_WEB_SEARCHES_LIMIT = 10;
const CLAUDE_DEFAULT_MAX_WEB_FETCHES = 5;
const CLAUDE_MAX_WEB_FETCHES_LIMIT = 10;

const isClaudeEffort = (value: string): value is ClaudeEffort =>
	(CLAUDE_EFFORTS as readonly string[]).includes(value);

const parseClaudeEffort = (value: string | undefined): ClaudeEffort => {
	const trimmed = value?.trim();
	return trimmed && isClaudeEffort(trimmed) ? trimmed : CLAUDE_DEFAULT_EFFORT;
};

// Unset or blank falls back to the default; anything else must be a finite number >= 0.
const parseClaudeBudget = (value: string | undefined, fallback: number): number | null => {
	if (!value) return fallback;
	const parsed = Number(value);
	return Number.isFinite(parsed) && parsed >= 0 ? parsed : null;
};

export function validateEnv(env: Record<string, string | undefined> = process.env): string[] {
	const problems: string[] = [];
	for (const key of REQUIRED_VARS) {
		if (!env[key]?.trim()) problems.push(`${key} is required`);
	}
	if (env.SESSION_SECRET && env.SESSION_SECRET.length < 32) {
		problems.push('SESSION_SECRET must be at least 32 characters');
	}
	if (env.DATABASE_URL && !/^postgres(ql)?:\/\//.test(env.DATABASE_URL)) {
		problems.push('DATABASE_URL must be a postgres:// connection string');
	}
	// Infomaniak is optional like the others, but all-or-nothing: half-configured means a broken button.
	const infomaniakSet = INFOMANIAK_VARS.filter((key) => env[key]?.trim());
	if (infomaniakSet.length > 0 && infomaniakSet.length < INFOMANIAK_VARS.length) {
		problems.push(`${INFOMANIAK_VARS.join(', ')} must be set together (or all left unset)`);
	}
	const hasGoogle = Boolean(env.GOOGLE_CLIENT_ID?.trim() && env.GOOGLE_CLIENT_SECRET?.trim());
	const hasApple = Boolean(
		env.APPLE_SERVICES_ID?.trim() &&
		env.APPLE_TEAM_ID?.trim() &&
		env.APPLE_KEY_ID?.trim() &&
		env.APPLE_PRIVATE_KEY?.trim()
	);
	for (const key of ['LOCAL_ACCOUNTS_ENABLED', 'LOCAL_SIGNUP_ENABLED']) {
		const value = env[key]?.trim();
		if (value && !/^(true|false)$/i.test(value)) problems.push(`${key} must be true or false`);
	}
	if (infomaniakSet.length === 0 && !hasGoogle && !hasApple && !parseLocalAccounts(env).enabled) {
		problems.push(
			'Configure at least one way to sign in: LOCAL_ACCOUNTS_ENABLED=true, INFOMANIAK_*, GOOGLE_* or APPLE_* (web flow)'
		);
	}
	for (const entry of parseSignupAllowlist(env.SIGNUP_ALLOWED_EMAILS) ?? []) {
		if (!SIGNUP_ENTRY.test(entry)) {
			problems.push(
				`SIGNUP_ALLOWED_EMAILS entry "${entry}" must be an address (me@example.com) or a domain (@example.com)`
			);
		}
	}
	// Optional providers are all-or-nothing: half-configured means a broken button.
	for (const provider of ['GOOGLE']) {
		const id = env[`${provider}_CLIENT_ID`]?.trim();
		const secret = env[`${provider}_CLIENT_SECRET`]?.trim();
		if (Boolean(id) !== Boolean(secret)) {
			problems.push(
				`${provider}_CLIENT_ID and ${provider}_CLIENT_SECRET must be set together (or both left unset)`
			);
		}
	}
	// Web Push is all-or-nothing too: half-configured means a toggle that fails.
	const vapidVars = ['VAPID_PUBLIC_KEY', 'VAPID_PRIVATE_KEY', 'VAPID_SUBJECT'];
	const vapidSet = vapidVars.filter((key) => env[key]?.trim());
	if (vapidSet.length > 0 && vapidSet.length < vapidVars.length) {
		problems.push(`${vapidVars.join(', ')} must be set together (or all left unset)`);
	}
	if (env.VAPID_SUBJECT?.trim() && !/^(mailto:|https:\/\/)/.test(env.VAPID_SUBJECT.trim())) {
		problems.push('VAPID_SUBJECT must be a mailto: or https:// URL');
	}
	const appleVars = ['APPLE_SERVICES_ID', 'APPLE_TEAM_ID', 'APPLE_KEY_ID', 'APPLE_PRIVATE_KEY'];
	const appleSet = appleVars.filter((key) => env[key]?.trim());
	if (appleSet.length > 0 && appleSet.length < appleVars.length) {
		problems.push(`${appleVars.join(', ')} must be set together (or all left unset)`);
	}
	// Widget push (APNs) is all-or-nothing as well; unset keeps the sender asleep.
	const apnsVars = ['APNS_KEY_ID', 'APNS_TEAM_ID', 'APNS_PRIVATE_KEY', 'APNS_BUNDLE_ID'];
	const apnsSet = apnsVars.filter((key) => env[key]?.trim());
	if (apnsSet.length > 0 && apnsSet.length < apnsVars.length) {
		problems.push(`${apnsVars.join(', ')} must be set together (or all left unset)`);
	}
	for (const key of ['APNS_KEY_ID', 'APNS_TEAM_ID']) {
		const value = env[key]?.trim();
		if (value && !/^[A-Z0-9]{10}$/.test(value)) {
			problems.push(`${key} must be the 10-character identifier from the developer account`);
		}
	}
	const apnsKey = env.APNS_PRIVATE_KEY?.trim();
	if (apnsKey && !apnsKey.includes('-----BEGIN PRIVATE KEY-----')) {
		problems.push('APNS_PRIVATE_KEY must be the contents of the .p8 key file');
	}
	const apnsBundle = env.APNS_BUNDLE_ID?.trim();
	if (apnsBundle && !/^[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)+$/.test(apnsBundle)) {
		problems.push('APNS_BUNDLE_ID must be the iOS app bundle id, such as com.example.app');
	}
	const claudeModel = env.CLAUDE_MODEL?.trim();
	if (claudeModel?.startsWith(OPENROUTER_MODEL_PREFIX)) {
		if (!isOpenRouterModelId(claudeModel)) {
			problems.push('CLAUDE_MODEL must look like openrouter:<author>/<model> (not :online)');
		}
	} else if (claudeModel && !/^claude-[a-z0-9-]+$/.test(claudeModel)) {
		problems.push('CLAUDE_MODEL must look like claude-<name>');
	}
	if (claudeModel && isOpenRouterModelId(claudeModel) && !env.OPENROUTER_API_KEY?.trim()) {
		problems.push('CLAUDE_MODEL names an OpenRouter model, so OPENROUTER_API_KEY is required');
	}
	const globalBudgetRaw = env.CLAUDE_GLOBAL_MONTHLY_BUDGET_USD?.trim();
	const globalBudget = parseClaudeBudget(globalBudgetRaw, CLAUDE_DEFAULT_GLOBAL_BUDGET_USD);
	if (globalBudget === null || globalBudget > 10_000) {
		problems.push('CLAUDE_GLOBAL_MONTHLY_BUDGET_USD must be a number between 0 and 10000');
	}
	const userBudget = parseClaudeBudget(
		env.CLAUDE_DEFAULT_USER_BUDGET_USD?.trim(),
		CLAUDE_DEFAULT_USER_BUDGET_USD
	);
	if (userBudget === null || (globalBudget !== null && userBudget > globalBudget)) {
		problems.push(
			'CLAUDE_DEFAULT_USER_BUDGET_USD must be a number between 0 and CLAUDE_GLOBAL_MONTHLY_BUDGET_USD'
		);
	}
	const claudeEffort = env.CLAUDE_EFFORT?.trim();
	if (claudeEffort && !isClaudeEffort(claudeEffort)) {
		problems.push(`CLAUDE_EFFORT must be one of ${CLAUDE_EFFORTS.join(', ')}`);
	}
	const maxIterations = env.CLAUDE_MAX_ITERATIONS?.trim();
	if (
		maxIterations &&
		!(
			/^\d+$/.test(maxIterations) &&
			Number(maxIterations) >= 1 &&
			Number(maxIterations) <= CLAUDE_MAX_ITERATIONS_LIMIT
		)
	) {
		problems.push(
			`CLAUDE_MAX_ITERATIONS must be a whole number between 1 and ${CLAUDE_MAX_ITERATIONS_LIMIT}`
		);
	}
	const maxWebSearches = env.CLAUDE_MAX_WEB_SEARCHES?.trim();
	if (
		maxWebSearches &&
		!(/^\d+$/.test(maxWebSearches) && Number(maxWebSearches) <= CLAUDE_MAX_WEB_SEARCHES_LIMIT)
	) {
		problems.push(
			`CLAUDE_MAX_WEB_SEARCHES must be a whole number between 0 and ${CLAUDE_MAX_WEB_SEARCHES_LIMIT}`
		);
	}
	const maxWebFetches = env.CLAUDE_MAX_WEB_FETCHES?.trim();
	if (
		maxWebFetches &&
		!(/^\d+$/.test(maxWebFetches) && Number(maxWebFetches) <= CLAUDE_MAX_WEB_FETCHES_LIMIT)
	) {
		problems.push(
			`CLAUDE_MAX_WEB_FETCHES must be a whole number between 0 and ${CLAUDE_MAX_WEB_FETCHES_LIMIT}`
		);
	}
	const swissFoods = env.SWISS_FOOD_DATABASE_ENABLED?.trim();
	if (swissFoods && !/^(true|false)$/i.test(swissFoods)) {
		problems.push('SWISS_FOOD_DATABASE_ENABLED must be true or false');
	}
	if (env.TEST_MODE === 'true') {
		if (env.NODE_ENV === 'production') problems.push('TEST_MODE must not be enabled in production');
		if (!env.TEST_AUTH_TOKEN?.trim())
			problems.push('TEST_AUTH_TOKEN is required when TEST_MODE is enabled');
	}
	return problems;
}

export const config = {
	database: parseDatabaseConfig(process.env),
	infomaniak: {
		clientId: process.env.INFOMANIAK_CLIENT_ID!,
		clientSecret: process.env.INFOMANIAK_CLIENT_SECRET!,
		redirectUri: process.env.INFOMANIAK_REDIRECT_URI!
	},
	// Optional providers: leaving the credentials unset keeps the provider hidden.
	google: {
		clientId: process.env.GOOGLE_CLIENT_ID,
		clientSecret: process.env.GOOGLE_CLIENT_SECRET
	},
	apple: {
		servicesId: process.env.APPLE_SERVICES_ID,
		teamId: process.env.APPLE_TEAM_ID,
		keyId: process.env.APPLE_KEY_ID,
		privateKey: process.env.APPLE_PRIVATE_KEY,
		// Native Sign in with Apple on iOS issues tokens for the app's bundle id.
		bundleId: process.env.APPLE_BUNDLE_ID
	},
	session: {
		secret: process.env.SESSION_SECRET!
	},
	app: {
		url: process.env.PUBLIC_APP_URL!,
		// Whether auth cookies get the Secure attribute. Derived from the public app
		// URL so it stays correct behind a TLS-terminating proxy.
		secureCookies: (process.env.PUBLIC_APP_URL ?? '').startsWith('https'),
		// Set at build time from the release tag (Dockerfile ARG APP_VERSION), so
		// GET /api/health can report which release is actually running.
		version: process.env.APP_VERSION ?? 'dev'
	},
	mcp: {
		enabled: process.env.MCP_ENDPOINT_ENABLED === 'true'
	},
	signup: {
		// null: anyone who signs in gets an account (the default).
		allowedEmails: parseSignupAllowlist(process.env.SIGNUP_ALLOWED_EMAILS)
	},
	localAccounts: parseLocalAccounts(process.env),
	// Web Push (optional): unset keys keep the Notifications settings section
	// hidden and the reminder dispatcher asleep.
	push: {
		publicKey: process.env.VAPID_PUBLIC_KEY?.trim(),
		privateKey: process.env.VAPID_PRIVATE_KEY?.trim(),
		subject: process.env.VAPID_SUBJECT?.trim()
	},
	// WidgetKit push updates (optional): without the key, widget installations still
	// register but nothing is sent to APNs.
	apns: {
		keyId: process.env.APNS_KEY_ID?.trim() || undefined,
		teamId: process.env.APNS_TEAM_ID?.trim() || undefined,
		privateKey: process.env.APNS_PRIVATE_KEY?.trim() || undefined,
		bundleId: process.env.APNS_BUNDLE_ID?.trim() || undefined
	},
	// Claude (optional): no API key keeps the feature off everywhere. Budgets are
	// validated at startup by validateEnv, so the fallbacks only cover unset vars.
	claude: {
		apiKey: process.env.ANTHROPIC_API_KEY?.trim() || undefined,
		model: process.env.CLAUDE_MODEL?.trim() || CLAUDE_DEFAULT_MODEL,
		effort: parseClaudeEffort(process.env.CLAUDE_EFFORT),
		maxIterations: toNumber(
			process.env.CLAUDE_MAX_ITERATIONS?.trim() || undefined,
			CLAUDE_DEFAULT_MAX_ITERATIONS
		),
		maxWebSearches: toNumber(
			process.env.CLAUDE_MAX_WEB_SEARCHES?.trim() || undefined,
			CLAUDE_DEFAULT_MAX_WEB_SEARCHES
		),
		maxWebFetches: toNumber(
			process.env.CLAUDE_MAX_WEB_FETCHES?.trim() || undefined,
			CLAUDE_DEFAULT_MAX_WEB_FETCHES
		),
		globalMonthlyBudgetUsd: toNumber(
			process.env.CLAUDE_GLOBAL_MONTHLY_BUDGET_USD?.trim() || undefined,
			CLAUDE_DEFAULT_GLOBAL_BUDGET_USD
		),
		defaultUserBudgetUsd: toNumber(
			process.env.CLAUDE_DEFAULT_USER_BUDGET_USD?.trim() || undefined,
			CLAUDE_DEFAULT_USER_BUDGET_USD
		),
		configured: !!process.env.ANTHROPIC_API_KEY?.trim()
	},
	// OpenRouter (optional): a second provider for models an admin adds in /admin.
	// Without a key those models are unavailable; the budgets above cover both.
	openrouter: {
		apiKey: process.env.OPENROUTER_API_KEY?.trim() || undefined
	},
	fdc: {
		apiKey: process.env.FDC_API_KEY?.trim() || undefined
	},
	// Swiss Food Composition Database: on unless switched off, which stops every
	// call to its API as an outage would.
	swissFoods: {
		enabled: process.env.SWISS_FOOD_DATABASE_ENABLED?.trim().toLowerCase() !== 'false'
	},
	testMode: process.env.TEST_MODE === 'true',
	testAuthToken: process.env.TEST_AUTH_TOKEN,
	testUserId: process.env.TEST_USER_ID ?? '00000000-0000-0000-0000-000000000001'
};
