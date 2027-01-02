import { describe, test, expect, beforeEach, vi } from 'vitest';
import { ZodError } from 'zod';
import { createMockEvent } from '../helpers/mock-request-event';
import { expectResponseContract } from '../helpers/contract';
import { TEST_USER } from '../helpers/fixtures';

let mockGetResult: any = null;
let mockUpdateResult: any = null;
let mockClaude: any = { available: false, chat: { available: false } };
const getClaudeCapabilitiesSafe = vi.hoisted(() => vi.fn());

const mockValidationError = new ZodError([
	{
		code: 'invalid_type',
		expected: 'boolean',
		path: ['showChartWidget'],
		message: 'Expected boolean, received string'
	} as any
]);

// Mirrors the real DEFAULT_PREFERENCES in src/lib/server/preferences.ts —
// the response schema requires every one of these fields.
const REAL_DEFAULT_PREFERENCES = {
	showChartWidget: true,
	showFavoritesWidget: true,
	showSupplementsWidget: true,
	showWeightWidget: true,
	showMealBreakdownWidget: true,
	showTopFoodsWidget: true,
	showSleepWidget: true,
	showFastingWidget: true,
	showDayPropertiesWidget: true,
	showWaterWidget: true,
	showActivityWidget: true,
	showNotesWidget: true,
	showRecipeSuggestionsWidget: true,
	showRatingPromptWidget: true,
	widgetOrder: [
		'fasting',
		'water',
		'activity',
		'notes',
		'day-properties',
		'chart',
		'favorites',
		'recipe-suggestions',
		'supplements',
		'weight',
		'meal-breakdown',
		'top-foods',
		'sleep',
		'summary',
		'daylog'
	],
	mealOrder: ['Breakfast', 'Lunch', 'Dinner', 'Snacks'],
	pinnedInsights: [],
	startPage: 'dashboard',
	locale: 'en',
	timeZone: 'UTC',
	favoriteTapAction: 'instant',
	favoriteMealAssignmentMode: 'time_based',
	visibleNutrients: ['calories', 'protein', 'carbs', 'fat', 'fiber'],
	biologicalSex: null,
	waterGoalMl: 2000,
	activityGoalAdjustment: false,
	activityCreditPercent: 50,
	todayHeroFigure: 'remaining',
	nutrientReferenceSet: 'us',
	customNutrientReferences: null,
	aiTaskProcessor: 'assistant',
	aiTaskProcessorKind: 'assistant',
	aiTaskAutoLog: false,
	aiResearchNutrients: true,
	aiWebResearch: true,
	aiRealServings: true,
	aiTaskCreateFoods: true,
	chatAutoApproveAll: false,
	chatAutoApproveDiaryDeletes: false,
	chatAutoApproveLibraryDeletes: false,
	chatAutoApproveLibraryChanges: false,
	chatAutoApproveBulkChanges: false,
	chatAutoApprovePreferences: false,
	favoriteMealTimeframes: []
};

const TEST_PREFERENCES = {
	userId: TEST_USER.id,
	...REAL_DEFAULT_PREFERENCES,
	updatedAt: new Date('2026-01-01T00:00:00Z')
};

vi.mock('$lib/server/preferences', () => ({
	getPreferences: async (_userId: string) => mockGetResult,
	updatePreferences: async (_userId: string, _payload: unknown) =>
		mockUpdateResult
			? { success: true, data: mockUpdateResult }
			: { success: false, error: mockValidationError },
	DEFAULT_PREFERENCES: REAL_DEFAULT_PREFERENCES
}));

vi.mock('$lib/server/claude/chat/capability', () => ({
	getClaudeCapabilitiesSafe
}));

const notifyWidgetChange = vi.hoisted(() => vi.fn());
vi.mock('$lib/server/widgets/notify', () => ({ notifyWidgetChange }));

const { GET, PATCH } = await import('../../src/routes/api/preferences/+server');

describe('api/preferences', () => {
	beforeEach(() => {
		mockGetResult = null;
		mockUpdateResult = null;
		mockClaude = { available: false, chat: { available: false, blockedReason: 'no_access' } };
		getClaudeCapabilitiesSafe.mockReset().mockImplementation(async () => mockClaude);
	});

	describe('GET /api/preferences', () => {
		test('returns 401 when not authenticated', async () => {
			const event = createMockEvent({ user: null });

			const response = await GET(event);
			await expectResponseContract('GET', '/api/preferences', response);
			const data = await response.json();

			expect(response.status).toBe(401);
			expect(data.error).toBe('Unauthorized');
		});

		test('returns preferences when authenticated', async () => {
			mockGetResult = TEST_PREFERENCES;
			const event = createMockEvent({ user: TEST_USER });

			const response = await GET(event);
			await expectResponseContract('GET', '/api/preferences', response);
			const data = await response.json();

			expect(response.status).toBe(200);
			expect(data.preferences.showChartWidget).toBe(TEST_PREFERENCES.showChartWidget);
			expect(data.preferences.startPage).toBe(TEST_PREFERENCES.startPage);
			expect(data.preferences.locale).toBe(TEST_PREFERENCES.locale);
		});

		test('reports claude as unavailable', async () => {
			mockGetResult = TEST_PREFERENCES;
			const response = await GET(createMockEvent({ user: TEST_USER }));
			await expectResponseContract('GET', '/api/preferences', response);
			const data = await response.json();
			expect(data.claude).toEqual({
				available: false,
				chat: { available: false, blockedReason: 'no_access' }
			});
			expect(getClaudeCapabilitiesSafe).toHaveBeenCalledOnce();
			expect(getClaudeCapabilitiesSafe).toHaveBeenCalledWith(TEST_USER.id);
		});

		test('reports claude as available with the remaining budget', async () => {
			mockGetResult = {
				...TEST_PREFERENCES,
				aiTaskProcessor: 'assistant',
				aiTaskProcessorKind: 'claude'
			};
			mockClaude = {
				available: true,
				remainingBudgetUsd: 7.5,
				chat: { available: true, remainingBudgetUsd: 7.5 }
			};
			const response = await GET(createMockEvent({ user: TEST_USER }));
			await expectResponseContract('GET', '/api/preferences', response);
			const data = await response.json();
			expect(data.claude).toEqual({
				available: true,
				remainingBudgetUsd: 7.5,
				chat: { available: true, remainingBudgetUsd: 7.5 }
			});
			expect(data.preferences.aiTaskProcessor).toBe('assistant');
			expect(data.preferences.aiTaskProcessorKind).toBe('claude');
		});

		test('reports chat as unavailable while the task capability is available', async () => {
			mockGetResult = TEST_PREFERENCES;
			mockClaude = {
				available: true,
				remainingBudgetUsd: 0.4,
				chat: { available: false, blockedReason: 'user_budget_exhausted' }
			};
			const response = await GET(createMockEvent({ user: TEST_USER }));
			await expectResponseContract('GET', '/api/preferences', response);
			const data = await response.json();
			expect(data.claude).toEqual({
				available: true,
				remainingBudgetUsd: 0.4,
				chat: { available: false, blockedReason: 'user_budget_exhausted' }
			});
		});

		test('returns default preferences when user has no preferences', async () => {
			mockGetResult = null;
			const event = createMockEvent({ user: TEST_USER });

			const response = await GET(event);
			await expectResponseContract('GET', '/api/preferences', response);
			const data = await response.json();

			expect(response.status).toBe(200);
			expect(data.preferences).toBeTruthy();
			expect(data.preferences.showChartWidget).toBe(true);
			expect(data.preferences.todayHeroFigure).toBe('remaining');
		});

		test('returns the stored Today figure', async () => {
			mockGetResult = { ...TEST_PREFERENCES, todayHeroFigure: 'budget' };
			const response = await GET(createMockEvent({ user: TEST_USER }));
			await expectResponseContract('GET', '/api/preferences', response);
			const data = await response.json();
			expect(data.preferences.todayHeroFigure).toBe('budget');
		});

		test('returns the US reference values by default and the stored set and values', async () => {
			mockGetResult = null;
			const defaults = await (await GET(createMockEvent({ user: TEST_USER }))).json();
			expect(defaults.preferences.nutrientReferenceSet).toBe('us');
			expect(defaults.preferences.customNutrientReferences).toBeNull();

			mockGetResult = {
				...TEST_PREFERENCES,
				nutrientReferenceSet: 'ch',
				customNutrientReferences: { iron: 15 }
			};
			const response = await GET(createMockEvent({ user: TEST_USER }));
			await expectResponseContract('GET', '/api/preferences', response);
			const data = await response.json();
			expect(data.preferences.nutrientReferenceSet).toBe('ch');
			expect(data.preferences.customNutrientReferences).toEqual({ iron: 15 });
		});
	});

	describe('PATCH /api/preferences', () => {
		test('returns 401 when not authenticated', async () => {
			const event = createMockEvent({
				user: null,
				body: { showChartWidget: false },
				method: 'PATCH'
			});

			const response = await PATCH(event);
			await expectResponseContract('PATCH', '/api/preferences', response);
			const data = await response.json();

			expect(response.status).toBe(401);
			expect(data.error).toBe('Unauthorized');
		});

		test('updates preferences with valid payload', async () => {
			mockUpdateResult = { ...TEST_PREFERENCES, showChartWidget: false };
			const event = createMockEvent({
				user: TEST_USER,
				body: { showChartWidget: false },
				method: 'PATCH'
			});

			const response = await PATCH(event);
			await expectResponseContract('PATCH', '/api/preferences', response);
			const data = await response.json();

			expect(response.status).toBe(200);
			expect(data.preferences.showChartWidget).toBe(false);
		});

		test('reloads the iOS widgets only for the settings that adjust the goals', async () => {
			notifyWidgetChange.mockClear();
			mockUpdateResult = { ...TEST_PREFERENCES, activityCreditPercent: 50 };
			const event = createMockEvent({
				user: TEST_USER,
				body: { activityCreditPercent: 50 },
				method: 'PATCH'
			});
			event.locals.tokenFamilyId = 'family-phone';
			const response = await PATCH(event);
			await expectResponseContract('PATCH', '/api/preferences', response);
			expect(notifyWidgetChange).toHaveBeenCalledWith(TEST_USER.id, 'family-phone');

			notifyWidgetChange.mockClear();
			mockUpdateResult = { ...TEST_PREFERENCES, locale: 'de' };
			await PATCH(createMockEvent({ user: TEST_USER, body: { locale: 'de' }, method: 'PATCH' }));
			expect(notifyWidgetChange).not.toHaveBeenCalled();
		});

		test('handles partial update with only locale', async () => {
			mockUpdateResult = { ...TEST_PREFERENCES, locale: 'de' };
			const event = createMockEvent({
				user: TEST_USER,
				body: { locale: 'de' },
				method: 'PATCH'
			});

			const response = await PATCH(event);
			await expectResponseContract('PATCH', '/api/preferences', response);
			const data = await response.json();

			expect(response.status).toBe(200);
			expect(data.preferences).toBeTruthy();
		});

		test('stores the assistant options and returns them', async () => {
			mockUpdateResult = {
				...TEST_PREFERENCES,
				aiResearchNutrients: false,
				aiWebResearch: false,
				aiRealServings: false,
				aiTaskCreateFoods: false
			};
			const event = createMockEvent({
				user: TEST_USER,
				body: {
					aiResearchNutrients: false,
					aiWebResearch: false,
					aiRealServings: false,
					aiTaskCreateFoods: false
				},
				method: 'PATCH'
			});

			const response = await PATCH(event);
			await expectResponseContract('PATCH', '/api/preferences', response);
			const data = await response.json();

			expect(response.status).toBe(200);
			expect(data.preferences).toMatchObject({
				aiResearchNutrients: false,
				aiWebResearch: false,
				aiRealServings: false,
				aiTaskCreateFoods: false
			});
		});

		test('stores the Today figure without reloading the iOS widgets', async () => {
			notifyWidgetChange.mockClear();
			mockUpdateResult = { ...TEST_PREFERENCES, todayHeroFigure: 'eaten' };
			const event = createMockEvent({
				user: TEST_USER,
				body: { todayHeroFigure: 'eaten' },
				method: 'PATCH'
			});

			const response = await PATCH(event);
			await expectResponseContract('PATCH', '/api/preferences', response);
			const data = await response.json();

			expect(response.status).toBe(200);
			expect(data.preferences.todayHeroFigure).toBe('eaten');
			expect(notifyWidgetChange).not.toHaveBeenCalled();
		});

		test('stores the reference values without reloading the iOS widgets', async () => {
			notifyWidgetChange.mockClear();
			const body = {
				nutrientReferenceSet: 'custom',
				customNutrientReferences: { iron: 15, vitaminD: 20 }
			};
			mockUpdateResult = { ...TEST_PREFERENCES, ...body };
			const response = await PATCH(createMockEvent({ user: TEST_USER, body, method: 'PATCH' }));
			await expectResponseContract('PATCH', '/api/preferences', response);
			const data = await response.json();

			expect(response.status).toBe(200);
			expect(data.preferences).toMatchObject(body);
			expect(notifyWidgetChange).not.toHaveBeenCalled();
		});

		test('handles partial update with widget visibility flags', async () => {
			mockUpdateResult = {
				...TEST_PREFERENCES,
				showWeightWidget: false,
				showTopFoodsWidget: false
			};
			const event = createMockEvent({
				user: TEST_USER,
				body: { showWeightWidget: false, showTopFoodsWidget: false },
				method: 'PATCH'
			});

			const response = await PATCH(event);
			await expectResponseContract('PATCH', '/api/preferences', response);
			const data = await response.json();

			expect(response.status).toBe(200);
			expect(data.preferences).toBeTruthy();
		});

		test('returns 400 when payload has invalid type for boolean field', async () => {
			mockUpdateResult = null;
			const event = createMockEvent({
				user: TEST_USER,
				body: { showChartWidget: 'not-a-boolean' },
				method: 'PATCH'
			});

			const response = await PATCH(event);
			// Not asserted: details is ZodError#format()'s recursive tree, which validationErrorResponseSchema can't describe without oasdiff flagging a breaking change (see shared.ts).

			expect(response.status).toBe(400);
		});

		test('returns 400 with validation error message', async () => {
			mockUpdateResult = null;
			const event = createMockEvent({
				user: TEST_USER,
				body: { showChartWidget: 'not-a-boolean' },
				method: 'PATCH'
			});

			const response = await PATCH(event);
			// Not asserted: details is ZodError#format()'s recursive tree, which validationErrorResponseSchema can't describe without oasdiff flagging a breaking change (see shared.ts).
			const data = await response.json();

			expect(response.status).toBe(400);
			expect(data.error).toBe('Validation failed');
		});
	});
});
