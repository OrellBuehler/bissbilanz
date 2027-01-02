import { describe, it, expect, beforeAll, afterAll, beforeEach, vi } from 'vitest';
import {
	createTestDatabase,
	dropTestDatabase,
	runTestMigrations,
	getTestDB,
	closeTestDB
} from './helpers';
import { users, userPreferences } from '$lib/server/schema';

const DB_NAME = 'test_preferences';
let dbUrl: string;

beforeAll(async () => {
	dbUrl = await createTestDatabase(DB_NAME);
	await runTestMigrations(dbUrl);

	const db = getTestDB(dbUrl);
	vi.doMock('$lib/server/db', () => ({ getDB: () => db }));
});

afterAll(async () => {
	await closeTestDB(dbUrl);
	await dropTestDatabase(DB_NAME);
});

let userId: string;

beforeEach(async () => {
	const db = getTestDB(dbUrl);
	await db.delete(users);

	const [user] = await db
		.insert(users)
		.values({ infomaniakSub: `preferences-test-${Date.now()}` })
		.returning();
	userId = user.id;
});

describe('preferences aiTaskProcessor / aiTaskAutoLog (integration)', () => {
	it('defaults to assistant / auto-log off once the row exists', async () => {
		const { updatePreferences, getPreferences } = await import('$lib/server/preferences');

		// Any update creates the preferences row with column defaults applied.
		const created = await updatePreferences(userId, { showChartWidget: true });
		expect(created.success).toBe(true);

		const prefs = await getPreferences(userId);
		expect(prefs?.aiTaskProcessor).toBe('assistant');
		expect(prefs?.aiTaskAutoLog).toBe(false);
	});

	it('round-trips an update to device + auto-log on', async () => {
		const { updatePreferences, getPreferences } = await import('$lib/server/preferences');

		const result = await updatePreferences(userId, {
			aiTaskProcessor: 'device',
			aiTaskAutoLog: true
		});
		expect(result.success).toBe(true);
		if (result.success) {
			expect(result.data?.aiTaskProcessor).toBe('device');
			expect(result.data?.aiTaskAutoLog).toBe(true);
		}

		const prefs = await getPreferences(userId);
		expect(prefs?.aiTaskProcessor).toBe('device');
		expect(prefs?.aiTaskAutoLog).toBe(true);
	});

	it('rejects an invalid aiTaskProcessor before it reaches the database', async () => {
		const { updatePreferences } = await import('$lib/server/preferences');
		const result = await updatePreferences(userId, { aiTaskProcessor: 'gemini' });
		expect(result.success).toBe(false);
	});
});

describe('preferences assistant options (integration)', () => {
	it('turns every option on once the row exists, and for a user without a row', async () => {
		const { updatePreferences, getPreferences } = await import('$lib/server/preferences');
		const { loadAssistantOptions } = await import('$lib/server/claude/assistant-options');
		const on = {
			researchNutrients: true,
			webResearch: true,
			realServings: true,
			createFoods: true
		};
		expect(await loadAssistantOptions(userId)).toEqual(on);

		await updatePreferences(userId, { showChartWidget: true });
		const prefs = await getPreferences(userId);
		expect(prefs).toMatchObject({
			aiResearchNutrients: true,
			aiWebResearch: true,
			aiRealServings: true,
			aiTaskCreateFoods: true
		});
		expect(await loadAssistantOptions(userId)).toEqual(on);
	});

	it('stores each option on its own and leaves the others alone', async () => {
		const { updatePreferences, getPreferences } = await import('$lib/server/preferences');
		const { loadAssistantOptions } = await import('$lib/server/claude/assistant-options');

		const result = await updatePreferences(userId, { aiWebResearch: false });
		expect(result.success).toBe(true);
		expect(await loadAssistantOptions(userId)).toEqual({
			researchNutrients: true,
			webResearch: false,
			realServings: true,
			createFoods: true
		});

		await updatePreferences(userId, { aiResearchNutrients: false, aiTaskCreateFoods: false });
		expect(await loadAssistantOptions(userId)).toEqual({
			researchNutrients: false,
			webResearch: false,
			realServings: true,
			createFoods: false
		});
		expect((await getPreferences(userId))?.aiRealServings).toBe(true);
	});
});

describe('preferences chat approvals (integration)', () => {
	it('asks for everything by default and stores each approval on its own', async () => {
		const { updatePreferences, getPreferences } = await import('$lib/server/preferences');
		const { NO_CHAT_APPROVALS, loadChatApprovals } =
			await import('$lib/server/claude/chat/approvals');
		expect(await loadChatApprovals(userId)).toEqual(NO_CHAT_APPROVALS);

		await updatePreferences(userId, { chatAutoApproveDiaryDeletes: true });
		expect(await loadChatApprovals(userId)).toEqual({ ...NO_CHAT_APPROVALS, diaryDeletes: true });
		expect(await getPreferences(userId)).toMatchObject({
			chatAutoApproveAll: false,
			chatAutoApproveDiaryDeletes: true,
			chatAutoApproveLibraryDeletes: false,
			chatAutoApproveLibraryChanges: false,
			chatAutoApproveBulkChanges: false,
			chatAutoApprovePreferences: false
		});

		await updatePreferences(userId, { chatAutoApproveAll: true });
		await updatePreferences(userId, { showChartWidget: false });
		expect(await loadChatApprovals(userId)).toEqual({
			...NO_CHAT_APPROVALS,
			all: true,
			diaryDeletes: true
		});
	});
});

describe('preferences showRatingPromptWidget (integration)', () => {
	it('is on by default and stays off through other updates once switched off', async () => {
		const { updatePreferences, getPreferences } = await import('$lib/server/preferences');

		await updatePreferences(userId, { showChartWidget: true });
		expect((await getPreferences(userId))?.showRatingPromptWidget).toBe(true);

		await updatePreferences(userId, { showRatingPromptWidget: false });
		await updatePreferences(userId, { showWeightWidget: false });
		expect((await getPreferences(userId))?.showRatingPromptWidget).toBe(false);
	});
});

describe('preferences todayHeroFigure (integration)', () => {
	it('defaults to remaining, stores a choice and keeps it through other updates', async () => {
		const { updatePreferences, getPreferences } = await import('$lib/server/preferences');

		await updatePreferences(userId, { showChartWidget: true });
		expect((await getPreferences(userId))?.todayHeroFigure).toBe('remaining');

		const result = await updatePreferences(userId, { todayHeroFigure: 'budget' });
		expect(result.success).toBe(true);
		if (result.success) expect(result.data?.todayHeroFigure).toBe('budget');

		await updatePreferences(userId, { showChartWidget: false });
		expect((await getPreferences(userId))?.todayHeroFigure).toBe('budget');

		expect((await updatePreferences(userId, { todayHeroFigure: 'left' })).success).toBe(false);
		expect((await getPreferences(userId))?.todayHeroFigure).toBe('budget');
	});
});

describe('preferences nutrient reference values (integration)', () => {
	it('defaults to US, stores the set and the values and keeps the values across sets', async () => {
		const { updatePreferences, getPreferences } = await import('$lib/server/preferences');

		await updatePreferences(userId, { showChartWidget: true });
		expect(await getPreferences(userId)).toMatchObject({
			nutrientReferenceSet: 'us',
			customNutrientReferences: null
		});

		const result = await updatePreferences(userId, {
			nutrientReferenceSet: 'custom',
			customNutrientReferences: { iron: 15, vitaminD: 20.5 }
		});
		expect(result.success).toBe(true);
		expect(await getPreferences(userId)).toMatchObject({
			nutrientReferenceSet: 'custom',
			customNutrientReferences: { iron: 15, vitaminD: 20.5 }
		});

		await updatePreferences(userId, { nutrientReferenceSet: 'ch' });
		expect(await getPreferences(userId)).toMatchObject({
			nutrientReferenceSet: 'ch',
			customNutrientReferences: { iron: 15, vitaminD: 20.5 }
		});

		expect(
			(await updatePreferences(userId, { customNutrientReferences: { iron: -1 } })).success
		).toBe(false);
		await updatePreferences(userId, { customNutrientReferences: null });
		expect((await getPreferences(userId))?.customNutrientReferences).toBeNull();
	});
});

describe('preferences activityCreditPercent (integration)', () => {
	it('credits half for a new row and keeps a stored 100', async () => {
		const { updatePreferences, getPreferences } = await import('$lib/server/preferences');

		await updatePreferences(userId, { activityGoalAdjustment: true });
		expect((await getPreferences(userId))?.activityCreditPercent).toBe(50);

		await updatePreferences(userId, { activityCreditPercent: 100 });
		await updatePreferences(userId, { showChartWidget: false });
		expect((await getPreferences(userId))?.activityCreditPercent).toBe(100);
	});

	it('gives a row inserted without a value the column default', async () => {
		const db = getTestDB(dbUrl);
		const [row] = await db.insert(userPreferences).values({ userId }).returning();
		expect(row.activityCreditPercent).toBe(50);
	});
});
