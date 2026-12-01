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

	test('the headline shows calories left, or the overage in the destructive colour', () => {
		const source = read('src/lib/components/dashboard/TodayHeadline.svelte');

		expect(source).toContain('m.ledger_kcal_left()');
		expect(source).toContain('m.ledger_kcal_over()');
		expect(source).toContain("tone={over ? 'destructive' : 'accent'}");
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

		expect(source).toContain('<SectionHeader title={label}');
		expect(source).toContain('m.ledger_add_to_meal({ meal: label })');
		expect(source).toContain('const label = $derived(mealLabel(title));');
	});
});
