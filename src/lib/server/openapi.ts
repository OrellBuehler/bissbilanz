import { createDocument, type ZodOpenApiResponseObject } from 'zod-openapi';
import { z } from 'zod';
import { goalsSchema } from './validation/goals';
import {
	foodCreateSchema,
	foodUpdateSchema,
	foodMergeSchema,
	foodBatchSchema,
	foodImportSchema,
	foodBulkItemSchema
} from './validation/foods';
import { entryCreateSchema, entryUpdateSchema } from './validation/entries';
import { recipeCreateSchema, recipeUpdateSchema } from './validation/recipes';
import {
	supplementCreateSchema,
	supplementUpdateSchema,
	supplementLogSchema
} from './validation/supplements';
import { reminderCreateSchema, reminderUpdateSchema } from './validation/reminders';
import { weightCreateSchema, weightUpdateSchema } from './validation/weight';
import { fastingSessionUpsertSchema, fastingSessionUpdateSchema } from './validation/fasting';
import { plannedMealUpdateSchema, plannedMealUpsertSchema } from './validation/meal-plan';
import {
	mealPlanResponseSchema,
	plannedMealResponseSchema
} from './validation/responses/meal-plan';
import {
	shoppingItemUpdateSchema,
	shoppingItemUpsertSchema,
	shoppingPrefSetSchema
} from './validation/shopping';
import {
	shoppingItemResponseSchema,
	shoppingListResponseSchema,
	shoppingPrefResponseSchema
} from './validation/responses/shopping';
import {
	trainingExerciseWriteSchema,
	trainingGoalWriteSchema,
	trainingMeasurementWriteSchema,
	trainingPlanWriteSchema,
	trainingSessionWriteSchema,
	trainingSessionsQuerySchema
} from './validation/training';
import { recapUpdateSchema } from './validation/recaps';
import { preferencesUpdateSchema } from './validation/preferences';
import { topFoodsSortSchema } from './validation/stats';
import { mealTypeCreateSchema, mealTypeUpdateSchema } from './validation/meal-types';
import { mobileTokenRequestSchema, appleSignInRequestSchema } from './validation/auth';
import {
	errorResponseSchema,
	validationErrorResponseSchema,
	conflictErrorResponseSchema,
	messageErrorResponseSchema
} from './validation/responses/shared';
import {
	foodsListResponseSchema,
	foodResponseSchema,
	foodsRecentResponseSchema,
	foodBatchResponseSchema,
	foodImportResponseSchema,
	foodIdsResponseSchema,
	foodBulkResponseSchema,
	foodDuplicatesResponseSchema,
	foodLabelsResponseSchema,
	foodLabelsSetResponseSchema,
	foodLabelsBatchResponseSchema,
	foodLabelStatsResponseSchema,
	recipeLabelsResponseSchema,
	recipeLabelsSetResponseSchema,
	recipeLabelsBatchResponseSchema,
	foodBrandsResponseSchema,
	foodEnrichmentStatusResponseSchema,
	foodEnrichResponseSchema,
	foodEnrichErrorResponseSchema
} from './validation/responses/foods';
import {
	foodPackageSelectionSchema,
	foodPackageResolutionsSchema
} from './validation/food-package';
import {
	foodPackageSummaryResponseSchema,
	foodPackagePreviewResponseSchema,
	foodPackageImportResultSchema
} from './validation/responses/food-package';
import {
	foodLabelsSetSchema,
	foodLabelsBatchSchema,
	recipeLabelsSetSchema,
	recipeLabelsBatchSchema
} from './validation/labels';
import {
	entriesListResponseSchema,
	entryResponseSchema,
	entriesCopyResponseSchema,
	entriesRangeResponseSchema
} from './validation/responses/entries';
import { recipesListResponseSchema, recipeResponseSchema } from './validation/responses/recipes';
import { foodUsageResponseSchema, recipeUsageResponseSchema } from './validation/responses/usage';
import {
	supplementsListResponseSchema,
	supplementResponseSchema,
	supplementChecklistResponseSchema,
	supplementLogResponseSchema,
	supplementHistoryResponseSchema
} from './validation/responses/supplements';
import {
	remindersListResponseSchema,
	reminderResponseSchema
} from './validation/responses/reminders';
import {
	weightEntriesResponseSchema,
	weightEntryResponseSchema,
	weightLatestResponseSchema,
	weightTrendResponseSchema
} from './validation/responses/weight';
import {
	fastingSessionsResponseSchema,
	fastingSessionResponseSchema
} from './validation/responses/fasting';
import {
	trainingExerciseResponseSchema,
	trainingExercisesResponseSchema,
	trainingGoalResponseSchema,
	trainingGoalsResponseSchema,
	trainingMeasurementResponseSchema,
	trainingMeasurementsResponseSchema,
	trainingPlanResponseSchema,
	trainingPlansResponseSchema,
	trainingSessionResponseSchema,
	trainingSessionsResponseSchema
} from './validation/responses/training';
import {
	recapsResponseSchema,
	recapResponseSchema,
	recapUpdateResponseSchema
} from './validation/responses/recaps';
import {
	dailyStatsResponseSchema,
	weeklyStatsResponseSchema,
	monthlyStatsResponseSchema,
	mealBreakdownResponseSchema,
	topFoodsResponseSchema,
	streaksResponseSchema,
	calendarResponseSchema
} from './validation/responses/stats';
import { preferencesResponseSchema } from './validation/responses/preferences';
import {
	mealTypesListResponseSchema,
	mealTypeResponseSchema
} from './validation/responses/meal-types';
import { favoritesResponseSchema } from './validation/responses/favorites';
import { accountResponseSchema } from './validation/responses/account';
import { importSummaryResponseSchema } from './validation/responses/import';
import { maintenanceResponseSchema } from './validation/responses/maintenance';
import { imageUploadResponseSchema } from './validation/responses/images';
import {
	openfoodfactsResponseSchema,
	openfoodfactsSearchResponseSchema
} from './validation/responses/openfoodfacts';
import {
	swissFoodErrorResponseSchema,
	swissFoodResponseSchema,
	swissFoodSearchResponseSchema
} from './validation/responses/swiss-foods';
import {
	swissFoodIdParamsSchema,
	swissFoodLangQuerySchema,
	swissFoodSearchQuerySchema
} from './validation/swiss-foods';
import { goalsResponseSchema, goalsSetResponseSchema } from './validation/responses/goals';
import {
	dayPropertiesResponseSchema,
	dayPropertiesRangeResponseSchema
} from './validation/responses/day-properties';
import { dayPropertiesSetSchema } from './validation/day-properties';
import { sleepCreateSchema, sleepUpdateSchema } from './validation/sleep';
import { sleepEntriesResponseSchema, sleepEntryResponseSchema } from './validation/responses/sleep';
import {
	foodDiversityResponseSchema,
	nutrientGapsResponseSchema,
	mealTimingResponseSchema,
	nutrientsDailyResponseSchema,
	nutrientsExtendedResponseSchema,
	sleepFoodCorrelationResponseSchema,
	weightFoodResponseSchema
} from './validation/responses/analytics';
import {
	analyticsDateRangeSchema,
	dateRangeShape,
	nutrientGapsQuerySchema
} from './validation/analytics';
import { paginationSchema, foodsPaginationSchema } from './validation/pagination';
import {
	aiTaskCreateSchema,
	aiTaskUpdateSchema,
	aiTaskListQuerySchema,
	aiTaskAcknowledgeSchema,
	aiTaskProposalAcceptSchema,
	aiTaskReplyCreateSchema
} from './validation/ai-tasks';
import {
	aiTaskResponseSchema,
	aiTasksResponseSchema,
	aiTaskPhotoResponseSchema,
	aiTaskAcknowledgeResponseSchema,
	aiTaskReplyErrorResponseSchema
} from './validation/responses/ai-tasks';
import {
	chatActionDecisionSchema,
	chatConversationCreateSchema,
	chatConversationListQuerySchema,
	chatConversationUpdateSchema,
	chatEventsQuerySchema,
	chatMessageCreateSchema
} from './validation/chat';
import {
	chatActionDecisionResponseSchema,
	chatConversationDetailResponseSchema,
	chatConversationResponseSchema,
	chatConversationsResponseSchema,
	chatErrorResponseSchema,
	chatEventsResponseSchema,
	chatMessageAcceptedResponseSchema,
	chatMessageQueuedResponseSchema,
	chatRunResponseSchema
} from './validation/responses/chat';
import { mcpStatusResponseSchema } from './validation/responses/mcp';
import {
	adminUserListQuerySchema,
	adminUserDetailQuerySchema,
	adminClaudeAccessUpdateSchema,
	adminUserMergeSchema,
	adminClaudeSettingsUpdateSchema,
	adminAiModelCreateSchema,
	adminAiModelIdSchema,
	adminAiModelUpdateSchema
} from './validation/admin';
import {
	adminUsersResponseSchema,
	adminUserDetailResponseSchema,
	adminUserMergeResponseSchema,
	adminClaudeAccessResponseSchema,
	adminClaudeOverviewResponseSchema,
	adminClaudeSettingsResponseSchema,
	adminAiModelsResponseSchema,
	adminAiModelResponseSchema
} from './validation/responses/admin';
import {
	authProvidersResponseSchema,
	signupClosedResponseSchema,
	twoFactorRequiredResponseSchema,
	mobileTokenResponseSchema
} from './validation/responses/auth';
import { widgetInstallationUpsertSchema, widgetSummaryQuerySchema } from './validation/widgets';
import {
	widgetInstallationResponseSchema,
	widgetSummaryResponseSchema
} from './validation/responses/widgets';

const uuidPathId = z.object({ id: z.string().uuid() });
const recapPathYear = z.object({ year: z.number().int() });

const res401: ZodOpenApiResponseObject = {
	id: 'UnauthorizedResponse',
	description: 'Unauthorized',
	content: { 'application/json': { schema: errorResponseSchema } }
};

const res403: ZodOpenApiResponseObject = {
	id: 'ForbiddenResponse',
	description:
		'Forbidden. The bearer token lacks the account:manage scope (issued to the first-party mobile apps only).',
	content: { 'application/json': { schema: errorResponseSchema } }
};

const res400: ZodOpenApiResponseObject = {
	id: 'ValidationErrorResponse',
	description: 'Validation error',
	content: { 'application/json': { schema: validationErrorResponseSchema } }
};

const res409: ZodOpenApiResponseObject = {
	id: 'ConflictResponse',
	description: 'Conflict',
	content: { 'application/json': { schema: conflictErrorResponseSchema } }
};

const retryAfterHeaders = {
	'Retry-After': {
		description:
			'Seconds until the rate limit window resets; clients should not retry before then.',
		schema: { type: 'integer' as const, minimum: 1 }
	}
};

const res429: ZodOpenApiResponseObject = {
	id: 'RateLimitedResponse',
	description: 'Too many requests',
	headers: retryAfterHeaders,
	content: { 'application/json': { schema: errorResponseSchema } }
};

const res204: ZodOpenApiResponseObject = {
	id: 'DeletedResponse',
	description: 'Deleted'
};

const res404: ZodOpenApiResponseObject = {
	id: 'NotFoundResponse',
	description: 'Not found',
	content: { 'application/json': { schema: errorResponseSchema } }
};

const res502Upstream: ZodOpenApiResponseObject = {
	description: 'An upstream provider could not be reached or answered with an error',
	content: { 'application/json': { schema: errorResponseSchema } }
};

const res503Swiss: ZodOpenApiResponseObject = {
	description:
		'The Swiss Food Composition Database could not be reached and the food is not cached (`swiss_unavailable`)',
	headers: {
		'Retry-After': {
			description: 'Seconds to wait before asking again.',
			schema: { type: 'integer' as const, minimum: 1 }
		}
	},
	content: { 'application/json': { schema: swissFoodErrorResponseSchema } }
};

const chatError = (description: string): ZodOpenApiResponseObject => ({
	description,
	content: { 'application/json': { schema: chatErrorResponseSchema } }
});

const CHAT_AUTH =
	' First-party callers only: a cookie session or a bearer token with the account:manage scope (the mobile apps); other tokens get 403.';

const chatRes403 = chatError(
	'The bearer token lacks the account:manage scope (no `code`), or chat is not available (`chat_unavailable`, `budget_exhausted`, with `capability`).'
);

const chatRes404Conversation = chatError(
	'No conversation with this id for this user (`conversation_not_found`).'
);

// The mobile sign-in endpoints throw SvelteKit's error() helper directly
// rather than using the json({ error }) convention, so their failures come
// back as { message } (see messageErrorResponseSchema).
const authRes400: ZodOpenApiResponseObject = {
	id: 'AuthBadRequestResponse',
	description: 'Bad request',
	content: { 'application/json': { schema: messageErrorResponseSchema } }
};

const authRes401: ZodOpenApiResponseObject = {
	id: 'AuthUnauthorizedResponse',
	description: 'Unauthorized',
	content: { 'application/json': { schema: messageErrorResponseSchema } }
};

const authRes404: ZodOpenApiResponseObject = {
	id: 'AuthNotFoundResponse',
	description: 'Not found',
	content: { 'application/json': { schema: messageErrorResponseSchema } }
};

const authRes403SignupClosed: ZodOpenApiResponseObject = {
	id: 'AuthSignupClosedResponse',
	description:
		'The token is valid but no account exists for it and SIGNUP_ALLOWED_EMAILS does not admit its email (code: signup_closed)',
	content: { 'application/json': { schema: signupClosedResponseSchema } }
};

const authRes409TwoFactor: ZodOpenApiResponseObject = {
	id: 'AuthTwoFactorRequiredResponse',
	description:
		'The token is valid but the account asks for a second factor (code: two_factor_required). Open `continue_path` on the server in a browser; it ends in the same deep link with a one-time code as the redirect flow.',
	content: { 'application/json': { schema: twoFactorRequiredResponseSchema } }
};

const authRes429: ZodOpenApiResponseObject = {
	id: 'AuthRateLimitedResponse',
	description: 'Too many requests',
	headers: retryAfterHeaders,
	content: { 'application/json': { schema: messageErrorResponseSchema } }
};

export const apiPaths = {
	// ── Auth ──────────────────────────────────────────────
	'/api/auth/providers': {
		get: {
			operationId: 'getAuthProviders',
			tags: ['Auth'],
			security: [],
			description:
				'List the ways to sign in at this server: the OIDC providers it has credentials for, and whether its own sign-in page takes a username and password (`localAccounts`) or a passkey (`passkeys`), which an app opens with `provider=local`. Called by the mobile sign-in screens before any session exists, to decide which buttons to show.',
			responses: {
				'200': {
					description: 'Success',
					content: { 'application/json': { schema: authProvidersResponseSchema } }
				}
			}
		}
	},
	'/api/auth/mobile/token': {
		post: {
			operationId: 'mobileToken',
			tags: ['Auth'],
			security: [],
			description:
				'Exchange a one-time code from the mobile OIDC redirect flow, or a refresh token, for an access/refresh token pair. When the login flow was started with a PKCE code_challenge (S256), `code_verifier` is required and checked; flows started without one (older builds) redeem on the code alone.',
			requestBody: {
				required: true,
				content: { 'application/json': { schema: mobileTokenRequestSchema } }
			},
			responses: {
				'200': {
					description: 'Success',
					content: { 'application/json': { schema: mobileTokenResponseSchema } }
				},
				'400': authRes400,
				'401': authRes401,
				'429': authRes429
			}
		}
	},
	'/api/auth/mobile/apple': {
		post: {
			operationId: 'mobileAppleSignIn',
			tags: ['Auth'],
			security: [],
			description:
				"Native Sign in with Apple on iOS. The device completes the flow itself and hands over an identity token verified against the app bundle id, rather than a code to exchange. With `server_origin` (the address the app signed in at) the token must carry the nonce bound to that address, SHA-256 over the byte 0xff, the address, the byte 0x00 and the raw nonce, and the address must be this server's own (401 otherwise); without it the token carries the SHA-256 of the raw nonce. An account with two-factor sign-in gets 409; send `state` and `code_challenge` (S256) to be given the page where the sign-in goes on.",
			requestBody: {
				required: true,
				content: { 'application/json': { schema: appleSignInRequestSchema } }
			},
			responses: {
				'200': {
					description: 'Success',
					content: { 'application/json': { schema: mobileTokenResponseSchema } }
				},
				'400': authRes400,
				'401': authRes401,
				'403': authRes403SignupClosed,
				'404': authRes404,
				'409': authRes409TwoFactor,
				'429': authRes429
			}
		}
	},

	// ── Goals ─────────────────────────────────────────────
	'/api/goals': {
		get: {
			operationId: 'getGoals',
			tags: ['Goals'],
			description: 'Get daily nutrition goals.',
			responses: {
				'200': {
					description: 'Success',
					content: { 'application/json': { schema: goalsResponseSchema } }
				},
				'401': res401
			}
		},
		post: {
			operationId: 'setGoals',
			tags: ['Goals'],
			description: 'Set daily nutrition goals.',
			requestBody: {
				required: true,
				content: { 'application/json': { schema: goalsSchema } }
			},
			responses: {
				'200': {
					description: 'Success',
					content: { 'application/json': { schema: goalsSetResponseSchema } }
				},
				'400': res400,
				'401': res401
			}
		}
	},

	// ── Foods ─────────────────────────────────────────────
	'/api/foods': {
		get: {
			operationId: 'listFoods',
			tags: ['Foods'],
			description:
				'Search or list foods in the personal database. A query matches the name, then the English labels (so "bread" finds "Vollkornbrot"), then the brand, then trigram-similar names; results come back in that order.',
			requestParams: {
				query: z.object({
					q: z.string().optional(),
					barcode: z.string().optional(),
					minLabels: z
						.number()
						.int()
						.min(1)
						.max(20)
						.optional()
						.describe('Only foods carrying fewer than this many labels.'),
					unlabeled: z.boolean().optional().describe('Deprecated: same as minLabels=1.'),
					after: z
						.string()
						.optional()
						.describe(
							'Delta mode: opaque cursor, the `nextCursor` of the previous page. Foods come back ordered by when the server last wrote them, `total` is the page size, and `offset` is ignored.'
						),
					modifiedSince: z
						.string()
						.optional()
						.describe(
							'Delta mode: ISO 8601 timestamp (with offset); only foods the server wrote after it. Combinable with `after`.'
						),
					...foodsPaginationSchema.shape
				})
			},
			responses: {
				'200': {
					description: 'Success',
					content: { 'application/json': { schema: foodsListResponseSchema } }
				},
				'400': res400,
				'401': res401
			}
		},
		post: {
			operationId: 'createFood',
			tags: ['Foods'],
			description: 'Create a new food in the personal database.',
			requestBody: {
				required: true,
				content: { 'application/json': { schema: foodCreateSchema } }
			},
			responses: {
				'201': {
					description: 'Created',
					content: { 'application/json': { schema: foodResponseSchema } }
				},
				'400': res400,
				'401': res401
			}
		}
	},
	'/api/foods/recent': {
		get: {
			operationId: 'listRecentFoods',
			tags: ['Foods'],
			description: 'List recently logged foods.',
			responses: {
				'200': {
					description: 'Success',
					content: { 'application/json': { schema: foodsRecentResponseSchema } }
				},
				'401': res401
			}
		}
	},
	'/api/foods/batch': {
		post: {
			operationId: 'batchFoods',
			tags: ['Foods'],
			description:
				'Apply one action (delete, favorite, unfavorite, set/add/remove labels) to up to 200 foods in a single request. Ownership is checked per id and results are per id, so an unknown food — or one still referenced by diary entries — does not fail the rest. `delete` follows the single-delete rules: a food with entries comes back as `has_entries` unless `payload.force` is set.',
			requestBody: {
				required: true,
				content: { 'application/json': { schema: foodBatchSchema } }
			},
			responses: {
				'200': {
					description: 'Success',
					content: { 'application/json': { schema: foodBatchResponseSchema } }
				},
				'400': res400,
				'401': res401
			}
		}
	},
	'/api/foods/ids': {
		get: {
			operationId: 'listFoodIds',
			tags: ['Foods'],
			description:
				'Ids of every regular food in the personal database (supplements excluded), so a client mirroring the foods can reconcile deletions: foods are hard-deleted and leave no tombstone.',
			responses: {
				'200': {
					description: 'Success',
					content: { 'application/json': { schema: foodIdsResponseSchema } }
				},
				'401': res401
			}
		}
	},
	'/api/foods/bulk': {
		post: {
			operationId: 'bulkCreateFoods',
			tags: ['Foods'],
			description:
				"Create up to 200 foods with client-chosen ids in one multipart request. The `foods` part is a JSON array of food-create objects plus `id` (uuid) and optional `labels`; an optional file part named `image.<id>` (any image type, at most 200 KB) carries that food's photo. Results are per food and the request is idempotent: `created`, `exists` (the id is already this account's food, e.g. a retry), `id_conflict` (the id belongs to another account), `duplicate_barcode` (barcode already used by another food of the account, or earlier in the same request) or `invalid` (with `message`). An image that cannot be stored (`image_too_large`, `image_invalid`, `quota_exceeded`) does not fail the food: it is `created` without `imageUrl` and the reason in `message`. A malformed request is 400; a missing or non-uuid id fails the whole request. Rate limited separately (30 requests per minute).",
			requestBody: {
				required: true,
				content: {
					'multipart/form-data': {
						schema: z.object({
							foods: z.array(foodBulkItemSchema)
						}),
						encoding: { foods: { contentType: 'application/json' } }
					}
				}
			},
			responses: {
				'200': {
					description: 'Per-food results',
					content: { 'application/json': { schema: foodBulkResponseSchema } }
				},
				'400': res400,
				'401': res401
			}
		}
	},
	'/api/foods/import': {
		post: {
			operationId: 'importFoods',
			tags: ['Foods'],
			description:
				'Create up to 500 foods in one transaction. Rows whose name + brand + serving already exist, or whose barcode is taken, are skipped and reported instead of failing the import.',
			requestBody: {
				required: true,
				content: { 'application/json': { schema: foodImportSchema } }
			},
			responses: {
				'201': {
					description: 'Created',
					content: { 'application/json': { schema: foodImportResponseSchema } }
				},
				'400': res400,
				'401': res401
			}
		}
	},
	'/api/foods/brands': {
		get: {
			operationId: 'listFoodBrands',
			tags: ['Foods'],
			description:
				'Distinct brands of the foods in the personal database (supplements excluded), grouped case-insensitively, with the number of foods per brand, most common first.',
			responses: {
				'200': {
					description: 'Success',
					content: { 'application/json': { schema: foodBrandsResponseSchema } }
				},
				'401': res401
			}
		}
	},
	'/api/foods/enrichment': {
		get: {
			operationId: 'getFoodEnrichment',
			tags: ['Foods'],
			description:
				"Status of the server-side enrichment of the user's foods. `candidates` counts every regular food a run would check, the sum of `barcodeCandidates` (foods with a barcode that still lack a Nutri-Score, NOVA group or ingredients and were not checked against Open Food Facts in the last 30 days) and `swissCandidates` (generic foods: no barcode, no brand or the Swiss Food Composition Database as brand, served by weight, lacking an extended nutrient, and not compared with the Swiss Food Composition Database in the last 30 days; a food that took values from a Swiss record, or carries the database as its brand, is compared once). Since 2026-12-08 `candidates` includes the Swiss ones, so it is no longer the number of barcode foods: show `barcodeCandidates` where only those are meant. `job` is the latest run (null if there never was one); poll while its state is queued or running.",
			responses: {
				'200': {
					description: 'Success',
					content: { 'application/json': { schema: foodEnrichmentStatusResponseSchema } }
				},
				'401': res401
			}
		},
		post: {
			operationId: 'startFoodEnrichment',
			tags: ['Foods'],
			description:
				"Start a background run over every candidate (about one lookup per second). A generic food (no barcode) is matched with the Swiss Food Composition Database (naehrwertdaten.ch, FSVO): only a confident match (same name, a generic record whose energy and macros agree with the food's) fills in extended nutrients the food has none of, scaled to its serving; while that database cannot be reached or refuses more lookups, the run goes on without it and those foods stay candidates. A food with a barcode is looked up in Open Food Facts only. Nutri-Score and NOVA group are taken from Open Food Facts; ingredients, additives, extended nutrients (scaled to the food's serving) and the image are only filled in where the food has none. Name, brand, serving and core macros are never changed. The writes leave each food's last-write-wins clock (`updatedAt`) alone and only move `serverModifiedAt`, so updated foods reach clients through the regular foods delta sync without making queued offline edits lose. Idempotent: while a run is queued or running it is returned unchanged; otherwise a new run replaces the previous result. Rate limited to 10 start or cancel requests per minute.",
			responses: {
				'202': {
					description: 'Accepted',
					content: { 'application/json': { schema: foodEnrichmentStatusResponseSchema } }
				},
				'401': res401,
				'429': res429
			}
		},
		delete: {
			operationId: 'cancelFoodEnrichment',
			tags: ['Foods'],
			description:
				'Cancel a queued or running enrichment run; the food being looked up when the cancel arrives may still be finished. A no-op when no run is active. Shares the start rate limit (10 per minute).',
			responses: {
				'200': {
					description: 'Success',
					content: { 'application/json': { schema: foodEnrichmentStatusResponseSchema } }
				},
				'401': res401,
				'429': res429
			}
		}
	},
	'/api/foods/package/summary': {
		post: {
			operationId: 'summarizeFoodPackage',
			tags: ['Foods'],
			description:
				'Count what a food package export with this selection would contain (foods, recipes, ingredient foods pulled in by recipes, images) and estimate its size. Nothing is built.',
			requestBody: {
				required: true,
				content: { 'application/json': { schema: foodPackageSelectionSchema } }
			},
			responses: {
				'200': {
					description: 'Success',
					content: { 'application/json': { schema: foodPackageSummaryResponseSchema } }
				},
				'400': res400,
				'401': res401
			}
		}
	},
	'/api/foods/package/export': {
		post: {
			operationId: 'exportFoodPackage',
			tags: ['Foods'],
			description:
				'Download a shareable package (a ZIP with the `.bissbilanz` extension) of foods and recipes with their images. Foods are selected by `all`, by id, or by brand OR label; exported recipes always bring their ingredient foods along. The `Content-Disposition` filename is `<recipe name>.bissbilanz` for exactly one recipe, `<food name>.bissbilanz` for exactly one food and no recipe, otherwise `bissbilanz-foods-YYYY-MM-DD.bissbilanz` (an ASCII `filename` plus an RFC 5987 `filename*`). Another user imports it via /api/foods/package/preview and /api/foods/package/import, which read the file by content, whatever its extension.',
			requestBody: {
				required: true,
				content: { 'application/json': { schema: foodPackageSelectionSchema } }
			},
			responses: {
				'200': {
					description: 'Success',
					content: {
						'application/zip': {
							schema: { type: 'string' as const, format: 'binary' }
						}
					}
				},
				'400': res400,
				'401': res401,
				'413': {
					description: 'The package would exceed the size or item limit',
					content: { 'application/json': { schema: errorResponseSchema } }
				}
			}
		}
	},
	'/api/foods/package/preview': {
		post: {
			operationId: 'previewFoodPackageImport',
			tags: ['Foods'],
			description:
				"Analyze a food package against the account without writing anything: new foods and recipes (`newFoods.items` lists each food that would be created, with its role and the recipes using it, so the client can offer `mappings` onto the account's own foods), and every conflict (same barcode, or same name + brand; recipes by name) with the actions allowed for it.",
			requestBody: {
				required: true,
				content: {
					'multipart/form-data': {
						schema: {
							type: 'object' as const,
							properties: {
								file: { type: 'string' as const, format: 'binary' }
							},
							required: ['file']
						}
					}
				}
			},
			responses: {
				'200': {
					description: 'Success',
					content: { 'application/json': { schema: foodPackagePreviewResponseSchema } }
				},
				'400': res400,
				'401': res401
			}
		}
	},
	'/api/foods/package/import': {
		post: {
			operationId: 'importFoodPackage',
			tags: ['Foods'],
			description:
				"Import a food package, re-uploading the previewed file with a resolution (skip, replace, keep_both) for every conflict. All-or-nothing. Optional `mappings` use one of the account's own foods instead of creating a new incoming food: the ref must be a new (non-conflict) food of the package, mapped at most once, the target must be one of the account's foods (not a supplement) whose unit fits every recipe ingredient using the ref, otherwise 400. Returns 409 `stale_preview` if the account changed since the preview, or `package_changed` if the file differs from the previewed one.",
			requestBody: {
				required: true,
				content: {
					'multipart/form-data': {
						schema: z.object({
							file: z.string().meta({ format: 'binary' }),
							resolutions: foodPackageResolutionsSchema
						}),
						encoding: { resolutions: { contentType: 'application/json' } }
					}
				}
			},
			responses: {
				'201': {
					description: 'Imported',
					content: { 'application/json': { schema: foodPackageImportResultSchema } }
				},
				'400': res400,
				'401': res401,
				'409': res409
			}
		}
	},
	'/api/foods/duplicates': {
		get: {
			operationId: 'listFoodDuplicates',
			tags: ['Foods'],
			description: 'Detect duplicate foods (shared barcode or matching name+brand).',
			responses: {
				'200': {
					description: 'Success',
					content: { 'application/json': { schema: foodDuplicatesResponseSchema } }
				},
				'401': res401
			}
		}
	},
	'/api/foods/merge': {
		post: {
			operationId: 'mergeFoods',
			tags: ['Foods'],
			description:
				'Merge one or more source foods into a keeper food. Re-points diary entries and recipe ingredients, then deletes the sources. Keeper field values are preserved; source values fill any empty keeper fields. Overrides win over both.',
			requestBody: {
				required: true,
				content: { 'application/json': { schema: foodMergeSchema } }
			},
			responses: {
				'200': {
					description: 'Success',
					content: { 'application/json': { schema: foodResponseSchema } }
				},
				'400': res400,
				'401': res401
			}
		}
	},
	'/api/foods/labels': {
		get: {
			operationId: 'listFoodLabelStats',
			tags: ['Foods'],
			description:
				"The user's label vocabulary, shared by foods and recipes, most common first. `count` is the number of foods plus recipes carrying the label, split into `foodCount` and `recipeCount`. With `kind=supplement` only supplement foods are counted (recipes are not); with `kind=food` regular foods and recipes are.",
			requestParams: {
				query: z.object({
					kind: z
						.enum(['food', 'supplement'])
						.optional()
						.describe('Only count labels on foods of this kind.')
				})
			},
			responses: {
				'200': {
					description: 'Success',
					content: { 'application/json': { schema: foodLabelStatsResponseSchema } }
				},
				'401': res401
			}
		},
		post: {
			operationId: 'setFoodLabelsBatch',
			tags: ['Foods'],
			description:
				'Batch-write labels for up to 100 foods. `mode=replace` (default) swaps out the rows written by `source`; `mode=extend` only adds. Either way a machine labeller never deletes a user label, and the 20-per-food cap is hard: labels that do not fit are reported per item as `dropped`. Results are per-item, so one unknown id does not fail the sweep.',
			requestBody: {
				required: true,
				content: { 'application/json': { schema: foodLabelsBatchSchema } }
			},
			responses: {
				'200': {
					description: 'Success',
					content: { 'application/json': { schema: foodLabelsBatchResponseSchema } }
				},
				'400': res400,
				'401': res401
			}
		}
	},
	'/api/foods/{id}/labels': {
		get: {
			operationId: 'getFoodLabels',
			tags: ['Foods'],
			description: "List a food's labels with their source and confidence.",
			requestParams: { path: uuidPathId },
			responses: {
				'200': {
					description: 'Success',
					content: { 'application/json': { schema: foodLabelsResponseSchema } }
				},
				'400': res400,
				'401': res401,
				'404': res404
			}
		},
		put: {
			operationId: 'setFoodLabels',
			tags: ['Foods'],
			description:
				"Replace (or with `mode=extend`, add to) a food's labels for one source (default `user`). Labels are normalized server-side and must be general en_US nouns describing what the food physically is. A `user` write moves the food's last-write-wins clock: send `X-Client-Edited-At` like any other offline edit, and a 409 means a newer edit already landed.",
			requestParams: { path: uuidPathId },
			requestBody: {
				required: true,
				content: { 'application/json': { schema: foodLabelsSetSchema } }
			},
			responses: {
				'200': {
					description: 'Success',
					content: { 'application/json': { schema: foodLabelsSetResponseSchema } }
				},
				'400': res400,
				'401': res401,
				'404': res404,
				'409': res409
			}
		}
	},
	'/api/foods/{id}': {
		get: {
			operationId: 'getFood',
			tags: ['Foods'],
			description: 'Get a single food by ID.',
			requestParams: { path: uuidPathId },
			responses: {
				'200': {
					description: 'Success',
					content: { 'application/json': { schema: foodResponseSchema } }
				},
				'401': res401,
				'404': res404
			}
		},
		patch: {
			operationId: 'updateFood',
			tags: ['Foods'],
			description: 'Update a food in the personal database.',
			requestParams: { path: uuidPathId },
			requestBody: {
				required: true,
				content: { 'application/json': { schema: foodUpdateSchema } }
			},
			responses: {
				'200': {
					description: 'Success',
					content: { 'application/json': { schema: foodResponseSchema } }
				},
				'400': res400,
				'401': res401,
				'404': res404
			}
		},
		delete: {
			operationId: 'deleteFood',
			tags: ['Foods'],
			description:
				'Delete a food. Pass force=true to delete even if diary entries or recipes reference it. Refused with 409 even with force when the food is the only ingredient of a recipe (see lastIngredientRecipes) or is a supplement ingredient.',
			requestParams: {
				path: uuidPathId,
				query: z.object({ force: z.boolean().optional() })
			},
			responses: {
				'204': res204,
				'401': res401,
				'409': res409
			}
		}
	},
	'/api/foods/{id}/usage': {
		get: {
			operationId: 'getFoodUsage',
			tags: ['Foods'],
			description:
				'Where a food is used: the diary entries logging it (newest first, at most 200, with the total count), and the recipes and supplements that use it as an ingredient.',
			requestParams: { path: uuidPathId },
			responses: {
				'200': {
					description: 'Success',
					content: { 'application/json': { schema: foodUsageResponseSchema } }
				},
				'401': res401,
				'404': res404
			}
		}
	},
	'/api/foods/{id}/enrich': {
		post: {
			operationId: 'enrichFood',
			tags: ['Foods'],
			description:
				"Look up the food's barcode in Open Food Facts now and merge the product in with the same rules as the background run: Nutri-Score and NOVA group are taken from Open Food Facts, while ingredients, additives, extended nutrients (scaled to the food's serving) and the image are only filled in where the food has none. Name, brand, serving and core macros never change, and the write does not move the food's last-write-wins clock (`updatedAt`), only `serverModifiedAt`. A definite answer is a 200 with the food and an `outcome`: `updated`, `unchanged`, or `not_found` (Open Food Facts does not know the barcode; `offCheckedAt` is still set). Failures carry a machine-readable `code`: 400 `no_barcode`, 404 `food_not_found` (also when the food was deleted during the lookup), 409 `food_changed` (the food was edited during the lookup), 502 `off_invalid_response` (Open Food Facts answered with a product that could not be read; nothing is recorded), 503 `off_unavailable` (retry later). Shares the Open Food Facts rate limit (30 lookups per minute) with the barcode lookup.",
			requestParams: { path: uuidPathId },
			responses: {
				'200': {
					description: 'Success',
					content: { 'application/json': { schema: foodEnrichResponseSchema } }
				},
				'400': {
					description: 'Invalid id, or the food has no barcode (`no_barcode`)',
					content: { 'application/json': { schema: foodEnrichErrorResponseSchema } }
				},
				'401': res401,
				'404': {
					description: 'Food not found, or deleted during the lookup (`food_not_found`)',
					content: { 'application/json': { schema: foodEnrichErrorResponseSchema } }
				},
				'409': {
					description: 'The food was edited during the lookup (`food_changed`)',
					content: { 'application/json': { schema: foodEnrichErrorResponseSchema } }
				},
				'429': res429,
				'502': {
					description: 'Open Food Facts answered with a product that could not be read',
					content: { 'application/json': { schema: foodEnrichErrorResponseSchema } }
				},
				'503': {
					description: 'Open Food Facts is unavailable',
					headers: {
						'Retry-After': {
							description: 'Seconds Open Food Facts asked to wait, when it said so.',
							schema: { type: 'integer' as const, minimum: 1 }
						}
					},
					content: { 'application/json': { schema: foodEnrichErrorResponseSchema } }
				}
			}
		}
	},

	// ── Entries ───────────────────────────────────────────
	'/api/entries': {
		get: {
			operationId: 'listEntries',
			tags: ['Entries'],
			description: 'List diary entries for a given date.',
			requestParams: {
				query: z.object({ date: z.string().date() })
			},
			responses: {
				'200': {
					description: 'Success',
					content: { 'application/json': { schema: entriesListResponseSchema } }
				},
				'400': res400,
				'401': res401
			}
		},
		post: {
			operationId: 'createEntry',
			tags: ['Entries'],
			description: 'Log a food entry.',
			requestBody: {
				required: true,
				content: { 'application/json': { schema: entryCreateSchema } }
			},
			responses: {
				'201': {
					description: 'Created',
					content: { 'application/json': { schema: entryResponseSchema } }
				},
				'400': res400,
				'401': res401
			}
		}
	},
	'/api/entries/copy': {
		post: {
			operationId: 'copyEntries',
			tags: ['Entries'],
			description: 'Copy all diary entries from one date to another.',
			requestParams: {
				query: z.object({
					fromDate: z.string().date(),
					toDate: z.string().date()
				})
			},
			responses: {
				'200': {
					description: 'Success',
					content: { 'application/json': { schema: entriesCopyResponseSchema } }
				},
				'400': res400,
				'401': res401
			}
		}
	},
	'/api/entries/range': {
		get: {
			operationId: 'getEntriesRange',
			tags: ['Entries'],
			description: 'Get diary entries for a date range.',
			requestParams: {
				query: analyticsDateRangeSchema
			},
			responses: {
				'200': {
					description: 'Success',
					content: { 'application/json': { schema: entriesRangeResponseSchema } }
				},
				'400': res400,
				'401': res401
			}
		}
	},
	'/api/entries/{id}': {
		patch: {
			operationId: 'updateEntry',
			tags: ['Entries'],
			description: 'Update a diary entry.',
			requestParams: { path: uuidPathId },
			requestBody: {
				required: true,
				content: { 'application/json': { schema: entryUpdateSchema } }
			},
			responses: {
				'200': {
					description: 'Success',
					content: { 'application/json': { schema: entryResponseSchema } }
				},
				'400': res400,
				'401': res401,
				'404': res404
			}
		},
		delete: {
			operationId: 'deleteEntry',
			tags: ['Entries'],
			description: 'Delete a diary entry.',
			requestParams: { path: uuidPathId },
			responses: {
				'204': res204,
				'401': res401
			}
		}
	},

	// ── Recipes ───────────────────────────────────────────
	'/api/recipes': {
		get: {
			operationId: 'listRecipes',
			tags: ['Recipes'],
			description:
				'List recipes. A `q` query matches the name, then the English labels (so "soup" finds "Gerstensuppe" once labelled). `minLabels=n` returns only recipes carrying fewer than n labels (1 = unlabelled). Every recipe carries its `labels`.',
			requestParams: {
				query: paginationSchema.extend({
					q: z.string().optional(),
					minLabels: z
						.number()
						.int()
						.min(1)
						.max(20)
						.optional()
						.describe('Only recipes carrying fewer than this many labels.'),
					unlabeled: z.boolean().optional().describe('Same as minLabels=1.')
				})
			},
			responses: {
				'200': {
					description: 'Success',
					content: { 'application/json': { schema: recipesListResponseSchema } }
				},
				'401': res401
			}
		},
		post: {
			operationId: 'createRecipe',
			tags: ['Recipes'],
			description:
				'Create a new recipe. Optional `steps` are ordered cooking instructions ({ text, imageUrl? }, up to 50).',
			requestBody: {
				required: true,
				content: { 'application/json': { schema: recipeCreateSchema } }
			},
			responses: {
				'201': {
					description: 'Created',
					content: { 'application/json': { schema: recipeResponseSchema } }
				},
				'400': res400,
				'401': res401
			}
		}
	},
	'/api/recipes/{id}': {
		get: {
			operationId: 'getRecipe',
			tags: ['Recipes'],
			description:
				'Get a single recipe by ID, including its ingredients and its ordered cooking steps (an empty array when it has none).',
			requestParams: { path: uuidPathId },
			responses: {
				'200': {
					description: 'Success',
					content: { 'application/json': { schema: recipeResponseSchema } }
				},
				'401': res401,
				'404': res404
			}
		},
		patch: {
			operationId: 'updateRecipe',
			tags: ['Recipes'],
			description:
				'Update a recipe. `ingredients` and `steps` each replace the whole list when present (an empty `steps` list clears them) and leave it unchanged when omitted.',
			requestParams: { path: uuidPathId },
			requestBody: {
				required: true,
				content: { 'application/json': { schema: recipeUpdateSchema } }
			},
			responses: {
				'200': {
					description: 'Success',
					content: { 'application/json': { schema: recipeResponseSchema } }
				},
				'400': res400,
				'401': res401,
				'404': res404
			}
		},
		delete: {
			operationId: 'deleteRecipe',
			tags: ['Recipes'],
			description:
				'Delete a recipe. Fails with 409 while diary entries log it; list them with GET /api/recipes/{id}/usage, remove or change them, then delete the recipe. The force parameter is deprecated and only kept for shipped app builds.',
			requestParams: {
				path: uuidPathId,
				query: z.object({
					force: z.boolean().optional().meta({
						deprecated: true,
						description:
							'Deprecated: deletes the diary entries that log the recipe along with it. Clients no longer offer this; remove the entries explicitly instead.',
						'x-sunset': '2027-03-31'
					})
				})
			},
			responses: {
				'204': res204,
				'401': res401,
				'409': res409
			}
		}
	},
	'/api/recipes/labels': {
		post: {
			operationId: 'setRecipeLabelsBatch',
			tags: ['Recipes'],
			description:
				'Batch-write labels for up to 100 recipes, with the same rules as the food batch: `mode=replace` (default) swaps out the rows written by `source`, `mode=extend` only adds, the 20-per-recipe cap is hard (overflow is reported per item as `dropped`) and results are per item so one unknown id does not fail the sweep. The label vocabulary is shared with foods (GET /api/foods/labels).',
			requestBody: {
				required: true,
				content: { 'application/json': { schema: recipeLabelsBatchSchema } }
			},
			responses: {
				'200': {
					description: 'Success',
					content: { 'application/json': { schema: recipeLabelsBatchResponseSchema } }
				},
				'400': res400,
				'401': res401
			}
		}
	},
	'/api/recipes/{id}/labels': {
		get: {
			operationId: 'getRecipeLabels',
			tags: ['Recipes'],
			description: "List a recipe's labels with their source and confidence.",
			requestParams: { path: uuidPathId },
			responses: {
				'200': {
					description: 'Success',
					content: { 'application/json': { schema: recipeLabelsResponseSchema } }
				},
				'400': res400,
				'401': res401,
				'404': res404
			}
		},
		put: {
			operationId: 'setRecipeLabels',
			tags: ['Recipes'],
			description:
				"Replace (or with `mode=extend`, add to) a recipe's labels for one source (default `user`), exactly like a food's. Labels are normalized server-side and must be general en_US nouns describing what the dish physically is. A `user` write moves the recipe's last-write-wins clock: send `X-Client-Edited-At` like any other offline edit, and a 409 means a newer edit already landed.",
			requestParams: { path: uuidPathId },
			requestBody: {
				required: true,
				content: { 'application/json': { schema: recipeLabelsSetSchema } }
			},
			responses: {
				'200': {
					description: 'Success',
					content: { 'application/json': { schema: recipeLabelsSetResponseSchema } }
				},
				'400': res400,
				'401': res401,
				'404': res404,
				'409': res409
			}
		}
	},
	'/api/recipes/{id}/usage': {
		get: {
			operationId: 'getRecipeUsage',
			tags: ['Recipes'],
			description:
				'Where a recipe is logged: the diary entries referencing it, newest first (at most 200, with the total count).',
			requestParams: { path: uuidPathId },
			responses: {
				'200': {
					description: 'Success',
					content: { 'application/json': { schema: recipeUsageResponseSchema } }
				},
				'401': res401,
				'404': res404
			}
		}
	},

	// ── Supplements ───────────────────────────────────────
	'/api/supplements': {
		get: {
			operationId: 'listSupplements',
			tags: ['Supplements'],
			description: 'List supplements. Pass all=true to include inactive ones.',
			requestParams: {
				query: z.object({ all: z.boolean().optional() })
			},
			responses: {
				'200': {
					description: 'Success',
					content: { 'application/json': { schema: supplementsListResponseSchema } }
				},
				'401': res401
			}
		},
		post: {
			operationId: 'createSupplement',
			tags: ['Supplements'],
			description: 'Create a new supplement.',
			requestBody: {
				required: true,
				content: { 'application/json': { schema: supplementCreateSchema } }
			},
			responses: {
				'201': {
					description: 'Created',
					content: { 'application/json': { schema: supplementResponseSchema } }
				},
				'400': res400,
				'401': res401
			}
		}
	},
	'/api/supplements/today': {
		get: {
			operationId: 'getTodaySupplementChecklist',
			tags: ['Supplements'],
			description: "Get today's supplement checklist.",
			responses: {
				'200': {
					description: 'Success',
					content: { 'application/json': { schema: supplementChecklistResponseSchema } }
				},
				'401': res401
			}
		}
	},
	'/api/supplements/history': {
		get: {
			operationId: 'getSupplementHistory',
			tags: ['Supplements'],
			description: 'Get supplement log history.',
			requestParams: {
				query: z.object({
					from: z.string().date().optional(),
					to: z.string().date().optional()
				})
			},
			responses: {
				'200': {
					description: 'Success',
					content: { 'application/json': { schema: supplementHistoryResponseSchema } }
				},
				'400': res400,
				'401': res401
			}
		}
	},
	'/api/supplements/{id}': {
		get: {
			operationId: 'getSupplement',
			tags: ['Supplements'],
			description: 'Get a single supplement by ID.',
			requestParams: { path: uuidPathId },
			responses: {
				'200': {
					description: 'Success',
					content: { 'application/json': { schema: supplementResponseSchema } }
				},
				'401': res401,
				'404': res404
			}
		},
		patch: {
			operationId: 'updateSupplement',
			tags: ['Supplements'],
			description: 'Update a supplement.',
			requestParams: { path: uuidPathId },
			requestBody: {
				required: true,
				content: { 'application/json': { schema: supplementUpdateSchema } }
			},
			responses: {
				'200': {
					description: 'Success',
					content: { 'application/json': { schema: supplementResponseSchema } }
				},
				'400': res400,
				'401': res401,
				'404': res404
			}
		},
		delete: {
			operationId: 'deleteSupplement',
			tags: ['Supplements'],
			description: 'Delete a supplement.',
			requestParams: { path: uuidPathId },
			responses: {
				'204': res204,
				'401': res401
			}
		}
	},
	'/api/supplements/{id}/log': {
		post: {
			operationId: 'logSupplement',
			tags: ['Supplements'],
			description: 'Log a supplement as taken today.',
			requestParams: { path: uuidPathId },
			requestBody: {
				required: true,
				content: { 'application/json': { schema: supplementLogSchema } }
			},
			responses: {
				'201': {
					description: 'Created',
					content: { 'application/json': { schema: supplementLogResponseSchema } }
				},
				'401': res401,
				'404': res404
			}
		},
		delete: {
			operationId: 'unlogSupplement',
			tags: ['Supplements'],
			description:
				'Remove a supplement log entry for the date given in the date query parameter. Same operation as DELETE /api/supplements/{id}/log/{date}.',
			requestParams: {
				path: uuidPathId,
				query: z.object({ date: z.string().date() })
			},
			responses: {
				'204': res204,
				'400': res400,
				'401': res401
			}
		}
	},
	'/api/supplements/{id}/log/{date}': {
		delete: {
			operationId: 'unlogSupplementForDate',
			tags: ['Supplements'],
			description: 'Remove a supplement log entry for a specific date.',
			requestParams: {
				path: z.object({ id: z.string().uuid(), date: z.string().date() })
			},
			responses: {
				'204': res204,
				'401': res401
			}
		}
	},
	'/api/supplements/{date}/checklist': {
		get: {
			operationId: 'getSupplementChecklist',
			tags: ['Supplements'],
			description: 'Get supplement checklist for a specific date.',
			requestParams: {
				path: z.object({ date: z.string().date() })
			},
			responses: {
				'200': {
					description: 'Success',
					content: { 'application/json': { schema: supplementChecklistResponseSchema } }
				},
				'401': res401
			}
		}
	},

	// ── Reminders ─────────────────────────────────────────
	'/api/reminders': {
		get: {
			operationId: 'listReminders',
			tags: ['Reminders'],
			description: 'List logging reminders (weight, meal, sleep).',
			responses: {
				'200': {
					description: 'Success',
					content: { 'application/json': { schema: remindersListResponseSchema } }
				},
				'401': res401
			}
		},
		post: {
			operationId: 'createReminder',
			tags: ['Reminders'],
			description: 'Create a new logging reminder.',
			requestBody: {
				required: true,
				content: { 'application/json': { schema: reminderCreateSchema } }
			},
			responses: {
				'201': {
					description: 'Created',
					content: { 'application/json': { schema: reminderResponseSchema } }
				},
				'400': res400,
				'401': res401
			}
		}
	},
	'/api/reminders/{id}': {
		get: {
			operationId: 'getReminder',
			tags: ['Reminders'],
			description: 'Get a single reminder by ID.',
			requestParams: { path: uuidPathId },
			responses: {
				'200': {
					description: 'Success',
					content: { 'application/json': { schema: reminderResponseSchema } }
				},
				'401': res401,
				'404': res404
			}
		},
		patch: {
			operationId: 'updateReminder',
			tags: ['Reminders'],
			description: 'Update a logging reminder.',
			requestParams: { path: uuidPathId },
			requestBody: {
				required: true,
				content: { 'application/json': { schema: reminderUpdateSchema } }
			},
			responses: {
				'200': {
					description: 'Success',
					content: { 'application/json': { schema: reminderResponseSchema } }
				},
				'400': res400,
				'401': res401,
				'404': res404,
				'409': res409
			}
		},
		delete: {
			operationId: 'deleteReminder',
			tags: ['Reminders'],
			description: 'Delete a logging reminder.',
			requestParams: { path: uuidPathId },
			responses: {
				'204': res204,
				'401': res401,
				'409': res409
			}
		}
	},

	// ── Weight ────────────────────────────────────────────
	'/api/weight': {
		get: {
			operationId: 'listWeightEntries',
			tags: ['Weight'],
			description:
				'Returns weight entries. When from/to query params are provided, returns trend data instead.',
			requestParams: {
				query: z.object({
					from: z.string().date().optional(),
					to: z.string().date().optional()
				})
			},
			responses: {
				'200': {
					description: 'Weight entries or trend data',
					content: {
						'application/json': {
							schema: z.union([weightEntriesResponseSchema, weightTrendResponseSchema])
						}
					}
				},
				'401': res401
			}
		},
		post: {
			operationId: 'createWeightEntry',
			tags: ['Weight'],
			description: 'Log a new weight measurement.',
			requestBody: {
				required: true,
				content: { 'application/json': { schema: weightCreateSchema } }
			},
			responses: {
				'201': {
					description: 'Created',
					content: { 'application/json': { schema: weightEntryResponseSchema } }
				},
				'400': res400,
				'401': res401
			}
		}
	},
	'/api/weight/latest': {
		get: {
			operationId: 'getLatestWeight',
			tags: ['Weight'],
			description: 'Get the most recent weight entry.',
			responses: {
				'200': {
					description: 'Success',
					content: { 'application/json': { schema: weightLatestResponseSchema } }
				},
				'401': res401
			}
		}
	},
	'/api/weight/{id}': {
		patch: {
			operationId: 'updateWeightEntry',
			tags: ['Weight'],
			description: 'Update a weight entry.',
			requestParams: { path: uuidPathId },
			requestBody: {
				required: true,
				content: { 'application/json': { schema: weightUpdateSchema } }
			},
			responses: {
				'200': {
					description: 'Success',
					content: { 'application/json': { schema: weightEntryResponseSchema } }
				},
				'400': res400,
				'401': res401,
				'404': res404
			}
		},
		delete: {
			operationId: 'deleteWeightEntry',
			tags: ['Weight'],
			description: 'Delete a weight entry.',
			requestParams: { path: uuidPathId },
			responses: {
				'204': res204,
				'401': res401,
				'404': res404
			}
		}
	},

	// ── Meal plan ─────────────────────────────────────────
	'/api/meal-plan': {
		get: {
			operationId: 'listPlannedMeals',
			tags: ['Meal plan'],
			description:
				'Returns the planned meals from one day to another, both included (at most 400 days), with name and nutrition per serving resolved.',
			requestParams: { query: z.object({ from: z.iso.date(), to: z.iso.date() }) },
			responses: {
				'200': {
					description: 'Planned meals',
					content: { 'application/json': { schema: mealPlanResponseSchema } }
				},
				'400': res400,
				'401': res401
			}
		},
		post: {
			operationId: 'upsertPlannedMeal',
			tags: ['Meal plan'],
			description:
				'Create or replace a planned meal: a food, a recipe, or a name with an optional estimate. The client may supply the id so retries land on the same row.',
			requestBody: {
				required: true,
				content: { 'application/json': { schema: plannedMealUpsertSchema } }
			},
			responses: {
				'201': {
					description: 'Created or replaced',
					content: { 'application/json': { schema: plannedMealResponseSchema } }
				},
				'400': res400,
				'401': res401,
				'404': res404,
				'409': res409
			}
		}
	},
	'/api/meal-plan/{id}': {
		patch: {
			operationId: 'updatePlannedMeal',
			tags: ['Meal plan'],
			description: 'Update a planned meal. A new food, recipe or name replaces the one it had.',
			requestParams: { path: uuidPathId },
			requestBody: {
				required: true,
				content: { 'application/json': { schema: plannedMealUpdateSchema } }
			},
			responses: {
				'200': {
					description: 'Success',
					content: { 'application/json': { schema: plannedMealResponseSchema } }
				},
				'400': res400,
				'401': res401,
				'404': res404,
				'409': res409
			}
		},
		delete: {
			operationId: 'deletePlannedMeal',
			tags: ['Meal plan'],
			description: 'Delete a planned meal. A diary entry logged from it stays.',
			requestParams: { path: uuidPathId },
			responses: {
				'204': res204,
				'400': res400,
				'401': res401,
				'404': res404,
				'409': res409
			}
		}
	},

	// ── Shopping list ─────────────────────────────────────
	'/api/shopping': {
		get: {
			operationId: 'getShoppingList',
			tags: ['Shopping list'],
			description:
				'Returns the shopping list and what it remembers per food name (`name:`) and brand (`brand:`).',
			responses: {
				'200': {
					description: 'Shopping list',
					content: { 'application/json': { schema: shoppingListResponseSchema } }
				},
				'401': res401
			}
		}
	},
	'/api/shopping/items': {
		post: {
			operationId: 'upsertShoppingItem',
			tags: ['Shopping list'],
			description:
				'Create or replace an item. The client may supply the id so retries land on the same row.',
			requestBody: {
				required: true,
				content: { 'application/json': { schema: shoppingItemUpsertSchema } }
			},
			responses: {
				'201': {
					description: 'Created or replaced',
					content: { 'application/json': { schema: shoppingItemResponseSchema } }
				},
				'400': res400,
				'401': res401,
				'404': res404,
				'409': res409
			}
		}
	},
	'/api/shopping/items/{id}': {
		patch: {
			operationId: 'updateShoppingItem',
			tags: ['Shopping list'],
			description: 'Update an item, for example to tick it off.',
			requestParams: { path: uuidPathId },
			requestBody: {
				required: true,
				content: { 'application/json': { schema: shoppingItemUpdateSchema } }
			},
			responses: {
				'200': {
					description: 'Success',
					content: { 'application/json': { schema: shoppingItemResponseSchema } }
				},
				'400': res400,
				'401': res401,
				'404': res404,
				'409': res409
			}
		},
		delete: {
			operationId: 'deleteShoppingItem',
			tags: ['Shopping list'],
			description: 'Delete an item.',
			requestParams: { path: uuidPathId },
			responses: {
				'204': res204,
				'400': res400,
				'401': res401,
				'404': res404,
				'409': res409
			}
		}
	},
	'/api/shopping/prefs': {
		put: {
			operationId: 'setShoppingPref',
			tags: ['Shopping list'],
			description:
				'Remember something about a food name or brand: another name, its department, or that it is in the pantry. An absent field keeps its value, null clears it.',
			requestBody: {
				required: true,
				content: { 'application/json': { schema: shoppingPrefSetSchema } }
			},
			responses: {
				'200': {
					description: 'Success',
					content: { 'application/json': { schema: shoppingPrefResponseSchema } }
				},
				'400': res400,
				'401': res401,
				'404': res404,
				'409': res409
			}
		}
	},

	// ── Fasting ───────────────────────────────────────────
	'/api/fasts': {
		get: {
			operationId: 'listFastingSessions',
			tags: ['Fasting'],
			description:
				'Returns completed fasting sessions, newest first. from/to filter on the start instant.',
			requestParams: {
				query: z.object({
					from: z.string().datetime({ offset: true }).optional(),
					to: z.string().datetime({ offset: true }).optional(),
					limit: z.coerce.number().int().min(1).max(500).optional()
				})
			},
			responses: {
				'200': {
					description: 'Fasting sessions',
					content: { 'application/json': { schema: fastingSessionsResponseSchema } }
				},
				'401': res401
			}
		},
		post: {
			operationId: 'upsertFastingSession',
			tags: ['Fasting'],
			description:
				'Create or replace a completed fasting session. The client may supply the id so retries and pre-upload edits land on the same row.',
			requestBody: {
				required: true,
				content: { 'application/json': { schema: fastingSessionUpsertSchema } }
			},
			responses: {
				'201': {
					description: 'Created or replaced',
					content: { 'application/json': { schema: fastingSessionResponseSchema } }
				},
				'400': res400,
				'401': res401,
				'409': res409
			}
		}
	},
	'/api/fasts/{id}': {
		patch: {
			operationId: 'updateFastingSession',
			tags: ['Fasting'],
			description: 'Update a completed fasting session.',
			requestParams: { path: uuidPathId },
			requestBody: {
				required: true,
				content: { 'application/json': { schema: fastingSessionUpdateSchema } }
			},
			responses: {
				'200': {
					description: 'Success',
					content: { 'application/json': { schema: fastingSessionResponseSchema } }
				},
				'400': res400,
				'401': res401,
				'404': res404,
				'409': res409
			}
		},
		delete: {
			operationId: 'deleteFastingSession',
			tags: ['Fasting'],
			description: 'Delete a completed fasting session.',
			requestParams: { path: uuidPathId },
			responses: {
				'204': res204,
				'401': res401,
				'404': res404,
				'409': res409
			}
		}
	},

	// ── Training ──────────────────────────────────────────
	'/api/training/sessions': {
		get: {
			operationId: 'listTrainingSessions',
			tags: ['Training'],
			description: 'Returns the workouts, newest first, a running one (endedAt null) included.',
			requestParams: { query: trainingSessionsQuerySchema },
			responses: {
				'200': {
					description: 'Success',
					content: { 'application/json': { schema: trainingSessionsResponseSchema } }
				},
				'400': res400,
				'401': res401
			}
		}
	},
	'/api/training/sessions/{id}': {
		put: {
			operationId: 'putTrainingSession',
			tags: ['Training'],
			description:
				'Creates or replaces a workout under the id the client made. The later X-Client-Edited-At wins.',
			requestParams: { path: uuidPathId },
			requestBody: {
				required: true,
				content: { 'application/json': { schema: trainingSessionWriteSchema } }
			},
			responses: {
				'200': {
					description: 'Created or replaced',
					content: { 'application/json': { schema: trainingSessionResponseSchema } }
				},
				'400': res400,
				'401': res401,
				'409': res409
			}
		},
		delete: {
			operationId: 'deleteTrainingSession',
			tags: ['Training'],
			description: 'Deletes a workout.',
			requestParams: { path: uuidPathId },
			responses: {
				'204': res204,
				'401': res401,
				'404': res404,
				'409': res409
			}
		}
	},
	'/api/training/plans': {
		get: {
			operationId: 'listTrainingPlans',
			tags: ['Training'],
			description: 'Returns the training plans.',
			responses: {
				'200': {
					description: 'Success',
					content: { 'application/json': { schema: trainingPlansResponseSchema } }
				},
				'401': res401
			}
		}
	},
	'/api/training/plans/{id}': {
		put: {
			operationId: 'putTrainingPlan',
			tags: ['Training'],
			description:
				'Creates or replaces a training plan under the id the client made. The later X-Client-Edited-At wins.',
			requestParams: { path: uuidPathId },
			requestBody: {
				required: true,
				content: { 'application/json': { schema: trainingPlanWriteSchema } }
			},
			responses: {
				'200': {
					description: 'Created or replaced',
					content: { 'application/json': { schema: trainingPlanResponseSchema } }
				},
				'400': res400,
				'401': res401,
				'409': res409
			}
		},
		delete: {
			operationId: 'deleteTrainingPlan',
			tags: ['Training'],
			description: 'Deletes a training plan.',
			requestParams: { path: uuidPathId },
			responses: {
				'204': res204,
				'401': res401,
				'404': res404,
				'409': res409
			}
		}
	},
	'/api/training/goals': {
		get: {
			operationId: 'listTrainingGoals',
			tags: ['Training'],
			description: 'Returns the goal periods, the latest start first.',
			responses: {
				'200': {
					description: 'Success',
					content: { 'application/json': { schema: trainingGoalsResponseSchema } }
				},
				'401': res401
			}
		}
	},
	'/api/training/goals/{id}': {
		put: {
			operationId: 'putTrainingGoal',
			tags: ['Training'],
			description:
				'Creates or replaces a goal period under the id the client made. The later X-Client-Edited-At wins.',
			requestParams: { path: uuidPathId },
			requestBody: {
				required: true,
				content: { 'application/json': { schema: trainingGoalWriteSchema } }
			},
			responses: {
				'200': {
					description: 'Created or replaced',
					content: { 'application/json': { schema: trainingGoalResponseSchema } }
				},
				'400': res400,
				'401': res401,
				'409': res409
			}
		},
		delete: {
			operationId: 'deleteTrainingGoal',
			tags: ['Training'],
			description: 'Deletes a goal period.',
			requestParams: { path: uuidPathId },
			responses: {
				'204': res204,
				'401': res401,
				'404': res404,
				'409': res409
			}
		}
	},
	'/api/training/exercises': {
		get: {
			operationId: 'listTrainingExercises',
			tags: ['Training'],
			description: "Returns the user's own exercises; the catalogue ships with the apps.",
			responses: {
				'200': {
					description: 'Success',
					content: { 'application/json': { schema: trainingExercisesResponseSchema } }
				},
				'401': res401
			}
		}
	},
	'/api/training/exercises/{id}': {
		put: {
			operationId: 'putTrainingExercise',
			tags: ['Training'],
			description:
				'Creates or replaces an own exercise under the id the client made. The later X-Client-Edited-At wins.',
			requestParams: { path: uuidPathId },
			requestBody: {
				required: true,
				content: { 'application/json': { schema: trainingExerciseWriteSchema } }
			},
			responses: {
				'200': {
					description: 'Created or replaced',
					content: { 'application/json': { schema: trainingExerciseResponseSchema } }
				},
				'400': res400,
				'401': res401,
				'409': res409
			}
		},
		delete: {
			operationId: 'deleteTrainingExercise',
			tags: ['Training'],
			description: 'Deletes an own exercise.',
			requestParams: { path: uuidPathId },
			responses: {
				'204': res204,
				'401': res401,
				'404': res404,
				'409': res409
			}
		}
	},
	'/api/training/measurements': {
		get: {
			operationId: 'listTrainingMeasurements',
			tags: ['Training'],
			description: 'Returns the range of motion measurements, newest first.',
			responses: {
				'200': {
					description: 'Success',
					content: { 'application/json': { schema: trainingMeasurementsResponseSchema } }
				},
				'401': res401
			}
		}
	},
	'/api/training/measurements/{id}': {
		put: {
			operationId: 'putTrainingMeasurement',
			tags: ['Training'],
			description:
				'Creates or replaces a measurement under the id the client made. The later X-Client-Edited-At wins.',
			requestParams: { path: uuidPathId },
			requestBody: {
				required: true,
				content: { 'application/json': { schema: trainingMeasurementWriteSchema } }
			},
			responses: {
				'200': {
					description: 'Created or replaced',
					content: { 'application/json': { schema: trainingMeasurementResponseSchema } }
				},
				'400': res400,
				'401': res401,
				'409': res409
			}
		},
		delete: {
			operationId: 'deleteTrainingMeasurement',
			tags: ['Training'],
			description: 'Deletes a measurement.',
			requestParams: { path: uuidPathId },
			responses: {
				'204': res204,
				'401': res401,
				'404': res404,
				'409': res409
			}
		}
	},

	// ── Stats ─────────────────────────────────────────────
	'/api/stats/daily': {
		get: {
			operationId: 'getDailyStats',
			tags: ['Stats'],
			description: 'Get daily nutrition totals for a date range.',
			requestParams: {
				query: analyticsDateRangeSchema
			},
			responses: {
				'200': {
					description: 'Success',
					content: { 'application/json': { schema: dailyStatsResponseSchema } }
				},
				'400': res400,
				'401': res401
			}
		}
	},
	'/api/stats/weekly': {
		get: {
			operationId: 'getWeeklyStats',
			tags: ['Stats'],
			description: 'Get average daily nutrition over the past 7 days.',
			responses: {
				'200': {
					description: 'Success',
					content: { 'application/json': { schema: weeklyStatsResponseSchema } }
				},
				'401': res401
			}
		}
	},
	'/api/stats/monthly': {
		get: {
			operationId: 'getMonthlyStats',
			tags: ['Stats'],
			description: 'Get average daily nutrition over the past 30 days.',
			responses: {
				'200': {
					description: 'Success',
					content: { 'application/json': { schema: monthlyStatsResponseSchema } }
				},
				'401': res401
			}
		}
	},
	'/api/stats/meal-breakdown': {
		get: {
			operationId: 'getMealBreakdown',
			tags: ['Stats'],
			description: 'Get nutrition totals broken down by meal type.',
			requestParams: {
				query: z.object({
					date: z.string().date().optional(),
					startDate: z.string().date().optional(),
					endDate: z.string().date().optional()
				})
			},
			responses: {
				'200': {
					description: 'Success',
					content: { 'application/json': { schema: mealBreakdownResponseSchema } }
				},
				'400': res400,
				'401': res401
			}
		}
	},
	'/api/stats/top-foods': {
		get: {
			operationId: 'getTopFoods',
			tags: ['Stats'],
			description:
				'Get most frequently logged foods (supplements left out), or with sort set to a macro, the foods and supplements contributing the most of it in total. Macros are per logged entry on average.',
			requestParams: {
				query: z.object({
					days: z.number().int().optional(),
					limit: z.number().int().optional(),
					sort: topFoodsSortSchema.optional()
				})
			},
			responses: {
				'200': {
					description: 'Success',
					content: { 'application/json': { schema: topFoodsResponseSchema } }
				},
				'401': res401
			}
		}
	},
	'/api/recaps': {
		get: {
			operationId: 'getRecaps',
			tags: ['Recaps'],
			description:
				"The years with a year in review, newest first. A year appears from its 31 December (the user's time zone) when at least 60 of its days are logged.",
			responses: {
				'200': {
					description: 'Success',
					content: { 'application/json': { schema: recapsResponseSchema } }
				},
				'401': res401
			}
		}
	},
	'/api/recaps/{year}': {
		get: {
			operationId: 'getRecap',
			tags: ['Recaps'],
			description:
				'The year in review of a year. It is calculated and stored on the first call, follows late edits until 7 January of the next year and never changes after that. 404 before it unlocks or with too few logged days.',
			requestParams: { path: recapPathYear },
			responses: {
				'200': {
					description: 'Success',
					content: { 'application/json': { schema: recapResponseSchema } }
				},
				'400': res400,
				'401': res401,
				'404': res404
			}
		},
		patch: {
			operationId: 'updateRecap',
			tags: ['Recaps'],
			description:
				'Choose what the share card of a stored review carries. 404 for a year without a stored review.',
			requestParams: { path: recapPathYear },
			requestBody: {
				required: true,
				content: { 'application/json': { schema: recapUpdateSchema } }
			},
			responses: {
				'200': {
					description: 'Success',
					content: { 'application/json': { schema: recapUpdateResponseSchema } }
				},
				'400': res400,
				'401': res401,
				'404': res404
			}
		}
	},
	'/api/stats/streaks': {
		get: {
			operationId: 'getStreaks',
			tags: ['Stats'],
			description: 'Get current and longest logging streaks.',
			responses: {
				'200': {
					description: 'Success',
					content: { 'application/json': { schema: streaksResponseSchema } }
				},
				'401': res401
			}
		}
	},
	'/api/stats/calendar': {
		get: {
			operationId: 'getCalendar',
			tags: ['Stats'],
			description: 'Get calendar view of logged days for a month.',
			requestParams: {
				query: z.object({ month: z.string() })
			},
			responses: {
				'200': {
					description: 'Success',
					content: { 'application/json': { schema: calendarResponseSchema } }
				},
				'400': res400,
				'401': res401
			}
		}
	},

	// ── Day Properties ────────────────────────────────────
	'/api/day-properties': {
		get: {
			operationId: 'getDayProperties',
			tags: ['DayProperties'],
			description:
				'Get day properties for a single date or a date range. Use date for single day, startDate/endDate for range.',
			requestParams: {
				query: z.object({
					date: z.string().date().optional(),
					startDate: z.string().date().optional(),
					endDate: z.string().date().optional()
				})
			},
			responses: {
				'200': {
					description: 'Day properties or range of day properties',
					content: {
						'application/json': {
							schema: z.union([dayPropertiesResponseSchema, dayPropertiesRangeResponseSchema])
						}
					}
				},
				'400': res400,
				'401': res401
			}
		},
		put: {
			operationId: 'setDayProperties',
			tags: ['DayProperties'],
			description: 'Set day properties (e.g. mark as fasting day).',
			requestBody: {
				required: true,
				content: { 'application/json': { schema: dayPropertiesSetSchema } }
			},
			responses: {
				'200': {
					description: 'Success',
					content: { 'application/json': { schema: dayPropertiesResponseSchema } }
				},
				'400': res400,
				'401': res401
			}
		},
		delete: {
			operationId: 'deleteDayProperties',
			tags: ['DayProperties'],
			description: 'Delete day properties for a specific date.',
			requestParams: {
				query: z.object({ date: z.string().date() })
			},
			responses: {
				'204': res204,
				'400': res400,
				'401': res401,
				'409': res409
			}
		}
	},

	// ── Preferences ───────────────────────────────────────
	'/api/preferences': {
		get: {
			operationId: 'getPreferences',
			tags: ['Preferences'],
			description: 'Get user preferences.',
			responses: {
				'200': {
					description: 'Success',
					content: { 'application/json': { schema: preferencesResponseSchema } }
				},
				'401': res401
			}
		},
		patch: {
			operationId: 'updatePreferences',
			tags: ['Preferences'],
			description: 'Update user preferences.',
			requestBody: {
				required: true,
				content: { 'application/json': { schema: preferencesUpdateSchema } }
			},
			responses: {
				'200': {
					description: 'Success',
					content: { 'application/json': { schema: preferencesResponseSchema } }
				},
				'400': res400,
				'401': res401
			}
		}
	},

	// ── Meal Types ────────────────────────────────────────
	'/api/meal-types': {
		get: {
			operationId: 'listMealTypes',
			tags: ['MealTypes'],
			description: 'List meal types.',
			responses: {
				'200': {
					description: 'Success',
					content: { 'application/json': { schema: mealTypesListResponseSchema } }
				},
				'401': res401
			}
		},
		post: {
			operationId: 'createMealType',
			tags: ['MealTypes'],
			description: 'Create a new meal type.',
			requestBody: {
				required: true,
				content: { 'application/json': { schema: mealTypeCreateSchema } }
			},
			responses: {
				'201': {
					description: 'Created',
					content: { 'application/json': { schema: mealTypeResponseSchema } }
				},
				'400': res400,
				'401': res401
			}
		}
	},
	'/api/meal-types/{id}': {
		patch: {
			operationId: 'updateMealType',
			tags: ['MealTypes'],
			description: 'Update a meal type.',
			requestParams: { path: uuidPathId },
			requestBody: {
				required: true,
				content: { 'application/json': { schema: mealTypeUpdateSchema } }
			},
			responses: {
				'200': {
					description: 'Success',
					content: { 'application/json': { schema: mealTypeResponseSchema } }
				},
				'400': res400,
				'401': res401,
				'404': res404
			}
		},
		delete: {
			operationId: 'deleteMealType',
			tags: ['MealTypes'],
			description: 'Delete a meal type.',
			requestParams: { path: uuidPathId },
			responses: {
				'204': res204,
				'401': res401,
				'409': res409
			}
		}
	},

	// ── Favorites ─────────────────────────────────────────
	'/api/favorites': {
		get: {
			operationId: 'listFavorites',
			tags: ['Favorites'],
			description: 'List favorite foods and recipes.',
			requestParams: {
				query: z.object({
					type: z.enum(['foods', 'recipes']).optional()
				})
			},
			responses: {
				'200': {
					description: 'Success',
					content: { 'application/json': { schema: favoritesResponseSchema } }
				},
				'401': res401
			}
		}
	},

	// ── Maintenance ───────────────────────────────────────
	'/api/maintenance': {
		get: {
			operationId: 'getMaintenance',
			tags: ['Maintenance'],
			description: 'Calculate maintenance calories for a date range.',
			requestParams: {
				query: z.object({
					...dateRangeShape,
					muscleRatio: z.number().optional()
				})
			},
			responses: {
				'200': {
					description: 'Success',
					content: { 'application/json': { schema: maintenanceResponseSchema } }
				},
				'400': res400,
				'401': res401
			}
		}
	},

	// ── Widgets ───────────────────────────────────────────
	'/api/widgets/installations/{id}': {
		put: {
			operationId: 'saveWidgetInstallation',
			tags: ['Widgets'],
			description:
				"Register or refresh an app installation whose home screen widgets reload from the server. `id` is a UUID the app generates once per installation; `pushToken` is the WidgetKit push token (hex), absent until the device has one. After a write that changes the widgets' figures (from the web, MCP, the assistant or another device) the server sends a WidgetKit push to every other installation, at most one per installation every 15 minutes; the installation the change came from is skipped. Pushes go out only when the server has an APNs key (`pushEnabled`). Any other installation holding the same push token is removed, and an account keeps its 10 most recently refreshed installations. Rate-limited to 30 an hour per account." +
				CHAT_AUTH,
			requestParams: { path: uuidPathId },
			requestBody: {
				required: true,
				content: { 'application/json': { schema: widgetInstallationUpsertSchema } }
			},
			responses: {
				'200': {
					description: 'Saved',
					content: { 'application/json': { schema: widgetInstallationResponseSchema } }
				},
				'400': res400,
				'401': res401,
				'403': res403,
				'429': res429
			}
		},
		delete: {
			operationId: 'deleteWidgetInstallation',
			tags: ['Widgets'],
			description:
				"Forget an installation (sign-out) and revoke the tokens minted for its widget extension. Succeeds when the installation is already gone. Also accepts the installation's own widget extension token (scope widgets:read), which removes only the installation it was minted for: the app keeps that token after a sign-out it could not report and retries with it." +
				CHAT_AUTH,
			requestParams: { path: uuidPathId },
			responses: {
				'204': res204,
				'400': res400,
				'401': res401,
				'403': res403
			}
		}
	},
	'/api/widgets/installations/{id}/token': {
		post: {
			operationId: 'mintWidgetToken',
			tags: ['Widgets'],
			description:
				"Mint a token pair for the installation's widget extension. Its only scope is widgets:read, which allows GET /api/widgets/summary and deleting this installation, nothing else; it refreshes through POST /api/auth/mobile/token like the app's own tokens but in a family of its own (90 days). Minting again revokes the installation's previous widget tokens." +
				CHAT_AUTH,
			requestParams: { path: uuidPathId },
			responses: {
				'200': {
					description: 'Token pair for the widget extension',
					content: { 'application/json': { schema: mobileTokenResponseSchema } }
				},
				'400': res400,
				'401': res401,
				'403': res403,
				'429': res429
			}
		}
	},
	'/api/widgets/summary': {
		get: {
			operationId: 'getWidgetSummary',
			tags: ['Widgets'],
			description:
				"What the home screen widgets draw for one day: totals, the day's goals with the activity credit applied (null when no goals are set), calories per meal and the latest weight. `date` defaults to the user's today. Accepts widget extension tokens (scope widgets:read) as well as regular ones.",
			requestParams: { query: widgetSummaryQuerySchema },
			responses: {
				'200': {
					description: 'Success',
					content: { 'application/json': { schema: widgetSummaryResponseSchema } }
				},
				'400': res400,
				'401': res401
			}
		}
	},

	// ── Account ───────────────────────────────────────────
	'/api/account': {
		get: {
			operationId: 'getAccount',
			tags: ['Account'],
			description: 'Get the authenticated account profile (email, name, creation date).',
			responses: {
				'200': {
					description: 'Success',
					content: { 'application/json': { schema: accountResponseSchema } }
				},
				'401': res401
			}
		},
		delete: {
			operationId: 'deleteAccount',
			tags: ['Account'],
			description:
				'Permanently delete the authenticated account and all associated data (entries, foods, recipes, supplements, weight, sleep, goals, preferences, sessions, OAuth grants, uploaded images). Irreversible.',
			responses: {
				'204': res204,
				'401': res401,
				'403': res403,
				'429': res429
			}
		}
	},

	'/api/account/export': {
		get: {
			operationId: 'exportAccountData',
			tags: ['Account'],
			description:
				'Download a ZIP archive of all data belonging to the authenticated account: a canonical JSON export, spreadsheet-friendly CSV files, and uploaded images.',
			responses: {
				'200': {
					description: 'Success',
					content: {
						'application/zip': {
							schema: { type: 'string' as const, format: 'binary' }
						}
					}
				},
				'401': res401,
				'403': res403
			}
		}
	},

	'/api/account/import': {
		post: {
			operationId: 'importAccountData',
			tags: ['Account'],
			description:
				'Import data into the authenticated account from a Bissbilanz export archive (.zip or bissbilanz.json) or a weight/sleep CSV file. With mode=preview nothing is written and the response describes what would be imported; mode=commit applies the import in a single transaction, skipping rows that already exist.',
			requestBody: {
				required: true,
				content: {
					'multipart/form-data': {
						schema: {
							type: 'object' as const,
							properties: {
								file: { type: 'string' as const, format: 'binary' },
								mode: { type: 'string' as const, enum: ['preview', 'commit'] },
								format: {
									type: 'string' as const,
									enum: ['archive', 'weight-csv', 'sleep-csv']
								}
							},
							required: ['file']
						}
					}
				}
			},
			responses: {
				'200': {
					description: 'Success',
					content: { 'application/json': { schema: importSummaryResponseSchema } }
				},
				'400': res400,
				'401': res401,
				'403': res403
			}
		}
	},

	// ── Images ────────────────────────────────────────────
	'/api/images/upload': {
		post: {
			operationId: 'uploadImage',
			tags: ['Images'],
			description:
				'Upload an image file. Images are re-encoded as WebP; the default is a 512px square thumbnail. Pass purpose=recipe_step for a recipe step photo (aspect ratio kept, up to 1280px), then set the returned imageUrl on a step.',
			requestBody: {
				required: true,
				content: {
					'multipart/form-data': {
						schema: {
							type: 'object' as const,
							properties: {
								image: { type: 'string' as const, format: 'binary' },
								purpose: { type: 'string' as const, enum: ['thumbnail', 'recipe_step'] }
							},
							required: ['image']
						}
					}
				}
			},
			responses: {
				'201': {
					description: 'Created',
					content: { 'application/json': { schema: imageUploadResponseSchema } }
				},
				'400': res400,
				'401': res401
			}
		}
	},

	// ── AI Tasks ──────────────────────────────────────────
	'/api/ai-tasks': {
		get: {
			operationId: 'listAiTasks',
			tags: ['AiTasks'],
			description: 'List AI task queue entries, optionally filtered by status and unread state.',
			requestParams: {
				query: aiTaskListQuerySchema
			},
			responses: {
				'200': {
					description: 'Success',
					content: { 'application/json': { schema: aiTasksResponseSchema } }
				},
				'400': res400,
				'401': res401
			}
		},
		post: {
			operationId: 'createAiTask',
			tags: ['AiTasks'],
			description: 'Capture a new AI task (description and/or photo) for later processing.',
			requestBody: {
				required: true,
				content: { 'application/json': { schema: aiTaskCreateSchema } }
			},
			responses: {
				'201': {
					description: 'Created',
					content: { 'application/json': { schema: aiTaskResponseSchema } }
				},
				'400': res400,
				'401': res401
			}
		}
	},
	'/api/ai-tasks/acknowledge': {
		post: {
			operationId: 'acknowledgeAiTasks',
			tags: ['AiTasks'],
			description:
				'Mark resolved AI tasks and answers of Claude as seen. `ids` acknowledges those tasks (their dismissals). `replyIds` marks exactly those answers in `claudeThread` as read (send the ids of the unread answers the client has shown) and reports how many in `repliesAcknowledged`; answers not named stay unread. A body with neither acknowledges every unacknowledged task, as before; a body with `replyIds` but no `ids` acknowledges no task. `acknowledgedAt` keeps its meaning: it only tracks dismissals.',
			requestBody: {
				required: false,
				content: { 'application/json': { schema: aiTaskAcknowledgeSchema } }
			},
			responses: {
				'200': {
					description: 'Success',
					content: { 'application/json': { schema: aiTaskAcknowledgeResponseSchema } }
				},
				'400': res400,
				'401': res401
			}
		}
	},
	'/api/ai-tasks/{id}/proposal/accept': {
		post: {
			operationId: 'acceptAiTaskProposal',
			tags: ['AiTasks'],
			description:
				"Accept Claude's proposal for a pending AI task: logs the proposed entries (all of them, or only the listed `itemIds`) and completes the task. An empty or missing body accepts every item. Answers 409 when there is no open proposal, the processor moved away from Claude, or a food, recipe or meal type of the proposal no longer exists (nothing is logged; the stale items are removed from the proposal, or Claude proposes again if none is left, so refresh the task and accept again).",
			requestParams: { path: uuidPathId },
			requestBody: {
				required: false,
				content: { 'application/json': { schema: aiTaskProposalAcceptSchema } }
			},
			responses: {
				'200': {
					description: 'Success',
					content: { 'application/json': { schema: aiTaskResponseSchema } }
				},
				'400': res400,
				'401': res401,
				'404': res404,
				'409': res409,
				'429': res429
			}
		}
	},
	'/api/ai-tasks/{id}/replies': {
		post: {
			operationId: 'replyToAiTask',
			tags: ['AiTasks'],
			description:
				'Reply to Claude about a task it completed on the server (`processedByKind` claude), usually to say something is wrong. The reply joins `claudeThread` and starts a correction: Claude may change, remove or add the task\'s diary entries and change foods it created for the task that nothing else uses, then answers in the thread. The task stays completed throughout. Online only: never queue it offline. Send an `Idempotency-Key` (one UUID per reply, reused for retries of the same reply): a retry after a 201 returns that first 201 instead of adding the reply twice, while a rejection is never stored, so a retry with the same key is decided again. Answers 201 with the task, whose `claudeThread.correctionState` is `queued`, or already `running` if a worker picked the correction up at once; poll the task list while it is queued, running or retrying. Rejections carry a machine-readable `code`: 404 `task_not_found`; 409 `not_processed_by_server` (MCP or device tasks), `not_completed`, `correction_in_flight`, `reply_limit_reached` (5 answered replies per task; a reply whose correction failed does not count); 403 `processor_unavailable` (Claude is off, not configured or not granted), `budget_exhausted`; 429 `rate_limited` (20 replies per user in 24 hours) or `failed_too_often` (3 corrections of this task failed in the last 24 hours), both with `Retry-After`. The idempotency layer can also answer 422 `{ error: "idempotency_key_reused" }` (the key was used for another request) and 503 `{ error: "request_in_progress" }` with `Retry-After` (a request with the same key is still running).',
			requestParams: { path: uuidPathId },
			requestBody: {
				required: true,
				content: { 'application/json': { schema: aiTaskReplyCreateSchema } }
			},
			responses: {
				'201': {
					description: 'Created',
					content: { 'application/json': { schema: aiTaskResponseSchema } }
				},
				'400': res400,
				'401': res401,
				'403': {
					description:
						'Claude is not available to the user right now (`processor_unavailable`, `budget_exhausted`)',
					content: { 'application/json': { schema: aiTaskReplyErrorResponseSchema } }
				},
				'404': {
					description: 'Task not found (`task_not_found`)',
					content: { 'application/json': { schema: aiTaskReplyErrorResponseSchema } }
				},
				'409': {
					description:
						'The task cannot take a reply (`not_processed_by_server`, `not_completed`, `correction_in_flight`, `reply_limit_reached`)',
					content: { 'application/json': { schema: aiTaskReplyErrorResponseSchema } }
				},
				'422': {
					description:
						'The Idempotency-Key was already used for a different request (`{ error: "idempotency_key_reused" }`)',
					content: { 'application/json': { schema: errorResponseSchema } }
				},
				'429': {
					description:
						'Too many replies by this user in the last 24 hours (`rate_limited`), or too many failed corrections of this task (`failed_too_often`)',
					headers: retryAfterHeaders,
					content: { 'application/json': { schema: aiTaskReplyErrorResponseSchema } }
				},
				'503': {
					description:
						'A request with the same Idempotency-Key is still running (`{ error: "request_in_progress" }`); retry after `Retry-After` seconds',
					headers: retryAfterHeaders,
					content: { 'application/json': { schema: errorResponseSchema } }
				}
			}
		}
	},
	'/api/ai-tasks/photo': {
		post: {
			operationId: 'uploadAiTaskPhoto',
			tags: ['AiTasks'],
			description: 'Upload a photo for an AI task.',
			requestBody: {
				required: true,
				content: {
					'multipart/form-data': {
						schema: {
							type: 'object' as const,
							properties: {
								photo: { type: 'string' as const, format: 'binary' }
							},
							required: ['photo']
						}
					}
				}
			},
			responses: {
				'201': {
					description: 'Created',
					content: { 'application/json': { schema: aiTaskPhotoResponseSchema } }
				},
				'400': res400,
				'401': res401
			}
		}
	},
	'/api/ai-tasks/{id}': {
		patch: {
			operationId: 'updateAiTask',
			tags: ['AiTasks'],
			description:
				'Update an AI task (status, result, description, date, meal type, or seen state).',
			requestParams: { path: uuidPathId },
			requestBody: {
				required: true,
				content: { 'application/json': { schema: aiTaskUpdateSchema } }
			},
			responses: {
				'200': {
					description: 'Success',
					content: { 'application/json': { schema: aiTaskResponseSchema } }
				},
				'400': res400,
				'401': res401,
				'404': res404,
				'409': res409
			}
		},
		delete: {
			operationId: 'deleteAiTask',
			tags: ['AiTasks'],
			description: 'Delete an AI task.',
			requestParams: { path: uuidPathId },
			responses: {
				'204': res204,
				'401': res401
			}
		}
	},

	// ── MCP ───────────────────────────────────────────────
	'/api/mcp/status': {
		get: {
			operationId: 'getMcpStatus',
			tags: ['Mcp'],
			description:
				'Whether the user has at least one MCP client (e.g. Claude.ai, Claude Code) authorized against their account.',
			responses: {
				'200': {
					description: 'Success',
					content: { 'application/json': { schema: mcpStatusResponseSchema } }
				},
				'401': res401
			}
		}
	},

	// ── Sleep ─────────────────────────────────────────────
	'/api/sleep': {
		get: {
			operationId: 'listSleepEntries',
			tags: ['Sleep'],
			description: 'List sleep entries, optionally filtered by date range.',
			requestParams: {
				query: z.object({
					from: z.string().date().optional(),
					to: z.string().date().optional()
				})
			},
			responses: {
				'200': {
					description: 'Success',
					content: { 'application/json': { schema: sleepEntriesResponseSchema } }
				},
				'400': res400,
				'401': res401
			}
		},
		post: {
			operationId: 'createSleepEntry',
			tags: ['Sleep'],
			description: 'Create a new sleep entry.',
			requestBody: {
				required: true,
				content: { 'application/json': { schema: sleepCreateSchema } }
			},
			responses: {
				'201': {
					description: 'Created',
					content: { 'application/json': { schema: sleepEntryResponseSchema } }
				},
				'400': res400,
				'401': res401
			}
		}
	},
	'/api/sleep/{id}': {
		patch: {
			operationId: 'updateSleepEntry',
			tags: ['Sleep'],
			description: 'Update a sleep entry.',
			requestParams: { path: uuidPathId },
			requestBody: {
				required: true,
				content: { 'application/json': { schema: sleepUpdateSchema } }
			},
			responses: {
				'200': {
					description: 'Success',
					content: { 'application/json': { schema: sleepEntryResponseSchema } }
				},
				'400': res400,
				'401': res401,
				'404': res404
			}
		},
		delete: {
			operationId: 'deleteSleepEntry',
			tags: ['Sleep'],
			description: 'Delete a sleep entry.',
			requestParams: { path: uuidPathId },
			responses: {
				'204': res204,
				'401': res401,
				'404': res404
			}
		}
	},

	// ── Analytics ─────────────────────────────────────────
	'/api/analytics/food-diversity': {
		get: {
			operationId: 'getFoodDiversity',
			tags: ['Analytics'],
			description: 'Get food diversity data for a date range. Supplements are left out.',
			requestParams: {
				query: analyticsDateRangeSchema
			},
			responses: {
				'200': {
					description: 'Success',
					content: { 'application/json': { schema: foodDiversityResponseSchema } }
				},
				'400': res400,
				'401': res401
			}
		}
	},
	'/api/analytics/meal-timing': {
		get: {
			operationId: 'getMealTiming',
			tags: ['Analytics'],
			description: 'Get meal timing data for a date range.',
			requestParams: {
				query: analyticsDateRangeSchema
			},
			responses: {
				'200': {
					description: 'Success',
					content: { 'application/json': { schema: mealTimingResponseSchema } }
				},
				'400': res400,
				'401': res401
			}
		}
	},
	'/api/analytics/nutrients-daily': {
		get: {
			operationId: 'getNutrientsDaily',
			tags: ['Analytics'],
			description: 'Get daily nutrient totals for a date range.',
			requestParams: {
				query: analyticsDateRangeSchema
			},
			responses: {
				'200': {
					description: 'Success',
					content: { 'application/json': { schema: nutrientsDailyResponseSchema } }
				},
				'400': res400,
				'401': res401
			}
		}
	},
	'/api/analytics/nutrients-extended': {
		get: {
			operationId: 'getNutrientsExtended',
			tags: ['Analytics'],
			description: 'Get extended nutrient entries for a date range.',
			requestParams: {
				query: analyticsDateRangeSchema
			},
			responses: {
				'200': {
					description: 'Success',
					content: { 'application/json': { schema: nutrientsExtendedResponseSchema } }
				},
				'400': res400,
				'401': res401
			}
		}
	},
	'/api/analytics/weight-food': {
		get: {
			operationId: 'getWeightFood',
			tags: ['Analytics'],
			description: 'Get weight and food data correlation for a date range.',
			requestParams: {
				query: analyticsDateRangeSchema
			},
			responses: {
				'200': {
					description: 'Success',
					content: { 'application/json': { schema: weightFoodResponseSchema } }
				},
				'400': res400,
				'401': res401
			}
		}
	},
	'/api/analytics/sleep-food': {
		get: {
			operationId: 'getSleepFoodCorrelation',
			tags: ['Analytics'],
			description: 'Get sleep-food correlation data for a date range.',
			requestParams: {
				query: analyticsDateRangeSchema
			},
			responses: {
				'200': {
					description: 'Success',
					content: { 'application/json': { schema: sleepFoodCorrelationResponseSchema } }
				},
				'400': res400,
				'401': res401
			}
		}
	},

	'/api/analytics/nutrient-gaps': {
		get: {
			operationId: 'getNutrientGaps',
			tags: ['Analytics'],
			description:
				'Compare average intake against reference values for every nutrient that has one. Defaults to the last 30 days. Supplements count: where one carried a nutrient but too little of the food did, the row is a `lowerBound`. Nutrients listed under `unmeasured` have no usable data and are not adequate.',
			requestParams: {
				query: nutrientGapsQuerySchema
			},
			responses: {
				'200': {
					description: 'Success',
					content: { 'application/json': { schema: nutrientGapsResponseSchema } }
				},
				'400': res400,
				'401': res401
			}
		}
	},

	// ── Catalog ───────────────────────────────────────────
	'/api/catalog/search': {
		get: {
			operationId: 'catalogSearch',
			tags: ['Catalog'],
			description: "Online catalog search across the requesting user's granted datasets.",
			requestParams: {
				query: z.object({ q: z.string(), limit: z.number().int().optional() })
			},
			responses: {
				'200': {
					description: 'Success',
					content: {
						'application/json': {
							schema: z.object({
								results: z.array(z.record(z.string(), z.unknown()))
							})
						}
					}
				},
				'401': res401
			}
		}
	},
	'/api/catalog/barcode/{code}': {
		get: {
			operationId: 'catalogByBarcode',
			tags: ['Catalog'],
			description: 'Barcode lookup across granted catalog datasets (priority tie-break).',
			requestParams: { path: z.object({ code: z.string() }) },
			responses: {
				'200': {
					description: 'Found',
					content: {
						'application/json': {
							schema: z.object({
								found: z.boolean(),
								result: z.record(z.string(), z.unknown()).optional()
							})
						}
					}
				},
				'400': res400,
				'401': res401,
				'404': {
					description: 'Not found',
					content: {
						'application/json': { schema: z.object({ found: z.boolean() }) }
					}
				}
			}
		}
	},
	'/api/catalog/{id}/save': {
		post: {
			operationId: 'saveCatalogFood',
			tags: ['Catalog'],
			description: 'Instantiate a personal food from a catalog row (copy-on-use).',
			requestParams: { path: z.object({ id: z.string().uuid() }) },
			responses: {
				'201': {
					description: 'Created',
					content: { 'application/json': { schema: foodResponseSchema } }
				},
				'401': res401,
				'404': res404,
				'409': res409
			}
		}
	},

	// ── Open Food Facts ───────────────────────────────────
	'/api/openfoodfacts/search': {
		get: {
			operationId: 'searchOpenFoodFacts',
			tags: ['OpenFoodFacts'],
			description:
				'Text search Open Food Facts products. Online fallback used by the food picker when local + catalog results are sparse. Open Food Facts allows few searches a minute and no search-as-you-type: wait until typing has stopped for a second. Answers are cached for a day.',
			requestParams: {
				query: z.object({ q: z.string(), limit: z.number().int().optional() })
			},
			responses: {
				'200': {
					description: 'Success',
					content: { 'application/json': { schema: openfoodfactsSearchResponseSchema } }
				},
				'401': res401,
				'429': res429
			}
		}
	},
	'/api/openfoodfacts/{barcode}': {
		get: {
			operationId: 'lookupOpenFoodFacts',
			tags: ['OpenFoodFacts'],
			description: 'Look up a product by barcode in Open Food Facts.',
			requestParams: {
				path: z.object({ barcode: z.string() })
			},
			responses: {
				'200': {
					description: 'Success',
					content: { 'application/json': { schema: openfoodfactsResponseSchema } }
				},
				'400': res400,
				'401': res401,
				'404': res404
			}
		}
	},
	'/api/openfoodfacts/{barcode}/save': {
		post: {
			operationId: 'saveOpenFoodFactsProduct',
			tags: ['OpenFoodFacts'],
			description:
				'Instantiate a personal food from an Open Food Facts product by barcode (copy-on-use). Idempotent: returns the existing food if already saved.',
			requestParams: { path: z.object({ barcode: z.string() }) },
			responses: {
				'200': {
					description: 'Existing food returned',
					content: { 'application/json': { schema: foodResponseSchema } }
				},
				'201': {
					description: 'Created',
					content: { 'application/json': { schema: foodResponseSchema } }
				},
				'400': res400,
				'401': res401,
				'404': res404
			}
		}
	},

	// ── Swiss Food Composition Database ───────────────────
	// naehrwertdaten.ch (FSVO). Served from a shared server cache that asks the
	// database only on a miss; show `sourceName` linked to `sourceUrl` wherever
	// these values are shown. Search order in the pickers: own foods, this, then
	// Open Food Facts. Barcode scans stay with Open Food Facts.
	'/api/swiss-foods/search': {
		get: {
			operationId: 'searchSwissFoods',
			tags: ['SwissFoods'],
			description:
				"Text search the Swiss Food Composition Database (naehrwertdaten.ch, FSVO): generic foods with full per-100 g nutrient profiles, best matches first. Answered from a shared server cache (renewed when the database publishes a new version, at the latest after 30 days); a query shorter than 2 characters returns no results. When the database cannot be reached the response is still a 200, with what the cache holds and `unavailable: true`. `lang` defaults to the user's app language.",
			requestParams: { query: swissFoodSearchQuerySchema },
			responses: {
				'200': {
					description: 'Success',
					content: { 'application/json': { schema: swissFoodSearchResponseSchema } }
				},
				'400': res400,
				'401': res401,
				'429': res429
			}
		}
	},
	'/api/swiss-foods/{id}': {
		get: {
			operationId: 'getSwissFood',
			tags: ['SwissFoods'],
			description:
				"One food of the Swiss Food Composition Database by its food id, per 100 g, from the shared cache or (on a miss) the database. `lang` defaults to the user's app language.",
			requestParams: { path: swissFoodIdParamsSchema, query: swissFoodLangQuerySchema },
			responses: {
				'200': {
					description: 'Success',
					content: { 'application/json': { schema: swissFoodResponseSchema } }
				},
				'400': res400,
				'401': res401,
				'404': res404,
				'429': res429,
				'503': res503Swiss
			}
		}
	},
	'/api/swiss-foods/{id}/save': {
		post: {
			operationId: 'saveSwissFood',
			tags: ['SwissFoods'],
			description:
				"Copy a food of the Swiss Food Composition Database into the user's foods (copy-on-use): per 100 g, with the extended nutrients the database has, and the source attribution as its brand. Idempotent: returns the food already copied (same name and source) with 200.",
			requestParams: { path: swissFoodIdParamsSchema, query: swissFoodLangQuerySchema },
			responses: {
				'200': {
					description: 'Existing food returned',
					content: { 'application/json': { schema: foodResponseSchema } }
				},
				'201': {
					description: 'Created',
					content: { 'application/json': { schema: foodResponseSchema } }
				},
				'400': res400,
				'401': res401,
				'404': res404,
				'429': res429,
				'503': res503Swiss
			}
		}
	},

	// ── Chat ──────────────────────────────────────────────
	// Assistant chat with Claude. Client guide: docs/ai-chat.md.
	'/api/chat/conversations': {
		get: {
			operationId: 'listChatConversations',
			tags: ['Chat'],
			description:
				"List the user's chat conversations, most recently active first (by lastMessageAt), with the active run of each." +
				CHAT_AUTH,
			requestParams: { query: chatConversationListQuerySchema },
			responses: {
				'200': {
					description: 'Success',
					content: { 'application/json': { schema: chatConversationsResponseSchema } }
				},
				'400': res400,
				'401': res401,
				'403': res403
			}
		},
		post: {
			operationId: 'createChatConversation',
			tags: ['Chat'],
			description:
				'Create a conversation. The client may choose its id; creating the same id again returns the existing conversation with 200, so a retried create is safe. The body is optional.' +
				CHAT_AUTH,
			requestBody: {
				required: false,
				content: { 'application/json': { schema: chatConversationCreateSchema } }
			},
			responses: {
				'200': {
					description: 'The conversation already existed',
					content: { 'application/json': { schema: chatConversationResponseSchema } }
				},
				'201': {
					description: 'Created',
					content: { 'application/json': { schema: chatConversationResponseSchema } }
				},
				'400': res400,
				'401': res401,
				'403': res403,
				'409': chatError("The id belongs to another user's conversation (`conversation_exists`)."),
				'429': res429
			}
		}
	},
	'/api/chat/conversations/{id}': {
		get: {
			operationId: 'getChatConversation',
			tags: ['Chat'],
			description:
				'A conversation with all its messages in display form (oldest first), its pending confirmations, its active run, lastSeq and the chat capability. The assistant message of an active run contains every event up to lastSeq; continue with the events endpoint after lastSeq. Runs left running by a server restart and expired confirmations are settled before the answer.' +
				CHAT_AUTH,
			requestParams: { path: uuidPathId },
			responses: {
				'200': {
					description: 'Success',
					content: { 'application/json': { schema: chatConversationDetailResponseSchema } }
				},
				'400': res400,
				'401': res401,
				'403': res403,
				'404': chatRes404Conversation
			}
		},
		patch: {
			operationId: 'renameChatConversation',
			tags: ['Chat'],
			description: 'Rename a conversation (title null clears it).' + CHAT_AUTH,
			requestParams: { path: uuidPathId },
			requestBody: {
				required: true,
				content: { 'application/json': { schema: chatConversationUpdateSchema } }
			},
			responses: {
				'200': {
					description: 'Success',
					content: { 'application/json': { schema: chatConversationResponseSchema } }
				},
				'400': res400,
				'401': res401,
				'403': res403,
				'404': chatRes404Conversation,
				'429': res429
			}
		},
		delete: {
			operationId: 'deleteChatConversation',
			tags: ['Chat'],
			description:
				'Delete a conversation with its messages, runs, events and chat photos. A run working on it is stopped first (the request waits up to 10 seconds for a tool call in flight). Diary changes the assistant made stay.' +
				CHAT_AUTH,
			requestParams: { path: uuidPathId },
			responses: {
				'204': res204,
				'400': res400,
				'401': res401,
				'403': res403,
				'404': chatRes404Conversation,
				'429': res429
			}
		}
	},
	'/api/chat/conversations/{id}/messages': {
		post: {
			operationId: 'sendChatMessage',
			tags: ['Chat'],
			description:
				'Send a message and start the run that answers it. Answers 202 at once; the run continues on the server whether or not the client stays connected, and its progress arrives through the events endpoint. The message `id` is the idempotency key: sending the same id again returns the stored message and its run (202) and never starts a second run, so retry with the same id after a network error; no Idempotency-Key header is needed. A run waiting for a confirmation is cancelled by a new message that is accepted (reason `superseded`, its action `cancelled`). Photos are copied into the chat. Online only: never queue it offline for a later replay.' +
				CHAT_AUTH,
			requestParams: { path: uuidPathId },
			requestBody: {
				required: true,
				content: { 'application/json': { schema: chatMessageCreateSchema } }
			},
			responses: {
				'202': {
					description: 'Accepted: the message is stored and its run is queued',
					content: { 'application/json': { schema: chatMessageAcceptedResponseSchema } }
				},
				'400': chatError(
					"Validation error (with `details`, no `code`), an image that is not one of the user's uploads (`invalid_image`), or photos (sent now or already in the conversation) while the account's chat model cannot read them (`images_unsupported`)."
				),
				'401': res401,
				'403': chatRes403,
				'404': chatRes404Conversation,
				'409': chatError(
					"A run is still queued or running (`run_active`); the conversation reached its limit of 40 messages, about 1 MB of transcript, 20 photos or 12 MB of photo data (`conversation_too_long`, start a new conversation); the message id is used by another conversation (`message_id_conflict`); or the photo copies would exceed the user's upload storage quota (`upload_quota_exceeded`). A rejected message leaves a pending confirmation untouched."
				),
				'429': {
					description:
						'The daily message limit (`daily_limit_reached`, 60 messages in 24 hours, deleted conversations included) or the write rate limit, with Retry-After',
					headers: retryAfterHeaders,
					content: { 'application/json': { schema: chatErrorResponseSchema } }
				}
			}
		}
	},
	'/api/chat/conversations/{id}/queue': {
		post: {
			operationId: 'queueChatMessage',
			tags: ['Chat'],
			description:
				'Send a message whether or not the assistant is busy. With no active run and nothing waiting it starts at once, exactly like POST …/messages (a run waiting for a confirmation is superseded). Otherwise the message waits: the server starts it on its own once the messages before it are answered, also when no client is connected. While a run waits for a confirmation, so does the queue. Stopping a run (POST /api/chat/runs/{id}/cancel) makes the waiting messages wait for the user (holdReason `stopped`), as do a closed gate and a full conversation; sending the same id again lets that one go on. The message `id` is the idempotency key, as for POST …/messages. Queued messages count against the limits of the conversation and of the day. Offer this only when the chat capability has `queue: true`.' +
				CHAT_AUTH,
			requestParams: { path: uuidPathId },
			requestBody: {
				required: true,
				content: { 'application/json': { schema: chatMessageCreateSchema } }
			},
			responses: {
				'202': {
					description:
						'Accepted: the message waits (`queued`) or its run started (`message`, `run`)',
					content: { 'application/json': { schema: chatMessageQueuedResponseSchema } }
				},
				'400': chatError(
					"Validation error (with `details`, no `code`), an image that is not one of the user's uploads (`invalid_image`), or photos while the account's chat model cannot read them (`images_unsupported`)."
				),
				'401': res401,
				'403': chatRes403,
				'404': chatRes404Conversation,
				'409': chatError(
					'10 messages already wait (`queue_full`), or one of `conversation_too_long`, `message_id_conflict` and `upload_quota_exceeded` as for POST …/messages.'
				),
				'429': {
					description:
						'The daily message limit (`daily_limit_reached`, waiting messages included) or the write rate limit, with Retry-After',
					headers: retryAfterHeaders,
					content: { 'application/json': { schema: chatErrorResponseSchema } }
				}
			}
		}
	},
	'/api/chat/conversations/{id}/queue/{messageId}': {
		delete: {
			operationId: 'removeQueuedChatMessage',
			tags: ['Chat'],
			description: 'Remove a message that still waits, with the copies of its photos.' + CHAT_AUTH,
			requestParams: {
				path: z.object({ id: z.string().uuid(), messageId: z.string().uuid() })
			},
			responses: {
				'204': { description: 'Removed' },
				'400': res400,
				'401': res401,
				'403': res403,
				'404': chatError(
					'No conversation (`conversation_not_found`) or no waiting message (`queued_message_not_found`) with this id.'
				),
				'409': chatError('The assistant already started on the message (`message_started`).'),
				'429': res429
			}
		}
	},
	'/api/chat/conversations/{id}/events': {
		get: {
			operationId: 'listChatEvents',
			tags: ['Chat'],
			description:
				'The events of a conversation after `after` (exclusive), in seq order. With `Accept: text/event-stream` the response is a server-sent event stream: the stored events after `after` (or after `Last-Event-ID`, whichever is larger), then new events as they happen. Each SSE message has `id: <seq>`, `event: <type>` and `data: <ChatEvent JSON>`; a `: ping` comment line arrives every 20 seconds, the stream starts with `retry: 3000` and ends after 10 minutes (reconnect with Last-Event-ID). Any other Accept returns one JSON page for polling. Has its own rate limit (240 requests a minute per user), separate from the write limit. At most 3 streams per user stay open: a fourth closes the oldest.' +
				CHAT_AUTH,
			requestParams: { path: uuidPathId, query: chatEventsQuerySchema },
			responses: {
				'200': {
					description: 'Success',
					content: {
						'application/json': { schema: chatEventsResponseSchema },
						'text/event-stream': {
							schema: {
								type: 'string' as const,
								description:
									'Server-sent events; each data line is one ChatEvent (components/schemas/ChatEvent).'
							}
						}
					}
				},
				'400': res400,
				'401': res401,
				'403': res403,
				'404': chatRes404Conversation,
				'429': res429
			}
		}
	},
	'/api/chat/runs/{id}/cancel': {
		post: {
			operationId: 'cancelChatRun',
			tags: ['Chat'],
			description:
				'Stop a queued, running or paused run. The partial answer is kept, tool calls that already ran stay done, a pending confirmation becomes `cancelled`, and the run finishes with status `cancelled`, reason `user_cancelled`. The request waits up to 10 seconds for a tool call in flight. A run that finished on its own in the meantime is returned as it finished (e.g. `completed`).' +
				CHAT_AUTH,
			requestParams: { path: uuidPathId },
			responses: {
				'200': {
					description: 'Success',
					content: { 'application/json': { schema: chatRunResponseSchema } }
				},
				'400': res400,
				'401': res401,
				'403': res403,
				'404': chatError('No run with this id for this user (`run_not_found`).'),
				'409': chatError('The run already finished (`run_not_active`, with `run`).'),
				'429': res429
			}
		}
	},
	'/api/chat/actions/{id}': {
		post: {
			operationId: 'decideChatAction',
			tags: ['Chat'],
			description:
				'Approve or reject a pending confirmation. Approving runs exactly the call the card describes (`preview`) and resumes the run; rejecting resumes it with "the user declined". Either way the run continues on the server at once and its events follow on the events endpoint. Pending actions expire after 60 minutes.' +
				CHAT_AUTH,
			requestParams: { path: uuidPathId },
			requestBody: {
				required: true,
				content: { 'application/json': { schema: chatActionDecisionSchema } }
			},
			responses: {
				'200': {
					description: 'Success',
					content: { 'application/json': { schema: chatActionDecisionResponseSchema } }
				},
				'400': res400,
				'401': res401,
				'403': res403,
				'404': chatError('No action with this id for this user (`action_not_found`).'),
				'409': chatError(
					'The action was already decided or cancelled (`action_not_pending`) or has expired (`action_expired`); `action` shows its current state.'
				),
				'429': res429
			}
		}
	},

	// ── Admin ─────────────────────────────────────────────
	// Web-only: an admin cookie session is required. Every other caller (bearer
	// tokens, non-admins, unknown users) gets the same 404.
	'/api/admin/users': {
		get: {
			operationId: 'adminListUsers',
			tags: ['Admin'],
			description:
				'List users with their Claude access and month-to-date spend. Admin cookie session only; everyone else gets 404.',
			requestParams: { query: adminUserListQuerySchema },
			responses: {
				'200': {
					description: 'Success',
					content: { 'application/json': { schema: adminUsersResponseSchema } }
				},
				'400': res400,
				'404': res404
			}
		}
	},
	'/api/admin/users/{id}': {
		get: {
			operationId: 'adminGetUser',
			tags: ['Admin'],
			description:
				'One user with a zero-filled daily usage series (UTC days), the latest 50 Claude calls (cost of an open reservation is its reserved amount) and the latest 50 audit entries, plus the models an admin can assign and the server default model. Admin cookie session only; everyone else gets 404.',
			requestParams: { path: uuidPathId, query: adminUserDetailQuerySchema },
			responses: {
				'200': {
					description: 'Success',
					content: { 'application/json': { schema: adminUserDetailResponseSchema } }
				},
				'400': res400,
				'404': res404
			}
		}
	},
	'/api/admin/users/{id}/claude-access': {
		patch: {
			operationId: 'adminUpdateClaudeAccess',
			tags: ['Admin'],
			description:
				"Grant, revoke or adjust a user's Claude access, monthly budget (null = default), model (null = default), AI task model (taskModel, null = model) and note. A model is an Anthropic id or `openrouter:<slug>` of an enabled catalog model (GET /api/admin/ai-models); anything else is a 400. A model change applies from the user's next task run or chat run. Writes an audit entry and stops that user's in-flight Claude runs on revoke. Admin cookie session only; everyone else gets 404.",
			requestParams: { path: uuidPathId },
			requestBody: {
				required: true,
				content: { 'application/json': { schema: adminClaudeAccessUpdateSchema } }
			},
			responses: {
				'200': {
					description: 'Success',
					content: { 'application/json': { schema: adminClaudeAccessResponseSchema } }
				},
				'400': res400,
				'404': res404,
				'429': res429
			}
		}
	},
	'/api/admin/users/{id}/merge': {
		post: {
			operationId: 'adminMergeUsers',
			tags: ['Admin'],
			description:
				"Merge two accounts of the same person: everything of `otherId` moves into this account, `otherId` is deleted and its ways to sign in open this one. It cannot be undone. The other account's sessions, tokens and assistants end. Writes an audit entry. 409 when the other account is an administrator's or busy with a running AI task or chat. Admin cookie session only; everyone else gets 404.",
			requestParams: { path: uuidPathId },
			requestBody: {
				required: true,
				content: { 'application/json': { schema: adminUserMergeSchema } }
			},
			responses: {
				'200': {
					description: 'Success',
					content: { 'application/json': { schema: adminUserMergeResponseSchema } }
				},
				'400': res400,
				'403': {
					description:
						'The admin has to confirm first that it is them (POST /api/auth/security/confirm); `code` is `confirmation_required`.',
					content: { 'application/json': { schema: errorResponseSchema } }
				},
				'404': res404,
				'409': res409
			}
		}
	},
	'/api/admin/claude': {
		get: {
			operationId: 'adminGetClaudeOverview',
			tags: ['Admin'],
			description:
				'Global Claude state: kill switch, configured model, month-to-date spend against the global budget, top users and task run counts. Never contains the API key. Admin cookie session only; everyone else gets 404.',
			responses: {
				'200': {
					description: 'Success',
					content: { 'application/json': { schema: adminClaudeOverviewResponseSchema } }
				},
				'404': res404
			}
		},
		patch: {
			operationId: 'adminUpdateClaudeSettings',
			tags: ['Admin'],
			description:
				'Turn the global Claude kill switch on or off, set the default models or the longest chat answer. Turning Claude off stops all in-flight Claude runs. Admin cookie session only; everyone else gets 404.',
			requestBody: {
				required: true,
				content: { 'application/json': { schema: adminClaudeSettingsUpdateSchema } }
			},
			responses: {
				'200': {
					description: 'Success',
					content: { 'application/json': { schema: adminClaudeSettingsResponseSchema } }
				},
				'400': res400,
				'404': res404,
				'429': res429
			}
		}
	},
	'/api/admin/ai-models': {
		get: {
			operationId: 'adminListAiModels',
			tags: ['Admin'],
			description:
				'The catalog of models from other providers (OpenRouter) an admin added, with stored prices (USD per 1M tokens), capabilities and how many users use each. Admin cookie session only; everyone else gets 404.',
			responses: {
				'200': {
					description: 'Success',
					content: { 'application/json': { schema: adminAiModelsResponseSchema } }
				},
				'404': res404
			}
		},
		post: {
			operationId: 'adminCreateAiModel',
			tags: ['Admin'],
			description:
				"Add an OpenRouter model by slug. The server reads its name, prices, context window and capabilities from OpenRouter's public models API. Refused (400) when the model cannot call tools, is not served on OpenRouter's Messages API, has no fixed per-token price, a per-request fee, a time-dependent price or more than one long-prompt tier, or has a context window below `minContextTokens`. 409 when it is already in the catalog, 502 when OpenRouter cannot be reached. Admin cookie session only; everyone else gets 404.",
			requestBody: {
				required: true,
				content: { 'application/json': { schema: adminAiModelCreateSchema } }
			},
			responses: {
				'201': {
					description: 'Created',
					content: { 'application/json': { schema: adminAiModelResponseSchema } }
				},
				'400': res400,
				'404': res404,
				'409': res409,
				'429': res429,
				'502': res502Upstream
			}
		},
		patch: {
			operationId: 'adminUpdateAiModel',
			tags: ['Admin'],
			description:
				'Enable or disable a catalog model, rename it, or type its prices (USD per 1M tokens; marks them overridden until the next refresh). Calls send the input and output prices as OpenRouter max_price, so a provider costing more is never used. A disabled model is no longer offered, and users who have it fall back to the server default; the server default itself cannot be disabled (409). Admin cookie session only; everyone else gets 404.',
			requestBody: {
				required: true,
				content: { 'application/json': { schema: adminAiModelUpdateSchema } }
			},
			responses: {
				'200': {
					description: 'Success',
					content: { 'application/json': { schema: adminAiModelResponseSchema } }
				},
				'400': res400,
				'404': res404,
				'409': res409,
				'429': res429
			}
		},
		delete: {
			operationId: 'adminDeleteAiModel',
			tags: ['Admin'],
			description:
				'Delete a catalog model. 409 while any user has it as model or task model, or while it is the server default (CLAUDE_MODEL). Admin cookie session only; everyone else gets 404.',
			requestParams: { query: adminAiModelIdSchema },
			responses: {
				'204': res204,
				'400': res400,
				'404': res404,
				'409': res409,
				'429': res429
			}
		}
	},
	'/api/admin/ai-models/refresh': {
		post: {
			operationId: 'adminRefreshAiModel',
			tags: ['Admin'],
			description:
				"Reload a catalog model's name, prices and capabilities from OpenRouter, replacing typed prices. 409 (and nothing changes) when OpenRouter no longer lists the model or it no longer qualifies, 502 when OpenRouter cannot be reached. Admin cookie session only; everyone else gets 404.",
			requestBody: {
				required: true,
				content: { 'application/json': { schema: adminAiModelIdSchema } }
			},
			responses: {
				'200': {
					description: 'Success',
					content: { 'application/json': { schema: adminAiModelResponseSchema } }
				},
				'400': res400,
				'404': res404,
				'409': res409,
				'429': res429,
				'502': res502Upstream
			}
		}
	}
};

export function generateSpec() {
	return createDocument({
		openapi: '3.1.0',
		info: {
			title: 'Bissbilanz API',
			version: '1.0.0',
			description: 'Food tracking application API'
		},
		servers: [{ url: '/' }],
		components: {
			securitySchemes: {
				bearerAuth: {
					type: 'http',
					scheme: 'bearer',
					bearerFormat: 'JWT'
				}
			}
		},
		security: [{ bearerAuth: [] }],
		paths: apiPaths
	});
}
