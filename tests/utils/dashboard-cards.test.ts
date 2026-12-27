import { describe, expect, test } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const read = (path: string) => readFileSync(join(process.cwd(), path), 'utf8');

describe('Today (Ledger) structure', () => {
	test('Today opens with its own header and the calories-left headline', () => {
		const source = read('src/routes/(app)/home/+page.svelte');

		expect(source).toContain('<ScreenHeader eyebrow={headerDayLabel(activeDate)}');
		expect(source).toContain('<TodayHeadline');
		expect(source).toContain('dashboardStyle={true}');
	});

	test('the headline follows the todayHeroFigure rule, with the overage in the destructive colour', () => {
		const source = read('src/lib/components/dashboard/TodayHeadline.svelte');

		expect(source).toContain('todayHero({');
		expect(source).toContain('tone={hero.tone}');
		expect(source).toContain("barClass={hero.over ? 'bg-destructive' : 'bg-ledger-accent'}");
		for (const key of [
			'ledger_kcal_left',
			'ledger_kcal_over',
			'ledger_kcal_eaten_unit',
			'ledger_kcal_budget',
			'ledger_kcal_left_caption',
			'ledger_kcal_over_caption',
			'ledger_kcal_eaten',
			'ledger_kcal_goal'
		]) {
			expect(source).toContain(`m.${key}(`);
		}
	});

	test('Today and past days pass the preference to the headline once goals and preferences loaded', () => {
		const home = read('src/routes/(app)/home/+page.svelte');
		const history = read('src/routes/(app)/history/[date]/+page.svelte');

		expect(home).toContain('figure={userPrefs?.todayHeroFigure}');
		expect(history).toContain('figure={prefsQuery.value?.todayHeroFigure}');
		for (const source of [home, history]) {
			expect(source).toMatch(
				/\{#if !goalsQuery\.loading && !prefsQuery\.loading\}\s*<TodayHeadline/
			);
		}
	});

	test('dashboard widgets render as Ledger groups through DashboardCard', () => {
		const widgetFiles = [
			'src/lib/components/favorites/FavoritesWidget.svelte',
			'src/lib/components/supplements/SupplementChecklist.svelte',
			'src/lib/components/weight/WeightWidget.svelte'
		];

		for (const file of widgetFiles) {
			expect(read(file)).toContain('DashboardCard');
		}
		expect(read('src/lib/components/dashboard/DashboardCard.svelte')).toContain('<SectionHeader');
	});

	test('a meal is a section header on an ink rule with its entries as rows', () => {
		const source = read('src/lib/components/entries/MealSection.svelte');

		expect(source).toMatch(/<SectionHeader\s+title=\{label\}/);
		expect(source).toContain('m.ledger_add_to_meal({ meal: label })');
		expect(source).toContain('const label = $derived(mealLabel(title));');
	});
});
