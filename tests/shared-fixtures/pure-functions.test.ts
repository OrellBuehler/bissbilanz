import { describe, expect, it } from 'vitest';

import { classifyGoalOutcome, summarizeGoalAdherence } from '$lib/analytics/goal-adherence';
import { adjustCalorieGoalForActivity, adjustGoalsForActivity } from '$lib/utils/activity-goals';
import {
	budgetCandidates,
	suggestForRemainingBudget,
	usualServings
} from '$lib/utils/budget-suggestions';
import { convertQuantityForMacros, type ServingUnit } from '$lib/units';
import {
	caloriesPerHundredGrams,
	cookedWeightServingSize,
	gramsToServings,
	recipeServingAmount
} from '$lib/utils/recipe-yield';
import { recipeScaleFactor, scaleIngredients } from '$lib/utils/recipe-scaling';
import { isVolumeBasis, parseDecimal, parseRows } from '$lib/label-parser';
import { aiUnlock } from '$lib/utils/ai-unlock';
import { todayHero } from '$lib/utils/today-hero';
import { ratingPrompt, type RatingPromptInput } from '$lib/utils/rating-prompt';
import {
	formatScheduleRule,
	isScheduleDue,
	legacyScheduleFromRule,
	nextScheduleDay,
	normalizeScheduleRule,
	parseScheduleRule,
	scheduleRuleFromLegacy,
	supplementScheduleRule
} from '$lib/utils/supplement-schedule';
import { boundAppleNonce } from '$lib/server/apple-nonce';
import { acceptQueued, applyEvent, isFollowed, seedThread } from '$lib/chat/folder';
import { chatTurn, type ChatTurnItem } from '$lib/chat/turn';
import type { ChatConversationDetail, ChatEvent, ChatMessageQueued } from '$lib/chat/types';
import { referenceIntake } from '$lib/analytics/niacin-equivalents';
import { assessAdequacy } from '$lib/analytics/nutrient-reference';
import {
	customReferencesPayload,
	nutrientReferenceSet,
	nutrientReferenceTable,
	referenceValues,
	sodiumCeilingMg
} from '$lib/analytics/nutrient-reference-sets';
import { intakeEstimate, lowerBoundVerdict } from '$lib/analytics/supplement-intake';
import {
	casesFor,
	diff,
	expectedFor,
	loadFixture,
	type FixtureCase,
	type FixtureFile
} from './helpers';
import { runRecipeMacros } from './runners';

/**
 * Cross-platform consistency for goal rules, recipe math, label parsing,
 * budget suggestions, Today's big number, the nutrient reference sets, the assistant chat's
 * tool step rows and the server-bound Sign in with Apple nonce. The same JSON fixtures (tests/fixtures/shared/) are
 * asserted by the Kotlin shared module (SharedFixturesTest) and the iOS app
 * (SharedFixtureTests), so the three implementations cannot drift apart
 * unnoticed.
 */

const labelKeys = [
	'calories',
	'protein',
	'carbs',
	'fat',
	'fiber',
	'sugar',
	'saturatedFat',
	'salt',
	'sodium'
] as const;

type ChatQueueInput = {
	detail: ChatConversationDetail;
	steps: ({ event: ChatEvent } | { response: ChatMessageQueued })[];
};

const chatQueue = (input: ChatQueueInput) => {
	const thread = input.steps.reduce(
		(current, step) =>
			'event' in step ? applyEvent(current, step.event) : acceptQueued(current, step.response),
		seedThread(input.detail)
	);
	return {
		messages: thread.messages.map((message) => message.id),
		queued: thread.queued.map(({ id, holdReason }) => ({ id, holdReason })),
		activeRun: thread.activeRun?.id ?? null,
		follows: isFollowed(thread)
	};
};

const chatTurnItem = (item: ChatTurnItem) =>
	item.kind === 'steps'
		? {
				key: item.key,
				kind: item.kind,
				state: item.state,
				headline: item.headline.label,
				steps: item.steps.length,
				failed: item.failed,
				failure: item.failure,
				lines: item.lines.map((line) => ({
					label: line.step.label,
					state: line.step.state,
					count: line.count,
					failure: line.step.summary
				}))
			}
		: { key: item.key, kind: item.kind };

function run(c: FixtureCase): unknown {
	const i = c.input;
	switch (c.fn) {
		case 'classifyGoalOutcome':
			return classifyGoalOutcome(i.rule, i.value, i.goal);
		case 'adjustGoalsForActivity': {
			const { activityBonus, ...goals } = adjustGoalsForActivity(i.goals, i.activityCalories, {
				enabled: i.enabled,
				creditPercent: i.creditPercent
			})!;
			return { activityBonus, goals };
		}
		case 'adjustCalorieGoalForActivity':
			return adjustCalorieGoalForActivity(i.calorieGoal, i.activityCalories, {
				enabled: i.enabled,
				creditPercent: i.creditPercent
			});
		case 'summarizeGoalAdherence':
			return summarizeGoalAdherence(i.days, i.goals, i.activity).macros;
		case 'convertQuantityForMacros':
			return convertQuantityForMacros(i.quantity, i.from as ServingUnit, i.to as ServingUnit);
		case 'recipeMacros':
			return runRecipeMacros(i);
		case 'cookedWeightServingSize':
			return cookedWeightServingSize(i.cookedWeight, i.totalServings);
		case 'gramsToServings':
			return gramsToServings(i.grams, i.cookedWeight, i.totalServings);
		case 'caloriesPerHundredGrams':
			return caloriesPerHundredGrams(i.calories, i.cookedWeight);
		case 'recipeScaleFactor':
			return recipeScaleFactor(
				{ totalServings: i.totalServings, cookedWeight: i.cookedWeight },
				i.amount,
				i.mode
			);
		case 'scaleIngredients':
			return scaleIngredients(i.ingredients, i.factor);
		case 'recipeServingAmount':
			return recipeServingAmount(i.cookedWeight, i.totalServings, i.ingredients);
		case 'parseRows': {
			const parsed = parseRows(i.rows);
			return {
				...Object.fromEntries(labelKeys.map((k) => [k, parsed[k] ?? null])),
				isVolume: isVolumeBasis(i.rows)
			};
		}
		case 'isVolumeBasis':
			return isVolumeBasis(i.rows);
		case 'parseDecimal':
			return parseDecimal(i.token, i.energyKJ);
		case 'suggestForRemainingBudget':
			return suggestForRemainingBudget(i as Parameters<typeof suggestForRemainingBudget>[0]);
		case 'usualServings':
			return usualServings(i.newestFirst);
		case 'budgetCandidates':
			return budgetCandidates(i.today, i.items, i.history);
		case 'todayHero':
			return todayHero({
				mode: i.mode,
				eaten: i.eaten,
				goal: i.goal,
				activityBonus: i.activityBonus
			});
		case 'nutrientReference': {
			const entry = nutrientReferenceTable(i.set, i.custom).find(
				(e) => e.nutrientKey === i.nutrientKey
			)!;
			return { source: entry.source, ...assessAdequacy(entry, i.intake, i.sex, i.avgCalories) };
		}
		case 'nutrientReferenceSet':
			return nutrientReferenceSet(i.value);
		case 'referenceValues':
			return referenceValues(i.set, i.sex);
		case 'customReferencesPayload':
			return customReferencesPayload(i.values, i.sex);
		case 'sodiumCeilingMg':
			return sodiumCeilingMg(i.set, i.custom);
		case 'referenceIntake':
			return referenceIntake(i.nutrientKey, i.amount, i.protein);
		case 'intakeEstimate':
			return intakeEstimate(i.days, i.supplemented);
		case 'lowerBoundVerdict':
			return lowerBoundVerdict(i.verdict, i.type);
		case 'appleBoundNonce':
			return boundAppleNonce(i.rawNonce, i.serverOrigin);
		case 'chatQueue':
			return chatQueue(i as ChatQueueInput);
		case 'chatTurn':
			return {
				items: chatTurn(
					{
						id: 'm',
						conversationId: 'c',
						role: 'assistant',
						status: i.status,
						reason: i.reason ?? null,
						runId: null,
						parts: i.parts,
						createdAt: '',
						updatedAt: ''
					},
					i.working
				).map(chatTurnItem)
			};
		case 'normalizeScheduleRule':
			return normalizeScheduleRule(i.rule);
		case 'isScheduleDue':
			return isScheduleDue(parseScheduleRule(i.rule), i.startDate, i.day);
		case 'scheduleRuleFromLegacy':
			return ruleText(scheduleRuleFromLegacy(i.scheduleType, i.scheduleDays));
		case 'legacyScheduleFromRule':
			return legacyScheduleFromRule(parseScheduleRule(i.rule)!);
		case 'ratingPrompt':
			return ratingPrompt(i as unknown as RatingPromptInput);
		case 'aiUnlock':
			return aiUnlock(i.pending, i.capability);
		case 'supplementScheduleRule':
			return ruleText(supplementScheduleRule(i as Parameters<typeof supplementScheduleRule>[0]));
		case 'nextScheduleDay':
			return nextScheduleDay(parseScheduleRule(i.rule), i.startDate, i.from);
		default:
			throw new Error(`no web harness for fn ${c.fn}`);
	}
}

function ruleText(rule: ReturnType<typeof parseScheduleRule>) {
	return rule ? formatScheduleRule(rule) : null;
}

function suite(file: string, fixture: FixtureFile) {
	describe(`shared fixtures: ${file}`, () => {
		const cases = casesFor(fixture, 'web');
		it('has cases', () => expect(cases.length).toBeGreaterThan(0));
		it.each(cases.map((c) => [`${c.fn}/${c.name}`, c] as const))('%s', (_label, c) => {
			const mismatches = diff(run(c), expectedFor(c, 'web'), fixture.tolerance ?? 1e-9);
			expect(mismatches).toEqual([]);
		});
	});
}

for (const file of [
	'goal-rules.json',
	'recipe-math.json',
	'label-parsing.json',
	'budget-suggestions.json',
	'today-hero.json',
	'rating-prompt.json',
	'ai-unlock.json',
	'nutrient-references.json',
	'apple-nonce.json',
	'chat-steps.json',
	'chat-queue.json',
	'supplement-schedule.json',
	'supplement-intake.json'
]) {
	suite(file, loadFixture(file));
}
