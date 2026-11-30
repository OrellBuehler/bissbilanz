import 'zod-openapi';
import { z } from 'zod';
import { modelProviderValues } from '$lib/server/claude/model-ids';

const provider = (description: string) =>
	z.string().meta({
		description: `${description} Values: anthropic, openrouter; more can be added, so accept unknown values.`,
		'x-extensible-enum': [...modelProviderValues]
	});

const taskModelFields = {
	taskModel: z.string().nullable().optional().meta({
		description: 'The model of AI tasks; null (or absent) uses `model`.'
	}),
	effectiveTaskModel: z.string().optional().meta({
		description: 'The model AI tasks run with now: taskModel, model or the server default.'
	})
};

const auditPayloadSchema = z.record(z.string(), z.unknown()).nullable();

const adminUserClaudeSchema = z
	.object({
		enabled: z.boolean(),
		monthlyBudgetUsd: z.number().nullable(),
		effectiveBudgetUsd: z.number(),
		monthSpendUsd: z.number(),
		monthCalls: z.number().int(),
		note: z.string().nullable(),
		model: z.string().nullable(),
		effectiveModel: z.string(),
		...taskModelFields
	})
	.meta({ id: 'AdminUserClaude' });

export const adminUserRowSchema = z
	.object({
		id: z.string().uuid(),
		name: z.string().nullable(),
		email: z.string().nullable(),
		avatarUrl: z.string().nullable(),
		isAdmin: z.boolean(),
		providers: z.array(z.string()),
		createdAt: z.string().nullable(),
		lastActiveAt: z.string().nullable(),
		entryCount: z.number().int(),
		openAiTaskCount: z.number().int(),
		claude: adminUserClaudeSchema
	})
	.meta({ id: 'AdminUserRow' });

export const adminUsersResponseSchema = z
	.object({
		users: z.array(adminUserRowSchema),
		total: z.number().int()
	})
	.meta({ id: 'AdminUsersResponse' });

const adminDailyUsageSchema = z
	.object({
		date: z.string(),
		costUsd: z.number(),
		calls: z.number().int()
	})
	.meta({ id: 'AdminDailyUsage' });

const adminRecentCallSchema = z
	.object({
		id: z.string().uuid(),
		createdAt: z.string(),
		feature: z.string(),
		model: z.string(),
		status: z.string(),
		inputTokens: z.number().int(),
		outputTokens: z.number().int(),
		cacheReadInputTokens: z.number().int(),
		cacheCreationInputTokens: z.number().int(),
		costUsd: z.number(),
		errorCode: z.string().nullable(),
		aiTaskId: z.string().uuid().nullable(),
		aiTaskStatus: z.string().nullable()
	})
	.meta({ id: 'AdminRecentCall' });

const adminAuditEntrySchema = z
	.object({
		id: z.string().uuid(),
		createdAt: z.string(),
		action: z.string(),
		actorLabel: z.string(),
		before: auditPayloadSchema,
		after: auditPayloadSchema
	})
	.meta({ id: 'AdminAuditEntry' });

const adminClaudeModelSchema = z
	.object({
		id: z.string(),
		label: z.string(),
		inputUsdPerMtok: z.number(),
		outputUsdPerMtok: z.number(),
		provider: provider('Who serves the model.').optional(),
		supportsImages: z.boolean().optional().meta({
			description:
				'Whether the model reads photos; AI tasks and chats with photos fail on one that does not.'
		})
	})
	.meta({ id: 'AdminClaudeModel' });

export const adminUserDetailResponseSchema = z
	.object({
		user: adminUserRowSchema,
		dailyUsage: z.array(adminDailyUsageSchema),
		recentCalls: z.array(adminRecentCallSchema),
		auditLog: z.array(adminAuditEntrySchema),
		models: z.array(adminClaudeModelSchema),
		defaultModel: z.string(),
		defaultModelLabel: z.string()
	})
	.meta({ id: 'AdminUserDetailResponse' });

const adminClaudeAccessSchema = z
	.object({
		enabled: z.boolean(),
		monthlyBudgetUsd: z.number().nullable(),
		effectiveBudgetUsd: z.number(),
		note: z.string().nullable(),
		model: z.string().nullable(),
		effectiveModel: z.string(),
		...taskModelFields,
		grantedAt: z.string().nullable(),
		updatedAt: z.string()
	})
	.meta({ id: 'AdminClaudeAccess' });

export const adminClaudeAccessResponseSchema = z
	.object({
		access: adminClaudeAccessSchema
	})
	.meta({ id: 'AdminClaudeAccessResponse' });

const adminTopUserSchema = z
	.object({
		userId: z.string().uuid().nullable(),
		name: z.string().nullable(),
		email: z.string().nullable(),
		spendUsd: z.number(),
		calls: z.number().int()
	})
	.meta({ id: 'AdminTopUser' });

const adminClaudeRunsSchema = z
	.object({
		queued: z.number().int(),
		running: z.number().int(),
		retryWait: z.number().int(),
		blocked: z.number().int(),
		proposed: z.number().int(),
		dismissedThisMonth: z.number().int()
	})
	.meta({ id: 'AdminClaudeRuns' });

export const adminClaudeOverviewResponseSchema = z
	.object({
		configured: z.boolean(),
		openRouterConfigured: z.boolean().optional().meta({
			description: 'Whether OPENROUTER_API_KEY is set; without it the catalog models cannot run.'
		}),
		enabled: z.boolean(),
		model: z.string(),
		monthStart: z.string(),
		globalBudgetUsd: z.number(),
		defaultUserBudgetUsd: z.number(),
		monthSpendUsd: z.number(),
		monthCalls: z.number().int(),
		openReservations: z.number().int(),
		topUsers: z.array(adminTopUserSchema),
		runs: adminClaudeRunsSchema
	})
	.meta({ id: 'AdminClaudeOverviewResponse' });

export const adminClaudeSettingsResponseSchema = z
	.object({
		enabled: z.boolean()
	})
	.meta({ id: 'AdminClaudeSettingsResponse' });

export const adminAiModelSchema = z
	.object({
		id: z.string().meta({ description: 'The id claude access stores: `openrouter:<slug>`.' }),
		provider: provider('Who serves the model.'),
		providerModel: z.string().meta({ description: "The provider's model id (OpenRouter slug)." }),
		label: z.string(),
		inputUsdPerMtok: z.number(),
		outputUsdPerMtok: z.number(),
		cacheReadUsdPerMtok: z.number(),
		cacheWriteUsdPerMtok: z.number(),
		longPrompt: z
			.object({
				aboveTokens: z.number().int(),
				inputUsdPerMtok: z.number(),
				outputUsdPerMtok: z.number(),
				cacheReadUsdPerMtok: z.number(),
				cacheWriteUsdPerMtok: z.number()
			})
			.nullable()
			.optional()
			.meta({
				description:
					'Prices of a long prompt: above aboveTokens prompt tokens the whole call bills at these. null when the model has one price.'
			}),
		contextLength: z.number().int(),
		maxOutputTokens: z.number().int().nullable(),
		supportsTools: z.boolean(),
		supportsImages: z.boolean(),
		supportsReasoning: z.boolean(),
		enabled: z.boolean(),
		pricesOverridden: z.boolean().meta({
			description: 'The prices were typed by an admin; a refresh from the provider replaces them.'
		}),
		usedBy: z.number().int().meta({ description: 'Users whose model or task model this is.' }),
		isDefault: z.boolean().meta({ description: 'The server default model (CLAUDE_MODEL).' }),
		pricesUpdatedAt: z.string(),
		createdAt: z.string(),
		updatedAt: z.string()
	})
	.meta({ id: 'AdminAiModel' });

export const adminAiModelsResponseSchema = z
	.object({
		models: z.array(adminAiModelSchema),
		openRouterConfigured: z.boolean(),
		minContextTokens: z.number().int().meta({
			description: 'The smallest context window a model needs to be added.'
		})
	})
	.meta({ id: 'AdminAiModelsResponse' });

export const adminAiModelResponseSchema = z
	.object({ model: adminAiModelSchema })
	.meta({ id: 'AdminAiModelResponse' });
