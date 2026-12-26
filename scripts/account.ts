#!/usr/bin/env bun
import { drizzle } from 'drizzle-orm/postgres-js';
import postgres from 'postgres';
import * as schema from '../src/lib/server/schema';
import {
	createAccountFor,
	removeSecondFactor,
	resetPassword
} from '../src/lib/server/local-auth/recovery';

const databaseUrl = process.env.DATABASE_URL;
if (!databaseUrl) {
	console.error('DATABASE_URL environment variable is required');
	process.exit(1);
}
const client = postgres(databaseUrl, { max: 1 });
const db = drizzle(client, { schema });

const REFUSALS: Record<string, string> = {
	username_taken: 'That username is taken',
	username_invalid:
		'A username has 3 to 64 letters, digits or . _ - + @ and starts with a letter or digit'
};

const CHANGE_IT = 'Change it after signing in, under Settings › Security.';

const commands: Record<string, { usage: string; run: (name: string) => Promise<string> }> = {
	create: {
		usage: 'create <username>',
		run: async (username) => {
			const { user, password } = await createAccountFor(db, username);
			return `Created ${user.name}. Password: ${password}\n${CHANGE_IT}`;
		}
	},
	'reset-password': {
		usage: 'reset-password <username|email|id>',
		run: async (name) => {
			const { username, password } = await resetPassword(db, name);
			return `New password for ${username}: ${password}\nEvery browser and app of this account is signed out. ${CHANGE_IT}`;
		}
	},
	'disable-2fa': {
		usage: 'disable-2fa <username|email|id>',
		run: async (name) => {
			const { user, removed } = await removeSecondFactor(db, name);
			const label = user.email ?? user.name ?? user.id;
			return removed
				? `Two-factor sign-in is off for ${label}`
				: `${label} has no two-factor sign-in`;
		}
	}
};

const [name, argument] = process.argv.slice(2);
let exitCode = 0;
try {
	const command = commands[name ?? ''];
	if (!command || !argument) {
		const usage = Object.values(commands).map((c) => `  account ${c.usage}`);
		throw new Error(`Usage:\n${usage.join('\n')}`);
	}
	console.log(await command.run(argument));
} catch (e) {
	const message = e instanceof Error ? e.message : String(e);
	console.error(REFUSALS[message] ?? message);
	exitCode = 1;
}
await client.end();
process.exit(exitCode);
