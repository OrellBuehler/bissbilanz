import { and, asc, eq, exists, inArray, isNotNull, sql } from 'drizzle-orm';
import { alias, type PgColumn, type PgTable } from 'drizzle-orm/pg-core';
import { writeAudit, type AdminActor } from './admin/audit';
import { STALE_RUN_MS } from './claude/chat/constants';
import { getDB } from './db';
import { ApiError } from './errors';
import { mergeFoodsIn } from './food-merge';
import { unlinkUploads } from './images';
import { LOCAL_PROVIDER } from './local-auth/credentials';
import * as t from './schema';
import type { AdminUserMerge } from './validation/admin';
import { notifyWidgetChange } from './widgets/notify';

type Tx = Parameters<Parameters<ReturnType<typeof getDB>['transaction']>[0]>[0];
type OwnedTable = PgTable & { userId: PgColumn };
type Accounts = { keptId: string; goneId: string };
/** Whose row stays where both accounts have one that only one can have. */
type Sides = Accounts & { winnerId: string; loserId: string };

/** Rows that change owner as they are. */
export const MOVED_TABLES = [
	t.uploads,
	t.foods,
	t.foodLabels,
	t.recipes,
	t.recipeLabels,
	t.supplements,
	t.plannedMeals,
	t.foodEntries,
	t.shoppingItems,
	t.fastingSessions,
	t.aiTasks,
	t.claudeTaskMessages,
	t.claudeUsage,
	t.chatConversations,
	t.chatMessages,
	t.chatToolCalls,
	t.chatQueuedMessages,
	t.chatMessageLog,
	t.pushSubscriptions,
	t.passkeys
] satisfies OwnedTable[];

/** Work a server process may be doing right now; moved first, so nothing new can start. */
export const RUN_TABLES = [
	t.claudeTaskRuns,
	t.claudeTaskCorrections,
	t.chatRuns
] satisfies OwnedTable[];

/** One row per account and key (no key: one per account), so one of two has to go. */
export const KEYED_TABLES: { table: OwnedTable; key?: PgColumn }[] = [
	{ table: t.userGoals },
	{ table: t.userPreferences },
	{ table: t.dayProperties, key: t.dayProperties.date },
	{ table: t.weightEntries, key: t.weightEntries.entryDate },
	{ table: t.sleepEntries, key: t.sleepEntries.entryDate },
	{ table: t.shoppingPrefs, key: t.shoppingPrefs.key },
	{ table: t.yearRecaps, key: t.yearRecaps.year },
	{ table: t.trainingSessions, key: t.trainingSessions.id },
	{ table: t.trainingPlans, key: t.trainingPlans.id },
	{ table: t.trainingGoals, key: t.trainingGoals.id },
	{ table: t.trainingExercises, key: t.trainingExercises.id },
	{ table: t.trainingMeasurements, key: t.trainingMeasurements.id },
	{ table: t.catalogAccess, key: t.catalogAccess.datasetId },
	{ table: t.idempotencyKeys, key: t.idempotencyKeys.key }
];

/** Tables with a rule of their own below. */
export const RULED_TABLES = [
	t.favoriteMealTimeframes,
	t.customMealTypes,
	t.reminders,
	t.claudeAccess,
	t.identities,
	t.localCredentials,
	t.totpCredentials,
	t.recoveryCodes
] satisfies OwnedTable[];

/** Who did something, kept as a reference to the account that stays. */
export const REFERENCE_COLUMNS: PgColumn[] = [
	t.adminAuditLog.actorUserId,
	t.adminAuditLog.targetUserId,
	t.claudeAccess.grantedBy,
	t.appSettings.updatedBy
];

/** What goes with the account: its devices and assistants sign in again. */
export const DROPPED_TABLES = [
	t.sessions,
	t.oauthClients,
	t.oauthAuthorizations,
	t.oauthTokens,
	t.oauthAuthorizationCodes,
	t.widgetInstallations,
	t.foodEnrichmentJobs
] satisfies OwnedTable[];

const setOwner = (tx: Tx, table: OwnedTable, fromId: string, toId: string) =>
	tx
		.update(table as typeof t.foods)
		.set({ userId: toId })
		.where(eq(table.userId, fromId));

const deleteOf = (tx: Tx, table: OwnedTable, userId: string) =>
	tx.delete(table).where(eq(table.userId, userId));

const hasRows = async (tx: Tx, table: OwnedTable, userId: string) => {
	const rows = await tx
		.select({ userId: table.userId })
		.from(table as PgTable)
		.where(eq(table.userId, userId))
		.limit(1);
	return rows.length > 0;
};

async function lockAccounts(tx: Tx, { keptId, goneId }: Accounts) {
	const rows = await tx
		.select()
		.from(t.users)
		.where(inArray(t.users.id, [keptId, goneId]))
		.orderBy(asc(t.users.id))
		.for('update');
	const kept = rows.find((row) => row.id === keptId);
	const gone = rows.find((row) => row.id === goneId);
	if (!kept || !gone) throw new ApiError(404, 'Not found');
	// Only the command line grants or takes admin rights.
	if (gone.isAdmin) throw new ApiError(409, "An administrator's account cannot be deleted");
	return { kept, gone };
}

const busy = () => new ApiError(409, 'The other account is busy, try again in a minute');

/** A running job would go on writing for an account that no longer exists. */
async function moveRuns(tx: Tx, { keptId, goneId }: Accounts) {
	const running: { state: string; until: Date | null }[] = [];
	for (const table of [t.claudeTaskRuns, t.claudeTaskCorrections]) {
		const rows = await tx
			.update(table)
			.set({ userId: keptId })
			.where(eq(table.userId, goneId))
			.returning({ state: table.state, until: table.leaseExpiresAt });
		running.push(...rows);
	}
	const chats = await tx
		.update(t.chatRuns)
		.set({ userId: keptId })
		.where(eq(t.chatRuns.userId, goneId))
		.returning({ state: t.chatRuns.status, heartbeatAt: t.chatRuns.heartbeatAt });
	for (const { state, heartbeatAt } of chats) {
		running.push({
			state,
			until: heartbeatAt && new Date(heartbeatAt.getTime() + STALE_RUN_MS)
		});
	}
	const now = Date.now();
	if (running.some(({ state, until }) => state === 'running' && until && until.getTime() > now)) {
		throw busy();
	}
}

/** A day both accounts know keeps the winner's values and takes over what it lacks. */
async function fillDays(tx: Tx, { winnerId, loserId }: Sides) {
	const day = t.dayProperties;
	const other = alias(day, 'other');
	await tx
		.update(day)
		.set({
			isFastingDay: sql`${day.isFastingDay} or ${other.isFastingDay}`,
			notes: sql`coalesce(${day.notes}, ${other.notes})`,
			waterMl: sql`coalesce(${day.waterMl}, ${other.waterMl})`,
			activityCalories: sql`coalesce(${day.activityCalories}, ${other.activityCalories})`,
			activityCaloriesSource: sql`case when ${day.activityCalories} is null then ${other.activityCaloriesSource} else ${day.activityCaloriesSource} end`,
			activityNote: sql`coalesce(${day.activityNote}, ${other.activityNote})`
		})
		.from(other)
		.where(and(eq(day.userId, winnerId), eq(other.userId, loserId), eq(day.date, other.date)));
}

/** Workouts show only while the module is on, so the settings that stay keep it on. */
async function keepTrainingOn(tx: Tx, { winnerId, loserId }: Sides) {
	const other = alias(t.userPreferences, 'other');
	await tx
		.update(t.userPreferences)
		.set({ trainingEnabled: true })
		.from(other)
		.where(
			and(
				eq(t.userPreferences.userId, winnerId),
				eq(other.userId, loserId),
				eq(other.trainingEnabled, true)
			)
		);
}

/** A finished review stands still, but one of a year both accounts logged in is only half of it. */
async function reopenSharedRecaps(tx: Tx, { keptId, goneId }: Accounts) {
	const loggedBy = (userId: string) =>
		exists(
			tx
				.select({ id: t.foodEntries.id })
				.from(t.foodEntries)
				.where(
					and(
						eq(t.foodEntries.userId, userId),
						sql`${t.foodEntries.date} >= make_date(${t.yearRecaps.year}, 1, 1)`,
						sql`${t.foodEntries.date} <= make_date(${t.yearRecaps.year}, 12, 31)`
					)
				)
		);
	await tx
		.update(t.yearRecaps)
		.set({ finalizedAt: null })
		.where(and(inArray(t.yearRecaps.userId, [keptId, goneId]), loggedBy(keptId), loggedBy(goneId)));
}

async function moveKeyed(tx: Tx, { keptId, goneId, winnerId, loserId }: Sides) {
	for (const { table, key } of KEYED_TABLES) {
		if (key) {
			const taken = tx
				.select({ key })
				.from(table as PgTable)
				.where(eq(table.userId, winnerId));
			await tx.delete(table).where(and(eq(table.userId, loserId), inArray(key, taken)));
		} else if (await hasRows(tx, table, winnerId)) {
			await deleteOf(tx, table, loserId);
		}
		await setOwner(tx, table, goneId, keptId);
	}
}

/** Meal windows of one account may not overlap, so one account's set stays as a whole. */
async function moveMealTypes(tx: Tx, { keptId, goneId, winnerId, loserId }: Sides) {
	const windows = t.favoriteMealTimeframes;
	if (await hasRows(tx, windows, winnerId)) await deleteOf(tx, windows, loserId);

	const types = await tx
		.select()
		.from(t.customMealTypes)
		.where(inArray(t.customMealTypes.userId, [winnerId, loserId]))
		.orderBy(asc(t.customMealTypes.sortOrder), asc(t.customMealTypes.id));
	const kept = new Map<string, string>();
	for (const type of types) {
		if (type.userId === winnerId && !kept.has(type.name)) kept.set(type.name, type.id);
	}
	for (const type of types) {
		const same = type.userId === loserId ? kept.get(type.name) : undefined;
		if (!same) continue;
		await tx
			.update(windows)
			.set({ customMealTypeId: same })
			.where(eq(windows.customMealTypeId, type.id));
		await tx.delete(t.customMealTypes).where(eq(t.customMealTypes.id, type.id));
	}
	await setOwner(tx, t.customMealTypes, goneId, keptId);
	await setOwner(tx, windows, goneId, keptId);
}

/** The same reminder in both accounts would ring twice. */
async function moveReminders(tx: Tx, { keptId, goneId, winnerId, loserId }: Sides) {
	const rows = await tx
		.select()
		.from(t.reminders)
		.where(inArray(t.reminders.userId, [winnerId, loserId]))
		.orderBy(asc(t.reminders.id));
	const same = (row: (typeof rows)[number]) =>
		JSON.stringify([row.kind, row.mealType, row.time, [...row.weekdays].sort((a, b) => a - b)]);
	const kept = new Set(rows.filter((row) => row.userId === winnerId).map(same));
	const doubled = rows.filter((row) => row.userId === loserId && kept.has(same(row)));
	if (doubled.length > 0) {
		await tx.delete(t.reminders).where(
			inArray(
				t.reminders.id,
				doubled.map((row) => row.id)
			)
		);
	}
	await setOwner(tx, t.reminders, goneId, keptId);
}

async function moveAssistantAccess(tx: Tx, { keptId, goneId }: Accounts) {
	const rows = await tx
		.select({ userId: t.claudeAccess.userId, enabled: t.claudeAccess.enabled })
		.from(t.claudeAccess)
		.where(inArray(t.claudeAccess.userId, [keptId, goneId]))
		.orderBy(asc(t.claudeAccess.userId));
	const kept = rows.find((row) => row.userId === keptId);
	const gone = rows.find((row) => row.userId === goneId);
	if (kept && gone) {
		await deleteOf(tx, t.claudeAccess, !kept.enabled && gone.enabled ? keptId : goneId);
	}
	await setOwner(tx, t.claudeAccess, goneId, keptId);
}

/** How the account that stays signs in never changes here; it only gains ways. */
async function moveSignIn(tx: Tx, { keptId, goneId }: Accounts) {
	const [username] = await tx
		.select({ id: t.identities.id })
		.from(t.identities)
		.where(and(eq(t.identities.userId, keptId), eq(t.identities.provider, LOCAL_PROVIDER)))
		.limit(1);
	if (username) {
		await tx
			.delete(t.identities)
			.where(and(eq(t.identities.userId, goneId), eq(t.identities.provider, LOCAL_PROVIDER)));
	} else {
		await deleteOf(tx, t.localCredentials, keptId);
		await setOwner(tx, t.localCredentials, goneId, keptId);
	}
	await setOwner(tx, t.identities, goneId, keptId);

	const factors = await tx
		.select({ userId: t.totpCredentials.userId })
		.from(t.totpCredentials)
		.where(
			and(
				inArray(t.totpCredentials.userId, [keptId, goneId]),
				isNotNull(t.totpCredentials.confirmedAt)
			)
		)
		.orderBy(asc(t.totpCredentials.userId));
	if (factors.length === 1 && factors[0].userId === goneId) {
		for (const table of [t.totpCredentials, t.recoveryCodes]) {
			await deleteOf(tx, table, keptId);
			await setOwner(tx, table, goneId, keptId);
		}
	}
}

type FoodPair = { keeperId: string; sourceId: string };

const PAIRS_PER_STATEMENT = 1000;
const NOT_COMPARED = [
	'id',
	'user_id',
	'created_at',
	'updated_at',
	'server_modified_at',
	'off_checked_at'
];

/**
 * Foods that are the same in every field, such as those of a package both accounts imported.
 * There can be thousands, so they are folded in bulk; a food takes in one other at most.
 */
async function foldIdenticalFoods(tx: Tx, { winnerId, loserId }: Sides) {
	const other = alias(t.foods, 'other');
	const fields = (table: string) =>
		sql`to_jsonb(${sql.identifier(table)}) - array[${sql.join(
			NOT_COMPARED.map((column) => sql`${column}::text`),
			sql`, `
		)}]`;
	const same = await tx
		.select({ keeperId: t.foods.id, sourceId: other.id })
		.from(t.foods)
		.innerJoin(
			other,
			and(eq(other.name, t.foods.name), sql`${fields('foods')} = ${fields('other')}`)
		)
		.where(and(eq(t.foods.userId, winnerId), eq(other.userId, loserId)))
		.orderBy(asc(t.foods.id), asc(other.id));
	const taken = new Set<string>();
	const pairs = same.filter(({ keeperId, sourceId }) => {
		if (taken.has(keeperId) || taken.has(sourceId)) return false;
		taken.add(keeperId).add(sourceId);
		return true;
	});
	for (let start = 0; start < pairs.length; start += PAIRS_PER_STATEMENT) {
		const part = pairs.slice(start, start + PAIRS_PER_STATEMENT);
		const pair = sql`(values ${sql.join(
			part.map(({ keeperId, sourceId }) => sql`(${keeperId}::uuid, ${sourceId}::uuid)`),
			sql`, `
		)}) as pair (keeper_id, source_id)`;
		for (const column of [
			t.foodEntries.foodId,
			t.plannedMeals.foodId,
			t.recipeIngredients.foodId,
			t.supplementIngredients.foodId
		]) {
			await tx.execute(
				sql`update ${column.table} set ${sql.identifier(column.name)} = pair.keeper_id from ${pair} where ${column} = pair.source_id`
			);
		}
		const label = t.foodLabels;
		await tx.execute(sql`
			insert into ${label} (food_id, user_id, label, source, confidence)
			select pair.keeper_id, ${winnerId}::uuid, ${label.label}, ${label.source}, ${label.confidence}
			from ${label} join ${pair} on ${label.foodId} = pair.source_id
			on conflict (food_id, label) do nothing`);
		await tx.delete(t.foods).where(
			inArray(
				t.foods.id,
				part.map(({ sourceId }) => sourceId)
			)
		);
	}
}

/** An account has a barcode once: the loser's food gives it up before the foods move. */
async function pairBarcodes(tx: Tx, { winnerId, loserId }: Sides): Promise<FoodPair[]> {
	const other = alias(t.foods, 'other');
	const pairs = await tx
		.select({
			keeperId: t.foods.id,
			sourceId: other.id,
			keeperKind: t.foods.kind,
			sourceKind: other.kind
		})
		.from(t.foods)
		.innerJoin(other, eq(other.barcode, t.foods.barcode))
		.where(and(eq(t.foods.userId, winnerId), eq(other.userId, loserId)))
		.orderBy(asc(t.foods.barcode));
	const taken = tx
		.select({ barcode: t.foods.barcode })
		.from(t.foods)
		.where(and(eq(t.foods.userId, winnerId), isNotNull(t.foods.barcode)));
	await tx
		.update(t.foods)
		.set({ barcode: null })
		.where(and(eq(t.foods.userId, loserId), inArray(t.foods.barcode, taken)));
	return pairs.filter((pair) => pair.keeperKind === pair.sourceKind);
}

const isDeadlock = (err: unknown) => {
	const failure = err as { code?: string; cause?: { code?: string } };
	return (failure.cause?.code ?? failure.code) === '40P01';
};

/**
 * Moves everything the account `goneId` holds into `keptId` and deletes it, or changes
 * nothing. `prefer` only decides whose value counts where both have one (goals, settings,
 * the weight of a day). Every table that names a user is in one of the lists above; a test
 * fails on one that is not.
 */
export async function mergeAccounts(
	actor: AdminActor,
	keptId: string,
	{ otherId: goneId, prefer }: AdminUserMerge
): Promise<void> {
	if (keptId === goneId) throw new ApiError(400, 'Choose another account');
	const [winnerId, loserId] = prefer === 'this' ? [keptId, goneId] : [goneId, keptId];
	const sides: Sides = { keptId, goneId, winnerId, loserId };

	const pictures = await getDB()
		.transaction(async (tx) => {
			const { kept, gone } = await lockAccounts(tx, sides);
			const providers = await tx
				.selectDistinct({ provider: t.identities.provider })
				.from(t.identities)
				.where(eq(t.identities.userId, goneId))
				.orderBy(asc(t.identities.provider));
			await moveRuns(tx, sides);

			await reopenSharedRecaps(tx, sides);
			await fillDays(tx, sides);
			await keepTrainingOn(tx, sides);
			await moveKeyed(tx, sides);
			await moveMealTypes(tx, sides);
			await moveReminders(tx, sides);
			await moveAssistantAccess(tx, sides);
			await moveSignIn(tx, sides);

			await foldIdenticalFoods(tx, sides);
			const pairs = await pairBarcodes(tx, sides);
			for (const table of MOVED_TABLES) await setOwner(tx, table, goneId, keptId);
			const orphaned: (string | null)[] = [];
			for (const { keeperId, sourceId } of pairs) {
				const merged = await mergeFoodsIn(tx, keptId, { keeperId, sourceIds: [sourceId] });
				orphaned.push(...merged.orphaned);
			}

			for (const column of REFERENCE_COLUMNS) {
				const table = column.table as PgTable;
				await tx.execute(
					sql`update ${table} set ${sql.identifier(column.name)} = ${keptId} where ${column} = ${goneId}`
				);
			}
			await tx.delete(t.users).where(eq(t.users.id, goneId));
			const created = [kept.createdAt, gone.createdAt].filter((at) => at !== null);
			await tx
				.update(t.users)
				.set({
					email: kept.email ?? gone.email,
					name: kept.name ?? gone.name,
					avatarUrl: kept.avatarUrl ?? gone.avatarUrl,
					infomaniakSub: kept.infomaniakSub ?? gone.infomaniakSub,
					locale: prefer === 'this' ? (kept.locale ?? gone.locale) : (gone.locale ?? kept.locale),
					createdAt: created.length > 0 ? new Date(Math.min(...created.map(Number))) : null,
					updatedAt: new Date()
				})
				.where(eq(t.users.id, keptId));
			await writeAudit(tx, {
				actorUserId: actor.userId,
				actorLabel: actor.label,
				action: 'account.merge',
				targetUserId: keptId,
				before: { mergedId: goneId, providers: providers.map(({ provider }) => provider) },
				after: { prefer }
			});
			return orphaned;
		})
		.catch((err) => {
			// One of the two accounts was saving something at the same moment.
			throw isDeadlock(err) ? busy() : err;
		});

	notifyWidgetChange(keptId, null);
	await unlinkUploads(pictures, keptId);
}
