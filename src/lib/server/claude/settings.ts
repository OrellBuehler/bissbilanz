import { eq, sql } from 'drizzle-orm';
import { appSettings } from '../schema';
import { writeAudit, type AdminActor, type AdminDb, type AdminDbOrTx } from '../admin/audit';
import { CHAT_OUTPUT_TOKENS } from './chat/constants';

const CLAUDE_ENABLED_KEY = 'claude_enabled';
const CHAT_MAX_OUTPUT_TOKENS_KEY = 'chat_max_output_tokens';

const enabledSql = sql<boolean>`${appSettings.value} = 'true'::jsonb`;

export async function getClaudeEnabled(db: AdminDbOrTx): Promise<boolean> {
	const [row] = await db
		.select({ enabled: enabledSql })
		.from(appSettings)
		.where(eq(appSettings.key, CLAUDE_ENABLED_KEY));
	return row?.enabled === true;
}

export async function setClaudeEnabled(
	db: AdminDb,
	actor: AdminActor,
	enabled: boolean
): Promise<{ changed: boolean }> {
	return db.transaction(async (tx) => {
		// A missing row means off, so seeding it as false changes nothing; it only gives FOR UPDATE a row to lock.
		await tx
			.insert(appSettings)
			.values({ key: CLAUDE_ENABLED_KEY, value: false })
			.onConflictDoNothing();
		const [current] = await tx
			.select({ enabled: enabledSql })
			.from(appSettings)
			.where(eq(appSettings.key, CLAUDE_ENABLED_KEY))
			.for('update');
		const before = current?.enabled === true;
		if (before === enabled) return { changed: false };

		await tx
			.update(appSettings)
			.set({ value: enabled, updatedBy: actor.userId, updatedAt: sql`now()` })
			.where(eq(appSettings.key, CLAUDE_ENABLED_KEY));
		await writeAudit(tx, {
			actorUserId: actor.userId,
			actorLabel: actor.label,
			action: 'settings.claude_enabled',
			targetUserId: null,
			before: { enabled: before },
			after: { enabled }
		});
		return { changed: true };
	});
}

const toChatMaxOutputTokens = (value: unknown): number =>
	Number.isInteger(value) &&
	(value as number) >= CHAT_OUTPUT_TOKENS.min &&
	(value as number) <= CHAT_OUTPUT_TOKENS.max
		? (value as number)
		: CHAT_OUTPUT_TOKENS.default;

/** The longest answer of the chat in output tokens; the default until an admin chose one. */
export async function getChatMaxOutputTokens(db: AdminDbOrTx): Promise<number> {
	const [row] = await db
		.select({ value: appSettings.value })
		.from(appSettings)
		.where(eq(appSettings.key, CHAT_MAX_OUTPUT_TOKENS_KEY));
	return toChatMaxOutputTokens(row?.value);
}

export async function setChatMaxOutputTokens(
	db: AdminDb,
	actor: AdminActor,
	tokens: number
): Promise<void> {
	await db.transaction(async (tx) => {
		// 0 reads as the default, so seeding it changes nothing; it only gives FOR UPDATE a row to lock.
		await tx
			.insert(appSettings)
			.values({ key: CHAT_MAX_OUTPUT_TOKENS_KEY, value: 0 })
			.onConflictDoNothing();
		const [current] = await tx
			.select({ value: appSettings.value })
			.from(appSettings)
			.where(eq(appSettings.key, CHAT_MAX_OUTPUT_TOKENS_KEY))
			.for('update');
		if (current?.value === tokens) return;

		await tx
			.update(appSettings)
			.set({ value: tokens, updatedBy: actor.userId, updatedAt: sql`now()` })
			.where(eq(appSettings.key, CHAT_MAX_OUTPUT_TOKENS_KEY));
		await writeAudit(tx, {
			actorUserId: actor.userId,
			actorLabel: actor.label,
			action: 'settings.claude_models',
			targetUserId: null,
			before: { chatMaxOutputTokens: toChatMaxOutputTokens(current?.value) },
			after: { chatMaxOutputTokens: tokens }
		});
	});
}
