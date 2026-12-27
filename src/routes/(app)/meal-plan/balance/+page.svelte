<script lang="ts">
	import * as Sentry from '@sentry/sveltekit';
	import { page } from '$app/state';
	import { Button } from '$lib/components/ui/button/index.js';
	import ScreenHeader from '$lib/components/ledger/ScreenHeader.svelte';
	import LedgerSection from '$lib/components/ledger/LedgerSection.svelte';
	import LedgerBar from '$lib/components/ledger/LedgerBar.svelte';
	import EmptyState from '$lib/components/ledger/EmptyState.svelte';
	import BottomActionBar from '$lib/components/ledger/BottomActionBar.svelte';
	import NumText from '$lib/components/ledger/NumText.svelte';
	import { useLiveQuery } from '$lib/db/live.svelte';
	import { planBalance } from '$lib/meal-plan/balance';
	import { emptySlots } from '$lib/meal-plan/fill';
	import { planWeek, weekStart } from '$lib/meal-plan/plan';
	import { goalsService } from '$lib/services/goals-service.svelte';
	import { mealPlanService } from '$lib/services/meal-plan-service.svelte';
	import { loadShoppingData, type ShoppingData } from '$lib/services/shopping-data';
	import { goto } from '$lib/i18n';
	import { MACRO_BAR_CLASS } from '$lib/utils/colors';
	import { isValidIsoDate, shiftDate, today } from '$lib/utils/dates';
	import { chosenMealTypes, FILL_RULES_KEY, parseFillRules } from '$lib/utils/fill-rules';
	import { orderMealTypes } from '$lib/utils/meals';
	import { mealTypeService } from '$lib/services/meal-type-service.svelte';
	import { preferencesService } from '$lib/services/preferences-service.svelte';
	import { formatNumber } from '$lib/utils/number';
	import { goalRows, groupView } from '$lib/utils/plan-balance-view';
	import type { DexiePlannedMeal } from '$lib/db/types';
	import * as m from '$lib/paraglide/messages';

	const asked = $derived(page.url.searchParams.get('week'));
	const start = $derived(weekStart(asked && isValidIsoDate(asked) ? asked : today()));
	const end = $derived(shiftDate(start, 6));

	const mealsQuery = useLiveQuery(
		() => mealPlanService.planned(shiftDate(start, -3), end),
		[] as DexiePlannedMeal[]
	);
	const goalsQuery = useLiveQuery(() => goalsService.goals(), undefined);
	const customQuery = useLiveQuery(() => mealTypeService.mealTypes(), []);
	const prefsQuery = useLiveQuery(() => preferencesService.preferences(), undefined);
	const meals = $derived(mealsQuery.value);
	const weekMeals = $derived(meals.filter((meal) => meal.date >= start && meal.date <= end));
	const week = $derived(planWeek(weekMeals, start));

	$effect(() => {
		void mealPlanService.refresh(shiftDate(start, -3), end);
	});
	$effect(() => {
		void goalsService.refresh();
	});

	let data = $state.raw<ShoppingData | null>(null);
	const sources = $derived(
		weekMeals.map((meal) => `${meal.foodId ?? ''}|${meal.recipeId ?? ''}`).join()
	);
	let loads = 0;
	$effect(() => {
		void sources;
		const run = ++loads;
		if (mealsQuery.loading) return;
		void loadShoppingData(mealsQuery.value, { missingOnly: true })
			.then((loaded) => {
				if (run === loads) data = loaded;
			})
			.catch((err) => Sentry.captureException(err, { extra: { context: 'balance.load' } }));
	});

	const balance = $derived(
		data ? planBalance({ meals: weekMeals, date: start, ...data }) : undefined
	);
	const groups = $derived(balance?.groups.map((row) => groupView(row, balance.days)) ?? []);
	const goals = $derived(goalRows(week.average, goalsQuery.value));
	const gaps = $derived(
		emptySlots(
			meals,
			start,
			today(),
			chosenMealTypes(
				parseFillRules(
					typeof localStorage === 'undefined' ? null : localStorage.getItem(FILL_RULES_KEY)
				),
				orderMealTypes(
					customQuery.value.map((type) => type.name),
					prefsQuery.value?.mealOrder
				)
			)
		).length
	);
	const notes = $derived(
		balance?.uncounted
			? balance.uncounted === 1
				? m.mealplan_uncounted_one()
				: m.mealplan_uncounted({ count: balance.uncounted })
			: null
	);
</script>

<svelte:head>
	<title>{m.mealplan_balance()} — {m.app_title()}</title>
</svelte:head>

<div class="mx-auto flex w-full max-w-2xl flex-1 flex-col gap-[22px]">
	<ScreenHeader
		eyebrow={m.mealplan_balance_eyebrow({ week: week.isoWeek, days: week.plannedDays })}
		title={m.mealplan_balance()}
		backHref="/meal-plan?week={start}"
	/>

	{#if groups.length === 0}
		{#if balance}
			<EmptyState title={m.mealplan_balance_empty()} />
		{:else}
			<p class="type-label text-ink-secondary">{m.mealplan_loading()}</p>
		{/if}
	{:else}
		{#if goals.length > 0}
			<LedgerSection
				id="balance-goals"
				title={m.mealplan_balance_goals()}
				status={m.mealplan_balance_average()}
			>
				{#each goals as row (row.key)}
					<div class="flex flex-col gap-2 border-b border-hairline py-2.5">
						<div class="flex items-baseline justify-between gap-3">
							<span class="type-body text-ink">{row.label}</span>
							<span class="type-row-value text-ink">
								{formatNumber(row.value)}{row.unit}
								<span class="text-ink-secondary">/ {formatNumber(row.goal)}{row.unit}</span>
							</span>
						</div>
						<LedgerBar value={row.value / row.goal} fillClass={MACRO_BAR_CLASS[row.key]} />
					</div>
				{/each}
			</LedgerSection>
		{/if}

		<LedgerSection
			id="balance-swiss"
			title={m.mealplan_balance_swiss()}
			total="{balance?.met} / {groups.length}"
		>
			{#each groups as row (row.group)}
				<div
					class="flex items-start justify-between gap-3 border-b border-hairline py-2.5"
					data-testid="balance-{row.group}"
				>
					<span class="flex min-w-0 flex-col gap-[3px]">
						<span class="type-body break-words text-ink">{row.label}</span>
						<span class="type-label text-ink-secondary"><NumText text={row.hint} /></span>
					</span>
					<span class="flex shrink-0 flex-col items-end gap-[3px] text-right">
						<span class="type-row-value text-ink">{row.value}</span>
						<span class="type-label {row.verdict === 'met' ? 'text-positive' : 'text-warning'}"
							>{row.word}</span
						>
					</span>
				</div>
			{/each}
		</LedgerSection>

		<p class="type-label text-ink-secondary">
			{m.mealplan_balance_note()}
			{#if notes}<NumText text={notes} />{/if}
			<a
				href={m.mealplan_balance_source_url()}
				target="_blank"
				rel="noopener noreferrer"
				class="font-medium text-ledger-accent hover:underline">{m.mealplan_balance_source()}</a
			>
		</p>
	{/if}

	{#if gaps > 0}
		<div class="mt-auto">
			<BottomActionBar>
				<Button size="lg" class="flex-1" onclick={() => goto(`/meal-plan/fill?week=${start}`)}>
					{m.mealplan_fill()}
				</Button>
			</BottomActionBar>
		</div>
	{/if}
</div>
