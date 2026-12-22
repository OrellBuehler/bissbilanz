import { eq } from 'drizzle-orm';
import { ApiError } from '../errors';
import { claudeAccess, users } from '../schema';
import { emitClaudeAccessChanged } from '../claude/events';
import { leadingModel, loadModelList } from '../claude/models';
import { effectiveUserBudgetUsd } from '../claude/usage';
import { assertAssignable } from './assignable';
import { requireAdmin } from './guard';
import { writeAudit, type AdminActor, type AdminDb } from './audit';

export type ClaudeAccessPatch = {
	enabled?: boolean;
	monthlyBudgetUsd?: number | null;
	note?: string | null;
	model?: string | null;
	fallbackModels?: string[];
	taskModel?: string | null;
	taskFallbackModels?: string[];
};

export type ClaudeAccessView = {
	enabled: boolean;
	monthlyBudgetUsd: number | null;
	effectiveBudgetUsd: number;
	note: string | null;
	model: string | null;
	fallbackModels: string[];
	effectiveModel: string;
	taskModel: string | null;
	taskFallbackModels: string[];
	effectiveTaskModel: string;
	grantedAt: string | null;
	updatedAt: string;
};

export function requireAdminActor(locals: App.Locals): AdminActor {
	const userId = requireAdmin(locals);
	return { userId, label: locals.user?.email ?? userId };
}

const snapshot = (row: {
	enabled: boolean;
	monthlyBudgetUsd: number | null;
	note: string | null;
	model: string | null;
	fallbackModels: string[];
	taskModel: string | null;
	taskFallbackModels: string[];
}) => ({
	enabled: row.enabled,
	monthlyBudgetUsd: row.monthlyBudgetUsd,
	note: row.note,
	model: row.model,
	...(row.fallbackModels.length === 0 ? {} : { fallbackModels: row.fallbackModels }),
	...(row.taskModel === null ? {} : { taskModel: row.taskModel }),
	...(row.taskFallbackModels.length === 0 ? {} : { taskFallbackModels: row.taskFallbackModels })
});

type ModelList = { first: string | null; fallbacks: string[] };

/** The list after a patch: without a first model there are no fallbacks, and no model is listed twice. */
function patchedList(
	current: ModelList,
	first: string | null | undefined,
	fallbacks: string[] | undefined
): ModelList {
	const next = first === undefined ? current.first : first;
	if (next === null) {
		if (fallbacks?.length) throw new ApiError(400, 'Fallback models need a first model');
		return { first: null, fallbacks: [] };
	}
	const rest = new Set(fallbacks ?? current.fallbacks);
	rest.delete(next);
	return { first: next, fallbacks: [...rest] };
}

const listed = ({ first, fallbacks }: ModelList): string[] =>
	first ? [first, ...fallbacks] : fallbacks;

const sameList = (a: ModelList, b: ModelList): boolean =>
	JSON.stringify(listed(a)) === JSON.stringify(listed(b));

export async function updateClaudeAccess(
	db: AdminDb,
	actor: AdminActor,
	userId: string,
	patch: ClaudeAccessPatch
): Promise<ClaudeAccessView> {
	const { row, changed } = await db.transaction(async (tx) => {
		const [target] = await tx.select({ id: users.id }).from(users).where(eq(users.id, userId));
		if (!target) throw new ApiError(404, 'Not found');

		// A missing row means access off, so seeding it changes nothing; it only gives FOR UPDATE a row to lock.
		await tx.insert(claudeAccess).values({ userId }).onConflictDoNothing();
		const [current] = await tx
			.select()
			.from(claudeAccess)
			.where(eq(claudeAccess.userId, userId))
			.for('update');

		const chat = { first: current.model, fallbacks: current.fallbackModels };
		const task = { first: current.taskModel, fallbacks: current.taskFallbackModels };
		const nextChat = patchedList(chat, patch.model, patch.fallbackModels);
		const nextTask = patchedList(task, patch.taskModel, patch.taskFallbackModels);

		const before = snapshot(current);
		const after = {
			enabled: patch.enabled ?? current.enabled,
			monthlyBudgetUsd:
				patch.monthlyBudgetUsd === undefined ? current.monthlyBudgetUsd : patch.monthlyBudgetUsd,
			note: patch.note === undefined ? current.note : patch.note?.trim() || null,
			model: nextChat.first,
			fallbackModels: nextChat.fallbacks,
			taskModel: nextTask.first,
			taskFallbackModels: nextTask.fallbacks
		};

		if (
			before.enabled === after.enabled &&
			before.monthlyBudgetUsd === after.monthlyBudgetUsd &&
			before.note === after.note &&
			sameList(chat, nextChat) &&
			sameList(task, nextTask)
		) {
			return { row: current, changed: false };
		}
		// What the user already has stays valid: a disabled model must not block saving the rest.
		const known = new Set([...listed(chat), ...listed(task)]);
		await assertAssignable(
			tx,
			[...new Set([...listed(nextChat), ...listed(nextTask)])].filter((id) => !known.has(id))
		);

		const granting = !before.enabled && after.enabled;
		const [updated] = await tx
			.update(claudeAccess)
			.set({
				...after,
				...(granting ? { grantedBy: actor.userId, grantedAt: new Date() } : {}),
				updatedAt: new Date()
			})
			.where(eq(claudeAccess.userId, userId))
			.returning();

		await writeAudit(tx, {
			actorUserId: actor.userId,
			actorLabel: actor.label,
			action: granting
				? 'claude_access.grant'
				: before.enabled && !after.enabled
					? 'claude_access.revoke'
					: 'claude_access.update',
			targetUserId: userId,
			before,
			after: snapshot(after)
		});

		return { row: updated!, changed: true };
	});

	if (changed) emitClaudeAccessChanged({ userId });
	return toView(db, row);
}

async function toView(
	db: AdminDb,
	row: typeof claudeAccess.$inferSelect
): Promise<ClaudeAccessView> {
	return {
		enabled: row.enabled,
		monthlyBudgetUsd: row.monthlyBudgetUsd,
		effectiveBudgetUsd: effectiveUserBudgetUsd(row),
		note: row.note,
		model: row.model,
		fallbackModels: row.fallbackModels,
		effectiveModel: leadingModel(await loadModelList(db, row, 'chat')),
		taskModel: row.taskModel,
		taskFallbackModels: row.taskFallbackModels,
		effectiveTaskModel: leadingModel(await loadModelList(db, row, 'task')),
		grantedAt: row.grantedAt ? row.grantedAt.toISOString() : null,
		updatedAt: row.updatedAt.toISOString()
	};
}
