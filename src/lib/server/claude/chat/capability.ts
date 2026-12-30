import * as Sentry from '@sentry/sveltekit';
import { getDB } from '../../db';
import { estimateInputTokens, serverToolAllowanceOf, type ClaudeCallParams } from '../call';
import {
	gateStateFor,
	gateStatesFor,
	minTaskCallUsd,
	type ClaudeCapability,
	type ClaudeGateState,
	type GateMinimum
} from '../capability';
import { catalogEntry } from '../catalog-cache';
import type { ClaudeGateCode } from '../errors';
import { taskServerTools } from '../models';
import { maxCallCostUsd } from '../pricing';
import type { ModelProvider } from '../providers';
import { getChatMaxOutputTokens } from '../settings';
import { CHAT_FIRST_CALL_INPUT_TOKENS, CHAT_OUTPUT_TOKENS } from './constants';

export const minChatCallUsd: GateMinimum = Object.assign(
	(model: string) =>
		maxCallCostUsd(
			model,
			CHAT_FIRST_CALL_INPUT_TOKENS,
			CHAT_OUTPUT_TOKENS.min,
			serverToolAllowanceOf(taskServerTools(model))
		),
	{ feature: 'chat' as const }
);

/**
 * max_tokens of one chat call: the admin's setting, less where the limits of an OpenRouter model
 * end earlier, and halved while its reservation would leave the budget without room for another
 * call. So a long limit never closes the chat, or a second one beside it, sooner than a short one.
 */
export async function chatOutputLimit(call: {
	userId: string;
	model: string;
	params: ClaudeCallParams;
	imageCount: number;
}): Promise<number> {
	const { userId, model, params, imageCount } = call;
	const [setting, { remainingUsd }] = await Promise.all([
		getChatMaxOutputTokens(getDB()),
		gateStateFor(userId, minChatCallUsd)
	]);
	const inputTokens = estimateInputTokens(params, imageCount);
	const serverTools = serverToolAllowanceOf(params.tools);
	const spendableUsd = remainingUsd - minChatCallUsd(model);
	const entry = catalogEntry(model);
	let limit = entry
		? Math.min(setting, entry.maxOutputTokens ?? setting, entry.contextLength - inputTokens)
		: setting;
	while (
		limit > CHAT_OUTPUT_TOKENS.min &&
		maxCallCostUsd(model, inputTokens, limit, serverTools) > spendableUsd
	) {
		limit = Math.floor(limit / 2);
	}
	return Math.max(limit, CHAT_OUTPUT_TOKENS.min);
}

export type ChatCapability = {
	available: boolean;
	blockedReason?: ClaudeGateCode;
	remainingBudgetUsd?: number;
	queue?: true;
	provider?: ModelProvider;
	providers?: ModelProvider[];
};

const round2 = (value: number) => Math.round(value * 100) / 100;

export function getChatGateState(userId: string): Promise<ClaudeGateState> {
	return gateStateFor(userId, minChatCallUsd);
}

// One provider is named as provider, several only as providers: a build that knows just the first
// field then words its notice generically instead of leaving one out.
function providerFields(providers: ModelProvider[] = []) {
	const [provider] = providers;
	if (!provider) return {};
	return providers.length > 1 ? { providers } : { provider };
}

export function toChatCapability(state: ClaudeGateState): ChatCapability {
	const provider = providerFields(state.providers);
	if (!state.available) {
		return state.blockedBy
			? { available: false, blockedReason: state.blockedBy, ...provider }
			: { available: false, ...provider };
	}
	return {
		available: true,
		remainingBudgetUsd: round2(Math.max(0, state.remainingUsd)),
		queue: true,
		...provider
	};
}

export async function getChatCapability(userId: string): Promise<ChatCapability> {
	return toChatCapability(await getChatGateState(userId));
}

export async function getChatCapabilitySafe(userId: string): Promise<ChatCapability> {
	try {
		return await getChatCapability(userId);
	} catch (error) {
		Sentry.captureException(error, { tags: { job: 'chat-capability' } });
		return { available: false };
	}
}

/** The task capability with the chat capability inside, from one read of gates and spend. */
export async function getClaudeCapabilitiesSafe(
	userId: string
): Promise<ClaudeCapability & { chat: ChatCapability }> {
	try {
		const [task, chat] = await gateStatesFor(userId, [minTaskCallUsd, minChatCallUsd]);
		return {
			...(task!.available
				? { available: true, remainingBudgetUsd: round2(Math.max(0, task!.remainingUsd)) }
				: { available: false }),
			chat: toChatCapability(chat!)
		};
	} catch (error) {
		Sentry.captureException(error, { tags: { job: 'claude-capability' } });
		return { available: false, chat: { available: false } };
	}
}
