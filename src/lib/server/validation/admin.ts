import 'zod-openapi';
import { z } from 'zod';
import { CHAT_OUTPUT_TOKENS } from '$lib/server/claude/chat/constants';
import { MAX_LISTED_MODELS, isSelectableModel } from '$lib/server/claude/models';
import { isOpenRouterModelId, isOpenRouterSlug } from '$lib/server/claude/model-ids';

const emptyToUndefined = (value: unknown) =>
	value === undefined || value === null || value === '' ? undefined : value;

export const adminUserSortValues = [
	'createdAt',
	'lastActiveAt',
	'name',
	'email',
	'monthSpendUsd',
	'entryCount'
] as const;
export type AdminUserSort = (typeof adminUserSortValues)[number];

export const adminUserAccessFilterValues = ['all', 'enabled', 'disabled'] as const;

export const adminUserListQuerySchema = z
	.object({
		q: z.preprocess(emptyToUndefined, z.string().trim().max(100).optional()),
		access: z.preprocess(emptyToUndefined, z.enum(adminUserAccessFilterValues).default('all')),
		sort: z.preprocess(emptyToUndefined, z.enum(adminUserSortValues).default('createdAt')),
		order: z.preprocess(emptyToUndefined, z.enum(['asc', 'desc']).default('desc')),
		limit: z.preprocess(emptyToUndefined, z.coerce.number().int().min(1).max(100).default(25)),
		offset: z.preprocess(emptyToUndefined, z.coerce.number().int().min(0).default(0))
	})
	.meta({ id: 'AdminUserListQuery' });

export const adminUserDetailQuerySchema = z
	.object({
		days: z.preprocess(emptyToUndefined, z.coerce.number().int().min(7).max(90).default(30))
	})
	.meta({ id: 'AdminUserDetailQuery' });

// An Anthropic model the code lists, or an OpenRouter id by its shape: whether that one is in
// the catalog and enabled is checked against the database (updateClaudeAccess).
const assignableModel = (id: string) => isSelectableModel(id) || isOpenRouterModelId(id);

const listedModel = z.string().refine(assignableModel, { message: 'Unknown model' });

const fallbackModels = (first: string) =>
	z
		.array(listedModel)
		.max(MAX_LISTED_MODELS - 1)
		.optional()
		.meta({
			description: `The models tried in this order after \`${first}\`, when it or its provider cannot answer (no credit, a rate limit, an outage), from the same \`models\` list. It replaces the stored list; a repeated id and \`${first}\` itself are dropped. Needs a \`${first}\`: setting that to null clears it.`
		});

export const adminClaudeAccessUpdateSchema = z
	.object({
		enabled: z.boolean().optional(),
		monthlyBudgetUsd: z.number().min(0).max(1000).multipleOf(0.01).nullable().optional(),
		note: z.string().max(500).nullable().optional(),
		model: z
			.string()
			.refine(assignableModel, { message: 'Unknown model' })
			.nullable()
			.optional()
			.meta({
				description:
					'The first model of the assistant chat, and of AI tasks while taskModel is null: an id from the `models` list returned by GET /api/admin/users/{id} (Anthropic ids, and `openrouter:<slug>` for models in the catalog); that set can change, and any other id is rejected. The user runs on this model and `fallbackModels` only. null uses the default list.'
			}),
		fallbackModels: fallbackModels('model'),
		taskModel: z
			.string()
			.refine(assignableModel, { message: 'Unknown model' })
			.nullable()
			.optional()
			.meta({
				description:
					'The first model of AI tasks and replies to them, from the same `models` list. null uses `model` and `fallbackModels`.'
			}),
		taskFallbackModels: fallbackModels('taskModel')
	})
	.refine(
		(value) =>
			value.enabled !== undefined ||
			value.monthlyBudgetUsd !== undefined ||
			value.note !== undefined ||
			value.model !== undefined ||
			value.fallbackModels !== undefined ||
			value.taskModel !== undefined ||
			value.taskFallbackModels !== undefined,
		{ message: 'At least one field is required' }
	)
	.meta({ id: 'AdminClaudeAccessUpdate' });

export const adminUserMergeSchema = z
	.object({
		otherId: z.string().uuid().meta({
			description:
				'The account whose data moves into the one in the path and which is then deleted.'
		}),
		prefer: z.enum(['this', 'other']).meta({
			description:
				"Whose value counts where only one can exist (goals, settings, a day's weight or sleep): `this` is the account in the path, `other` the deleted one."
		})
	})
	.meta({ id: 'AdminUserMerge' });
export type AdminUserMerge = z.infer<typeof adminUserMergeSchema>;

const usdPerMtok = z.number().min(0).max(10_000);

export const adminAiModelCreateSchema = z
	.object({
		slug: z
			.string()
			.trim()
			.max(200)
			.refine(isOpenRouterSlug, {
				message: 'Use an OpenRouter model id such as openai/gpt-5-mini (no :online)'
			})
			.meta({
				description:
					'The OpenRouter model id (author/model, optionally :variant; never :online). The server reads its name, prices and capabilities from OpenRouter.'
			})
	})
	.meta({ id: 'AdminAiModelCreate' });

const aiModelId = z
	.string()
	.refine(isOpenRouterModelId, { message: 'Unknown model' })
	.meta({ description: 'The catalog id, `openrouter:<slug>`.' });

export const adminAiModelIdSchema = z.object({ id: aiModelId }).meta({ id: 'AdminAiModelId' });

export const adminAiModelUpdateSchema = z
	.object({
		id: aiModelId,
		enabled: z.boolean().optional(),
		label: z.string().trim().min(1).max(120).optional(),
		inputUsdPerMtok: usdPerMtok.optional(),
		outputUsdPerMtok: usdPerMtok.optional(),
		cacheReadUsdPerMtok: usdPerMtok.optional(),
		cacheWriteUsdPerMtok: usdPerMtok.optional()
	})
	.refine(
		(value) =>
			value.enabled !== undefined ||
			value.label !== undefined ||
			value.inputUsdPerMtok !== undefined ||
			value.outputUsdPerMtok !== undefined ||
			value.cacheReadUsdPerMtok !== undefined ||
			value.cacheWriteUsdPerMtok !== undefined,
		{ message: 'At least one field is required' }
	)
	.meta({ id: 'AdminAiModelUpdate' });

export const adminClaudeSettingsUpdateSchema = z
	.object({
		enabled: z.boolean().optional(),
		defaultModels: z.array(listedModel).min(1).max(MAX_LISTED_MODELS).optional().meta({
			description:
				'The models of every user without a list of their own, tried in this order: ids from the `models` list of GET /api/admin/claude. Until it is set, the CLAUDE_MODEL setting of the server.'
		}),
		chatMaxOutputTokens: z
			.number()
			.int()
			.min(CHAT_OUTPUT_TOKENS.min)
			.max(CHAT_OUTPUT_TOKENS.max)
			.optional()
			.meta({
				description: `The longest answer of the AI chat in output tokens, thinking included; ${CHAT_OUTPUT_TOKENS.default} until it is set. A single answer gets less, but at least ${CHAT_OUTPUT_TOKENS.min}, when little of the budget is left or the model allows less.`
			})
	})
	.refine(
		(value) =>
			value.enabled !== undefined ||
			value.defaultModels !== undefined ||
			value.chatMaxOutputTokens !== undefined,
		{ message: 'At least one field is required' }
	)
	.meta({ id: 'AdminClaudeSettingsUpdate' });
