import { eq } from 'drizzle-orm';
import { ApiError } from '../errors';
import { aiModels, claudeAccess, users } from '../schema';
import { emitClaudeAccessChanged } from '../claude/events';
import { resolveModel, resolveTaskModel } from '../claude/models';
import { providerOf } from '../claude/providers';
import { effectiveUserBudgetUsd } from '../claude/usage';
import { requireAdmin } from './guard';
import { writeAudit, type AdminActor, type AdminDb, type AdminTx } from './audit';

export type ClaudeAccessPatch = {
	enabled?: boolean;
	monthlyBudgetUsd?: number | null;
	note?: string | null;
	model?: string | null;
	taskModel?: string | null;
};

export type ClaudeAccessView = {
	enabled: boolean;
	monthlyBudgetUsd: number | null;
	effectiveBudgetUsd: number;
	note: string | null;
	model: string | null;
	effectiveModel: string;
	taskModel: string | null;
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
	taskModel: string | null;
}) => ({
	enabled: row.enabled,
	monthlyBudgetUsd: row.monthlyBudgetUsd,
	note: row.note,
	model: row.model,
	...(row.taskModel === null ? {} : { taskModel: row.taskModel })
});

/** An OpenRouter model must be in the catalog and enabled; the row stays locked until commit, so it cannot be deleted meanwhile. */
async function assertAssignable(tx: AdminTx, id: string | null | undefined) {
	if (!id || providerOf(id) !== 'openrouter') return;
	const [row] = await tx
		.select({ enabled: aiModels.enabled })
		.from(aiModels)
		.where(eq(aiModels.id, id))
		.for('share');
	if (!row?.enabled) throw new ApiError(400, 'Unknown model');
}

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

		const before = snapshot(current);
		const after = {
			enabled: patch.enabled ?? current.enabled,
			monthlyBudgetUsd:
				patch.monthlyBudgetUsd === undefined ? current.monthlyBudgetUsd : patch.monthlyBudgetUsd,
			note: patch.note === undefined ? current.note : patch.note?.trim() || null,
			model: patch.model === undefined ? current.model : patch.model,
			taskModel: patch.taskModel === undefined ? current.taskModel : patch.taskModel
		};

		if (
			before.enabled === after.enabled &&
			before.monthlyBudgetUsd === after.monthlyBudgetUsd &&
			before.note === after.note &&
			before.model === after.model &&
			current.taskModel === after.taskModel
		) {
			return { row: current, changed: false };
		}
		if (patch.model !== undefined && patch.model !== current.model) {
			await assertAssignable(tx, patch.model);
		}
		if (patch.taskModel !== undefined && patch.taskModel !== current.taskModel) {
			await assertAssignable(tx, patch.taskModel);
		}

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
	return toView(row);
}

async function toView(row: typeof claudeAccess.$inferSelect): Promise<ClaudeAccessView> {
	return {
		enabled: row.enabled,
		monthlyBudgetUsd: row.monthlyBudgetUsd,
		effectiveBudgetUsd: effectiveUserBudgetUsd(row),
		note: row.note,
		model: row.model,
		effectiveModel: await resolveModel(row.model),
		taskModel: row.taskModel,
		effectiveTaskModel: await resolveTaskModel(row),
		grantedAt: row.grantedAt ? row.grantedAt.toISOString() : null,
		updatedAt: row.updatedAt.toISOString()
	};
}
