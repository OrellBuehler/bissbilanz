import { eq, sql } from 'drizzle-orm';
import { writeAudit, type AdminActor, type AdminDb, type AdminDbOrTx } from '../admin/audit';
import { assertAssignable } from '../admin/assignable';
import { appSettings } from '../schema';
import { claudeConfig } from './config';

const DEFAULT_MODELS_KEY = 'claude_default_models';

const parseModels = (value: unknown): string[] =>
	Array.isArray(value) ? value.filter((id): id is string => typeof id === 'string' && !!id) : [];

const fromSetting = (value: unknown): string[] => {
	const models = parseModels(value);
	return models.length > 0 ? models : [claudeConfig().model];
};

/** The models of users without a list of their own, in order: the admin's list, else CLAUDE_MODEL. */
export async function getDefaultModels(db: AdminDbOrTx): Promise<string[]> {
	const [row] = await db
		.select({ value: appSettings.value })
		.from(appSettings)
		.where(eq(appSettings.key, DEFAULT_MODELS_KEY));
	return fromSetting(row?.value);
}

export async function setDefaultModels(
	db: AdminDb,
	actor: AdminActor,
	models: string[]
): Promise<{ changed: boolean }> {
	const next = [...new Set(models)];
	return db.transaction(async (tx) => {
		// An empty list reads as CLAUDE_MODEL, so seeding it changes nothing; it only gives FOR UPDATE a row to lock.
		await tx
			.insert(appSettings)
			.values({ key: DEFAULT_MODELS_KEY, value: [] })
			.onConflictDoNothing();
		const [current] = await tx
			.select({ value: appSettings.value })
			.from(appSettings)
			.where(eq(appSettings.key, DEFAULT_MODELS_KEY))
			.for('update');
		const stored = parseModels(current?.value);
		if (JSON.stringify(stored) === JSON.stringify(next)) return { changed: false };
		await assertAssignable(
			tx,
			next.filter((id) => !stored.includes(id))
		);
		await tx
			.update(appSettings)
			.set({ value: next, updatedBy: actor.userId, updatedAt: sql`now()` })
			.where(eq(appSettings.key, DEFAULT_MODELS_KEY));
		await writeAudit(tx, {
			actorUserId: actor.userId,
			actorLabel: actor.label,
			action: 'settings.claude_models',
			targetUserId: null,
			before: { models: fromSetting(stored) },
			after: { models: next }
		});
		return { changed: true };
	});
}
