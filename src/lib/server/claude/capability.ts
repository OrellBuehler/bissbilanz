import * as Sentry from '@sentry/sveltekit';
import { eq } from 'drizzle-orm';
import type { AdminDbOrTx } from '../admin/audit';
import { getDB } from '../db';
import { claudeAccess, userPreferences } from '../schema';
import { serverToolAllowanceOf } from './call';
import { claudeConfig } from './config';
import { TASK_MAX_TOKENS } from './constants';
import { ClaudeGateError, ClaudeProcessorChangedError, type ClaudeGateCode } from './errors';
import {
	leadingModel,
	loadModelList,
	taskServerTools,
	usableModels,
	type ModelChoice,
	type ModelFeature
} from './models';
import { maxCallCostUsd } from './pricing';
import { isOpenRouterConfigured, providerOf, type ModelProvider } from './providers';
import { getClaudeEnabled } from './settings';
import { effectiveUserBudgetUsd, getMonthSpend } from './usage';

export const FIRST_CALL_INPUT_TOKENS = 33_000;

const round2 = (value: number) => Math.round(value * 100) / 100;

/** The minimum cost of one call, priced with the model of its feature (the task model unless it says chat). */
export type GateMinimum = ((model: string) => number) & { feature?: ModelFeature };

export const minTaskCallUsd: GateMinimum = (model: string) =>
	maxCallCostUsd(
		model,
		FIRST_CALL_INPUT_TOKENS,
		TASK_MAX_TOKENS,
		serverToolAllowanceOf(taskServerTools(model))
	);

export type ClaudeCapability = { available: boolean; remainingBudgetUsd?: number };

async function checkAccessGates(userId: string) {
	const config = claudeConfig();
	if (!config.configured && !isOpenRouterConfigured()) throw new ClaudeGateError('not_configured');
	const db = getDB();
	if (!(await getClaudeEnabled(db))) throw new ClaudeGateError('disabled');
	const [access] = await db
		.select({
			enabled: claudeAccess.enabled,
			monthlyBudgetUsd: claudeAccess.monthlyBudgetUsd,
			model: claudeAccess.model,
			fallbackModels: claudeAccess.fallbackModels,
			taskModel: claudeAccess.taskModel,
			taskFallbackModels: claudeAccess.taskFallbackModels
		})
		.from(claudeAccess)
		.where(eq(claudeAccess.userId, userId));
	if (!access?.enabled) throw new ClaudeGateError('no_access');
	return { db, config, access };
}

/** The first model of a feature that can run, and every provider its list may send data to. */
async function featureModels(db: AdminDbOrTx, access: ModelChoice, feature: ModelFeature) {
	const list = await loadModelList(db, access, feature);
	const usable = usableModels(list);
	return {
		model: leadingModel(list),
		usable: usable.length > 0,
		providers: [...new Set((usable.length > 0 ? usable : list).map(providerOf))]
	};
}

// The access gates without the processor preference: a reply to a task Claude
// already handled does not depend on where new tasks are routed.
export async function assertClaudeGates(userId: string): Promise<void> {
	await checkAccessGates(userId);
}

export async function assertClaudeAllowed(userId: string): Promise<void> {
	const { db } = await checkAccessGates(userId);
	const [prefs] = await db
		.select({ processor: userPreferences.aiTaskProcessor })
		.from(userPreferences)
		.where(eq(userPreferences.userId, userId));
	if (prefs?.processor !== 'claude') throw new ClaudeProcessorChangedError();
}

export type ClaudeHeadroom = { available: boolean; remainingUsd: number };

export async function getClaudeHeadroom(userId: string): Promise<ClaudeHeadroom> {
	const { available, remainingUsd } = await getClaudeGateState(userId);
	return { available, remainingUsd };
}

// model is the first usable model of the feature and providers those of its whole list, both
// present once the access gates passed.
export type ClaudeGateState = ClaudeHeadroom & {
	blockedBy: ClaudeGateCode | null;
	model?: string;
	providers?: ModelProvider[];
};

/** Headroom plus which gate is closed, when one is. */
export function getClaudeGateState(userId: string): Promise<ClaudeGateState> {
	return gateStateFor(userId, minTaskCallUsd);
}

/** Headroom against the minimum cost of one call of a feature, priced with the user's model for it. */
export async function gateStateFor(
	userId: string,
	minCallUsd: GateMinimum
): Promise<ClaudeGateState> {
	const [state] = await gateStatesFor(userId, [minCallUsd]);
	return state!;
}

/** gateStateFor for several minimums from one read of the gates and the month's spend. */
export async function gateStatesFor(
	userId: string,
	minimums: GateMinimum[]
): Promise<ClaudeGateState[]> {
	let gates: Awaited<ReturnType<typeof checkAccessGates>>;
	try {
		gates = await checkAccessGates(userId);
	} catch (error) {
		if (error instanceof ClaudeGateError) {
			return minimums.map(() => ({ available: false, remainingUsd: 0, blockedBy: error.code }));
		}
		throw error;
	}
	const { db, config, access } = gates;
	const [user, global] = await Promise.all([getMonthSpend(db, { userId }), getMonthSpend(db)]);
	const userRemaining = effectiveUserBudgetUsd(access) - user.spendUsd;
	const globalRemaining = config.globalMonthlyBudgetUsd - global.spendUsd;
	const remainingUsd = Math.min(userRemaining, globalRemaining);
	const models = {
		task: await featureModels(db, access, 'task'),
		chat: await featureModels(db, access, 'chat')
	};
	return minimums.map((minCallUsd): ClaudeGateState => {
		const { model, usable, providers } = models[minCallUsd.feature ?? 'task'];
		if (!usable) {
			return { available: false, remainingUsd: 0, blockedBy: 'not_configured', model, providers };
		}
		const available = remainingUsd >= minCallUsd(model);
		return {
			available,
			remainingUsd,
			blockedBy: available
				? null
				: userRemaining <= globalRemaining
					? 'user_budget_exhausted'
					: 'global_budget_exhausted',
			model,
			providers
		};
	});
}

export async function getClaudeCapability(userId: string): Promise<ClaudeCapability> {
	const { available, remainingUsd } = await getClaudeHeadroom(userId);
	if (!available) return { available: false };
	return { available: true, remainingBudgetUsd: round2(Math.max(0, remainingUsd)) };
}

export async function getClaudeCapabilitySafe(userId: string): Promise<ClaudeCapability> {
	try {
		return await getClaudeCapability(userId);
	} catch (error) {
		Sentry.captureException(error, { tags: { job: 'claude-capability' } });
		return { available: false };
	}
}
