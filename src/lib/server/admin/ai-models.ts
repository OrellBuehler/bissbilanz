import { arrayContains, asc, count, eq, or, sql } from 'drizzle-orm';
import { ApiError } from '../errors';
import { aiModels, claudeAccess, type AiModel } from '../schema';
import { invalidateModelCatalog } from '../claude/catalog';
import { getDefaultModels } from '../claude/default-models';
import {
	MIN_CONTEXT_TOKENS,
	fetchOpenRouterModel,
	toModelInfo,
	type OpenRouterModelInfo
} from '../claude/openrouter-models';
import { isOpenRouterConfigured, openRouterModelId } from '../claude/providers';
import { writeAudit, type AdminActor, type AdminDb, type AdminDbOrTx } from './audit';

export type AdminAiModelView = {
	id: string;
	provider: string;
	providerModel: string;
	label: string;
	inputUsdPerMtok: number;
	outputUsdPerMtok: number;
	cacheReadUsdPerMtok: number;
	cacheWriteUsdPerMtok: number;
	longPrompt: {
		aboveTokens: number;
		inputUsdPerMtok: number;
		outputUsdPerMtok: number;
		cacheReadUsdPerMtok: number;
		cacheWriteUsdPerMtok: number;
	} | null;
	contextLength: number;
	maxOutputTokens: number | null;
	supportsTools: boolean;
	supportsImages: boolean;
	supportsReasoning: boolean;
	enabled: boolean;
	pricesOverridden: boolean;
	usedBy: number;
	isDefault: boolean;
	pricesUpdatedAt: string;
	createdAt: string;
	updatedAt: string;
};

export type AiModelPatch = {
	enabled?: boolean;
	label?: string;
	inputUsdPerMtok?: number;
	outputUsdPerMtok?: number;
	cacheReadUsdPerMtok?: number;
	cacheWriteUsdPerMtok?: number;
};

const PRICE_FIELDS = [
	'inputUsdPerMtok',
	'outputUsdPerMtok',
	'cacheReadUsdPerMtok',
	'cacheWriteUsdPerMtok'
] as const;

const auditSnapshot = (row: AiModel) => ({
	id: row.id,
	label: row.label,
	enabled: row.enabled,
	inputUsdPerMtok: row.inputUsdPerMtok,
	outputUsdPerMtok: row.outputUsdPerMtok,
	cacheReadUsdPerMtok: row.cacheReadUsdPerMtok,
	cacheWriteUsdPerMtok: row.cacheWriteUsdPerMtok,
	pricesOverridden: row.pricesOverridden
});

type ModelUse = { usedBy: number; isDefault: boolean };

function toView(row: AiModel, { usedBy, isDefault }: ModelUse): AdminAiModelView {
	return {
		id: row.id,
		provider: row.provider,
		providerModel: row.providerModel,
		label: row.label,
		inputUsdPerMtok: row.inputUsdPerMtok,
		outputUsdPerMtok: row.outputUsdPerMtok,
		cacheReadUsdPerMtok: row.cacheReadUsdPerMtok,
		cacheWriteUsdPerMtok: row.cacheWriteUsdPerMtok,
		longPrompt:
			row.longPromptAboveTokens != null &&
			row.longInputUsdPerMtok != null &&
			row.longOutputUsdPerMtok != null &&
			row.longCacheReadUsdPerMtok != null &&
			row.longCacheWriteUsdPerMtok != null
				? {
						aboveTokens: row.longPromptAboveTokens,
						inputUsdPerMtok: row.longInputUsdPerMtok,
						outputUsdPerMtok: row.longOutputUsdPerMtok,
						cacheReadUsdPerMtok: row.longCacheReadUsdPerMtok,
						cacheWriteUsdPerMtok: row.longCacheWriteUsdPerMtok
					}
				: null,
		contextLength: row.contextLength,
		maxOutputTokens: row.maxOutputTokens,
		supportsTools: row.supportsTools,
		supportsImages: row.supportsImages,
		supportsReasoning: row.supportsReasoning,
		enabled: row.enabled,
		pricesOverridden: row.pricesOverridden,
		usedBy,
		isDefault,
		pricesUpdatedAt: row.pricesUpdatedAt.toISOString(),
		createdAt: row.createdAt.toISOString(),
		updatedAt: row.updatedAt.toISOString()
	};
}

const referencing = (id: string) =>
	or(
		eq(claudeAccess.model, id),
		eq(claudeAccess.taskModel, id),
		arrayContains(claudeAccess.fallbackModels, [id]),
		arrayContains(claudeAccess.taskFallbackModels, [id])
	);

async function modelUse(db: AdminDbOrTx, id: string): Promise<ModelUse> {
	const [row] = await db.select({ count: count() }).from(claudeAccess).where(referencing(id));
	return {
		usedBy: Number(row?.count ?? 0),
		isDefault: (await getDefaultModels(db)).includes(id)
	};
}

const IN_DEFAULT_LIST = 'This model is in the default list';

export async function listAiModels(db: AdminDb) {
	const [rows, uses, defaults] = await Promise.all([
		db.select().from(aiModels).orderBy(asc(aiModels.provider), asc(aiModels.label)),
		db.execute<{ model: string; count: string }>(sql`
			SELECT model, count(*) AS count FROM (
				SELECT ${claudeAccess.id} AS id, ${claudeAccess.model} AS model FROM ${claudeAccess} WHERE ${claudeAccess.model} IS NOT NULL
				UNION
				SELECT ${claudeAccess.id} AS id, ${claudeAccess.taskModel} AS model FROM ${claudeAccess} WHERE ${claudeAccess.taskModel} IS NOT NULL
				UNION
				SELECT ${claudeAccess.id} AS id, unnest(${claudeAccess.fallbackModels} || ${claudeAccess.taskFallbackModels}) AS model FROM ${claudeAccess}
			) refs GROUP BY model
		`),
		getDefaultModels(db)
	]);
	const usedBy = new Map([...uses].map((row) => [row.model, Number(row.count)]));
	return {
		models: rows.map((row) =>
			toView(row, { usedBy: usedBy.get(row.id) ?? 0, isDefault: defaults.includes(row.id) })
		),
		openRouterConfigured: isOpenRouterConfigured(),
		minContextTokens: MIN_CONTEXT_TOKENS
	};
}

const infoColumns = (info: OpenRouterModelInfo) => ({
	label: info.label,
	inputUsdPerMtok: info.inputUsdPerMtok,
	outputUsdPerMtok: info.outputUsdPerMtok,
	cacheReadUsdPerMtok: info.cacheReadUsdPerMtok,
	cacheWriteUsdPerMtok: info.cacheWriteUsdPerMtok,
	longPromptAboveTokens: info.longPrompt?.aboveTokens ?? null,
	longInputUsdPerMtok: info.longPrompt?.inputUsdPerMtok ?? null,
	longOutputUsdPerMtok: info.longPrompt?.outputUsdPerMtok ?? null,
	longCacheReadUsdPerMtok: info.longPrompt?.cacheReadUsdPerMtok ?? null,
	longCacheWriteUsdPerMtok: info.longPrompt?.cacheWriteUsdPerMtok ?? null,
	contextLength: info.contextLength,
	maxOutputTokens: info.maxOutputTokens,
	supportsTools: info.supportsTools,
	supportsImages: info.supportsImages,
	supportsReasoning: info.supportsReasoning
});

/** Adds an OpenRouter model by slug with the label, prices and capabilities OpenRouter lists. */
export async function addOpenRouterModel(
	db: AdminDb,
	actor: AdminActor,
	slug: string,
	fetcher?: typeof fetch
): Promise<AdminAiModelView> {
	const record = await fetchOpenRouterModel(slug, fetcher);
	const info = toModelInfo(record);
	const id = openRouterModelId(record.id);
	const row = await db.transaction(async (tx) => {
		const [created] = await tx
			.insert(aiModels)
			.values({
				id,
				provider: 'openrouter',
				providerModel: record.id,
				...infoColumns(info),
				enabled: true
			})
			.onConflictDoNothing()
			.returning();
		if (!created) throw new ApiError(409, 'This model is already in the catalog');
		await writeAudit(tx, {
			actorUserId: actor.userId,
			actorLabel: actor.label,
			action: 'ai_model.create',
			targetUserId: null,
			before: null,
			after: auditSnapshot(created)
		});
		return created;
	});
	invalidateModelCatalog();
	return toView(row, { usedBy: 0, isDefault: false });
}

async function lockModel(tx: AdminDbOrTx, id: string): Promise<AiModel> {
	const [row] = await tx.select().from(aiModels).where(eq(aiModels.id, id)).for('update');
	if (!row) throw new ApiError(404, 'Model not found');
	return row;
}

/** Enables, disables, renames or reprices a model; typed prices stay until the next refresh. */
export async function updateAiModel(
	db: AdminDb,
	actor: AdminActor,
	id: string,
	patch: AiModelPatch
): Promise<AdminAiModelView> {
	const { row, use, changed } = await db.transaction(async (tx) => {
		const current = await lockModel(tx, id);
		const repriced = PRICE_FIELDS.some(
			(field) => patch[field] !== undefined && patch[field] !== current[field]
		);
		const next = {
			enabled: patch.enabled ?? current.enabled,
			label: patch.label?.trim() || current.label,
			inputUsdPerMtok: patch.inputUsdPerMtok ?? current.inputUsdPerMtok,
			outputUsdPerMtok: patch.outputUsdPerMtok ?? current.outputUsdPerMtok,
			cacheReadUsdPerMtok: patch.cacheReadUsdPerMtok ?? current.cacheReadUsdPerMtok,
			cacheWriteUsdPerMtok: patch.cacheWriteUsdPerMtok ?? current.cacheWriteUsdPerMtok
		};
		const use = await modelUse(tx, id);
		if (!next.enabled && current.enabled && use.isDefault) {
			throw new ApiError(409, IN_DEFAULT_LIST);
		}
		if (!repriced && next.enabled === current.enabled && next.label === current.label) {
			return { row: current, use, changed: false };
		}
		const [updated] = await tx
			.update(aiModels)
			.set({
				...next,
				...(repriced ? { pricesOverridden: true, pricesUpdatedAt: new Date() } : {}),
				updatedAt: new Date()
			})
			.where(eq(aiModels.id, id))
			.returning();
		await writeAudit(tx, {
			actorUserId: actor.userId,
			actorLabel: actor.label,
			action: 'ai_model.update',
			targetUserId: null,
			before: auditSnapshot(current),
			after: auditSnapshot(updated!)
		});
		return { row: updated!, use, changed: true };
	});
	if (changed) invalidateModelCatalog();
	return toView(row, use);
}

/** Reloads label, prices and capabilities from OpenRouter; refused when the model no longer qualifies. */
export async function refreshAiModel(
	db: AdminDb,
	actor: AdminActor,
	id: string,
	fetcher?: typeof fetch
): Promise<AdminAiModelView> {
	const [existing] = await db.select().from(aiModels).where(eq(aiModels.id, id));
	if (!existing) throw new ApiError(404, 'Model not found');
	let info: OpenRouterModelInfo;
	try {
		info = toModelInfo(await fetchOpenRouterModel(existing.providerModel, fetcher));
	} catch (error) {
		if (error instanceof ApiError && error.status === 400) {
			throw new ApiError(409, `${error.message}; the stored model was left unchanged`);
		}
		throw error;
	}
	const { row, use } = await db.transaction(async (tx) => {
		const current = await lockModel(tx, id);
		const [updated] = await tx
			.update(aiModels)
			.set({
				...infoColumns(info),
				pricesOverridden: false,
				pricesUpdatedAt: new Date(),
				updatedAt: new Date()
			})
			.where(eq(aiModels.id, id))
			.returning();
		await writeAudit(tx, {
			actorUserId: actor.userId,
			actorLabel: actor.label,
			action: 'ai_model.update',
			targetUserId: null,
			before: auditSnapshot(current),
			after: auditSnapshot(updated!)
		});
		return { row: updated!, use: await modelUse(tx, id) };
	});
	invalidateModelCatalog();
	return toView(row, use);
}

/** Deletes a model nobody uses, as a first choice or a fallback; the default list counts as a use. */
export async function deleteAiModel(db: AdminDb, actor: AdminActor, id: string): Promise<void> {
	await db.transaction(async (tx) => {
		const current = await lockModel(tx, id);
		if ((await getDefaultModels(tx)).includes(id)) throw new ApiError(409, IN_DEFAULT_LIST);
		const users = await tx
			.select({ id: claudeAccess.id })
			.from(claudeAccess)
			.where(referencing(id))
			.for('update');
		if (users.length > 0) {
			throw new ApiError(409, `${users.length} user(s) still use this model`);
		}
		await tx.delete(aiModels).where(eq(aiModels.id, id));
		await writeAudit(tx, {
			actorUserId: actor.userId,
			actorLabel: actor.label,
			action: 'ai_model.delete',
			targetUserId: null,
			before: auditSnapshot(current),
			after: null
		});
	});
	invalidateModelCatalog();
}
