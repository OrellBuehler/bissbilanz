<script lang="ts">
	import * as Sentry from '@sentry/sveltekit';
	import { untrack } from 'svelte';
	import { page } from '$app/state';
	import { toast } from 'svelte-sonner';
	import ChevronLeft from '@lucide/svelte/icons/chevron-left';
	import ChevronRight from '@lucide/svelte/icons/chevron-right';
	import Ellipsis from '@lucide/svelte/icons/ellipsis';
	import Plus from '@lucide/svelte/icons/plus';
	import * as DropdownMenu from '$lib/components/ui/dropdown-menu/index.js';
	import { Button } from '$lib/components/ui/button/index.js';
	import ScreenHeader from '$lib/components/ledger/ScreenHeader.svelte';
	import HeaderAction from '$lib/components/ledger/HeaderAction.svelte';
	import HeroNumber from '$lib/components/ledger/HeroNumber.svelte';
	import MacroColumns, { type MacroColumn } from '$lib/components/ledger/MacroColumns.svelte';
	import LedgerBar from '$lib/components/ledger/LedgerBar.svelte';
	import SectionHeader from '$lib/components/ledger/SectionHeader.svelte';
	import SectionAction from '$lib/components/ledger/SectionAction.svelte';
	import EmptyState from '$lib/components/ledger/EmptyState.svelte';
	import NumText from '$lib/components/ledger/NumText.svelte';
	import PlanMealRow from '$lib/components/meal-plan/PlanMealRow.svelte';
	import PlannedMealSheet from '$lib/components/meal-plan/PlannedMealSheet.svelte';
	import ShoppingCreateSheet from '$lib/components/meal-plan/ShoppingCreateSheet.svelte';
	import { useLiveQuery } from '$lib/db/live.svelte';
	import LedgerRow from '$lib/components/ledger/LedgerRow.svelte';
	import { planBalance } from '$lib/meal-plan/balance';
	import { emptySlots } from '$lib/meal-plan/fill';
	import { planWeek, weekStart } from '$lib/meal-plan/plan';
	import { mealTypeService } from '$lib/services/meal-type-service.svelte';
	import { loadShoppingData, type ShoppingData } from '$lib/services/shopping-data';
	import { chosenMealTypes, FILL_RULES_KEY, parseFillRules } from '$lib/utils/fill-rules';
	import { orderMealTypes } from '$lib/utils/meals';
	import { mealPlanService } from '$lib/services/meal-plan-service.svelte';
	import { goalsService } from '$lib/services/goals-service.svelte';
	import { preferencesService } from '$lib/services/preferences-service.svelte';
	import { foodService } from '$lib/services/food-service.svelte';
	import { recipeService } from '$lib/services/recipe-service.svelte';
	import { openLogFood } from '$lib/stores/log-food.svelte';
	import { goto } from '$lib/i18n';
	import { isValidIsoDate, shiftDate, today } from '$lib/utils/dates';
	import { formatKcal } from '$lib/utils/number';
	import { mealShortLabel, planMealTypes, weekEyebrow } from '$lib/utils/meal-plan-view';
	import { planDayLabel, weekdayDayLabel } from '$lib/utils/ledger-dates';
	import type { DexiePlannedMeal } from '$lib/db/types';
	import * as m from '$lib/paraglide/messages';

	const asked = $derived(page.url.searchParams.get('week'));
	const start = $derived(weekStart(asked && isValidIsoDate(asked) ? asked : today()));
	const end = $derived(shiftDate(start, 6));
	const thisWeek = $derived(start === weekStart(today()));

	const mealsQuery = useLiveQuery(
		() => mealPlanService.planned(shiftDate(start, -7), shiftDate(start, 13)),
		[] as DexiePlannedMeal[]
	);
	const goalsQuery = useLiveQuery(() => goalsService.goals(), undefined);
	const prefsQuery = useLiveQuery(() => preferencesService.preferences(), undefined);

	const meals = $derived(mealsQuery.value);
	const weekMeals = $derived(meals.filter((meal) => meal.date >= start && meal.date <= end));
	const week = $derived(planWeek(weekMeals, start));
	const goals = $derived(goalsQuery.value);
	const mealOrder = $derived(prefsQuery.value?.mealOrder);
	const gridTypes = $derived(planMealTypes(weekMeals, mealOrder));
	const previousHasMeals = $derived(meals.some((meal) => meal.date < start));
	const openMeals = $derived(weekMeals.some((meal) => !meal.logged));

	$effect(() => {
		void mealPlanService.refresh(shiftDate(start, -7), shiftDate(start, 13));
	});
	$effect(() => {
		void goalsService.refresh();
		void preferencesService.refresh();
		void foodService.refresh();
		void recipeService.refresh();
	});

	let data = $state.raw<ShoppingData | null>(null);
	const sources = $derived(
		weekMeals.map((meal) => `${meal.foodId ?? ''}|${meal.recipeId ?? ''}`).join()
	);
	let loads = 0;
	$effect(() => {
		void sources;
		const run = ++loads;
		void untrack(() => loadShoppingData(weekMeals, { missingOnly: true }))
			.then((loaded) => {
				if (run === loads) data = loaded;
			})
			.catch((err) => Sentry.captureException(err, { extra: { context: 'meal-plan.balance' } }));
	});
	const balance = $derived(
		data ? planBalance({ meals: weekMeals, date: start, ...data }) : undefined
	);

	const customQuery = useLiveQuery(() => mealTypeService.mealTypes(), []);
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
					mealOrder
				)
			)
		).length
	);
	const fill = () => goto(`/meal-plan/fill?week=${start}`);

	let sheetOpen = $state(false);
	let sheetId = $state<string | null>(null);
	const sheetMeal = $derived(meals.find((meal) => meal.id === sheetId) ?? null);
	let createOpen = $state(false);

	const openMeal = (meal: DexiePlannedMeal) => {
		sheetId = meal.id;
		sheetOpen = true;
	};

	const plan = (date: string, mealType?: string) => openLogFood({ plan: true, date, mealType });

	const show = (date: string) =>
		goto(weekStart(date) === weekStart(today()) ? '/meal-plan' : `/meal-plan?week=${date}`);

	const openShopping = () => (openMeals ? (createOpen = true) : goto('/shopping'));

	async function copy(from: string, to: string) {
		try {
			const count = await mealPlanService.copy(from, to);
			if (count === 0) toast.info(m.mealplan_copy_nothing());
			else {
				toast.success(count === 1 ? m.mealplan_copied_one() : m.mealplan_copied({ count }));
			}
		} catch (err) {
			Sentry.captureException(err, { extra: { context: 'meal-plan.copy' } });
			toast.error(m.mealplan_save_failed());
		}
	}

	/** A day's meals by the user's meal order, then creation, with the empty default slots. */
	const dayRows = (date: string) => {
		const ofDay = weekMeals.filter((meal) => meal.date === date);
		const slots = date >= today() ? undefined : [];
		return planMealTypes(ofDay, mealOrder, slots).map((type) => ({
			type,
			meals: ofDay.filter((meal) => meal.mealType === type)
		}));
	};

	const hero = $derived.by(() => {
		if (!week.average) return null;
		const eaten = Math.round(week.average.calories);
		const goal = Math.round(goals?.calorieGoal ?? 0);
		return { calories: eaten, goal: goal > 0 ? goal : null };
	});

	const averages = $derived.by((): MacroColumn[] => {
		const average = week.average;
		if (!average) return [];
		const column = (
			key: MacroColumn['key'],
			label: string,
			value: number,
			goal: number | undefined,
			unit: string
		): MacroColumn => ({
			key,
			label,
			value: String(Math.round(value)),
			suffix: goal ? `/${Math.round(goal)}${unit}` : unit,
			progress: goal ? value / goal : null
		});
		return [
			column('calories', m.mealplan_per_day(), average.calories, goals?.calorieGoal, ''),
			column('protein', m.mealplan_protein_per_day(), average.protein, goals?.proteinGoal, ' g'),
			column('carbs', m.macro_carbs(), average.carbs, goals?.carbGoal, ' g'),
			column('fiber', m.mealplan_fiber_per_day(), average.fiber, goals?.fiberGoal, ' g')
		];
	});

	const eyebrow = $derived(weekEyebrow(week));
</script>

<svelte:head>
	<title>{m.mealplan_nav()} — {m.app_title()}</title>
</svelte:head>

{#snippet menuItems()}
	<DropdownMenu.Item onclick={() => copy(start, shiftDate(start, 7))}>
		{m.mealplan_copy_next()}
	</DropdownMenu.Item>
	<DropdownMenu.Item onclick={() => copy(shiftDate(start, -7), start)}>
		{m.mealplan_copy_previous()}
	</DropdownMenu.Item>
{/snippet}

{#snippet arrows()}
	<HeaderAction
		label={m.mealplan_previous_week()}
		icon={ChevronLeft}
		onclick={() => show(shiftDate(start, -7))}
	/>
	<HeaderAction
		label={m.mealplan_next_week()}
		icon={ChevronRight}
		onclick={() => show(shiftDate(start, 7))}
	/>
{/snippet}

<div class="flex flex-col gap-[22px]">
	<ScreenHeader {eyebrow}>
		{#snippet titleContent()}
			<div class="flex items-center gap-4">
				<h1 class="type-title min-w-0 truncate text-ink">
					{#if thisWeek}
						{m.mealplan_nav()}
					{:else}
						<button
							type="button"
							class="type-title text-left text-ink"
							title={m.mealplan_back_to_week()}
							onclick={() => show(today())}>{m.mealplan_nav()}</button
						>
					{/if}
				</h1>
				<div class="-my-2.5 hidden lg:flex">{@render arrows()}</div>
			</div>
		{/snippet}
		{#snippet actions()}
			<div class="flex items-center lg:hidden">
				{@render arrows()}
				<DropdownMenu.Root>
					<DropdownMenu.Trigger>
						{#snippet child({ props })}
							<HeaderAction {...props} label={m.mealplan_menu()} icon={Ellipsis} />
						{/snippet}
					</DropdownMenu.Trigger>
					<DropdownMenu.Content align="end" class="min-w-60">
						{@render menuItems()}
						<DropdownMenu.Item onclick={() => goto('/shopping')}>
							{m.mealplan_open_shopping()}
						</DropdownMenu.Item>
					</DropdownMenu.Content>
				</DropdownMenu.Root>
			</div>
			<div class="mr-3 hidden items-center gap-2.5 lg:flex">
				<DropdownMenu.Root>
					<DropdownMenu.Trigger>
						{#snippet child({ props })}
							<Button {...props} variant="outline">{m.mealplan_copy_week()}</Button>
						{/snippet}
					</DropdownMenu.Trigger>
					<DropdownMenu.Content align="end" class="min-w-60">
						{@render menuItems()}
					</DropdownMenu.Content>
				</DropdownMenu.Root>
				{#if gaps > 0}
					<Button variant="outline" onclick={fill}>{m.mealplan_fill()}</Button>
				{/if}
				<Button onclick={openShopping}>{m.shopping_button()}</Button>
			</div>
		{/snippet}
	</ScreenHeader>

	{#if hero}
		<div class="lg:hidden">
			<HeroNumber
				value={formatKcal(hero.calories)}
				unit={m.mealplan_per_planned_day()}
				size="figure"
				progress={hero.goal ? hero.calories / hero.goal : null}
				progressLabel={m.ledger_calories_progress()}
				progressText={hero.goal
					? m.ledger_calories_progress_text({ eaten: hero.calories, goal: hero.goal })
					: undefined}
			>
				{#snippet leftCaption()}
					{#if hero.goal}
						<NumText
							format={(v) =>
								hero.calories > hero.goal!
									? m.mealplan_over({ value: v })
									: m.mealplan_left({ value: v })}
							value={formatKcal(Math.abs(hero.goal - hero.calories))}
						/>
					{/if}
				{/snippet}
				{#snippet rightCaption()}
					{#if hero.goal}
						<NumText format={(v) => m.mealplan_goal({ value: v })} value={formatKcal(hero.goal)} />
					{/if}
				{/snippet}
			</HeroNumber>
		</div>
		<div class="hidden lg:block">
			<MacroColumns columns={averages} />
		</div>
	{/if}

	{#if balance && balance.groups.length > 0}
		<div class="lg:max-w-sm">
			<LedgerRow
				label={m.mealplan_balance()}
				labelSize="body"
				density="comfortable"
				value={m.mealplan_balance_met({ met: balance.met, total: balance.groups.length })}
				valueFont="text"
				valueTone="ink"
				chevron
				href="/meal-plan/balance?week={start}"
			/>
		</div>
	{/if}

	<div class="flex gap-2.5 lg:hidden">
		{#if gaps > 0}
			<Button variant="outline" size="lg" class="min-w-0 flex-1" onclick={fill}>
				{m.mealplan_fill()}
			</Button>
		{/if}
		<Button size="lg" class="min-w-0 flex-1" onclick={openShopping}>{m.shopping_button()}</Button>
	</div>

	{#if weekMeals.length === 0 && !mealsQuery.loading}
		<EmptyState title={m.mealplan_empty_title()} message={m.mealplan_empty_hint()} class="py-0">
			{#snippet actions()}
				{#if previousHasMeals}
					<Button variant="outline" size="sm" onclick={() => copy(shiftDate(start, -7), start)}>
						{m.mealplan_copy_previous()}
					</Button>
				{/if}
			{/snippet}
		</EmptyState>
	{/if}

	<div class="flex flex-col gap-[22px] lg:hidden">
		{#each week.days as day (day.date)}
			{@const label = planDayLabel(day.date)}
			<section class="flex flex-col" aria-label={label}>
				<SectionHeader
					title={day.date === today() ? `${m.mealplan_today()} · ${label}` : label}
					total={day.meals > 0 && day.calories > 0 ? formatKcal(day.calories) : undefined}
				>
					{#snippet trailing()}
						<SectionAction
							label={m.mealplan_add_day({ day: label })}
							icon={Plus}
							onclick={() => plan(day.date)}
						/>
					{/snippet}
				</SectionHeader>
				<ul class="flex flex-col">
					{#each dayRows(day.date) as slot (slot.type)}
						{#each slot.meals as meal, index (meal.id)}
							<li class="border-b border-hairline">
								<PlanMealRow {meal} {meals} showMeal={index === 0} onOpen={openMeal} />
							</li>
						{:else}
							<li class="border-b border-hairline">
								<button
									type="button"
									class="-mx-2 flex min-h-11 w-[calc(100%+1rem)] items-center gap-3 rounded-md px-2 text-left hover:bg-raised"
									aria-label={m.mealplan_add_slot({
										meal: mealShortLabel(slot.type),
										day: label
									})}
									onclick={() => plan(day.date, slot.type)}
								>
									<span class="type-label w-[4.5rem] shrink-0 text-ink-secondary"
										>{mealShortLabel(slot.type)}</span
									>
									<span class="type-body text-ink-secondary">{m.mealplan_choose()}</span>
								</button>
							</li>
						{/each}
					{/each}
				</ul>
			</section>
		{/each}
	</div>

	<table class="hidden w-full table-fixed border-collapse text-left lg:table">
		<colgroup>
			<col class="w-[4.5rem]" />
		</colgroup>
		<thead>
			<tr class="border-b-[1.5px] border-rule">
				<td></td>
				{#each week.days as day (day.date)}
					{@const label = planDayLabel(day.date)}
					<th scope="col" class="group pr-3 pb-2 align-bottom">
						<span class="flex items-center justify-between gap-1">
							<span
								class="type-eyebrow {day.date === today() ? 'text-ledger-accent' : 'text-ink'}"
								aria-current={day.date === today() ? 'date' : undefined}
								>{weekdayDayLabel(day.date)}</span
							>
							<SectionAction
								class="-my-2 opacity-0 group-hover:opacity-100 focus-visible:opacity-100"
								label={m.mealplan_add_day({ day: label })}
								icon={Plus}
								onclick={() => plan(day.date)}
							/>
						</span>
					</th>
				{/each}
			</tr>
		</thead>
		<tbody>
			{#each gridTypes as type (type)}
				<tr class="border-b border-hairline">
					<th scope="row" class="type-label py-3 pr-2 align-top font-normal text-ink-secondary">
						{mealShortLabel(type)}
					</th>
					{#each week.days as day (day.date)}
						{@const cell = weekMeals.filter(
							(meal) => meal.date === day.date && meal.mealType === type
						)}
						<td class="group py-2 pr-3 align-top">
							<div class="flex flex-col items-start gap-2">
								{#each cell as meal (meal.id)}
									<PlanMealRow {meal} {meals} layout="cell" onOpen={openMeal} />
								{/each}
								{#if day.date >= today()}
									<SectionAction
										class={cell.length > 0
											? 'opacity-0 group-hover:opacity-100 focus-visible:opacity-100'
											: ''}
										label={m.mealplan_add_slot({
											meal: mealShortLabel(type),
											day: planDayLabel(day.date)
										})}
										icon={Plus}
										onclick={() => plan(day.date, type)}
									/>
								{/if}
							</div>
						</td>
					{/each}
				</tr>
			{/each}
		</tbody>
		<tfoot>
			<tr>
				<th scope="row" class="type-label py-3 pr-2 align-top font-semibold text-ink">
					{m.mealplan_kcal_row()}
				</th>
				{#each week.days as day (day.date)}
					<td class="py-3 pr-4 align-top">
						{#if day.calories > 0}
							<span class="type-row-value font-semibold text-ink">{formatKcal(day.calories)}</span>
						{:else}
							<span class="type-meta text-ink-secondary">{m.mealplan_day_open()}</span>
						{/if}
						<LedgerBar
							class="mt-2"
							value={goals?.calorieGoal ? day.calories / goals.calorieGoal : 0}
						/>
					</td>
				{/each}
			</tr>
		</tfoot>
	</table>
</div>

<PlannedMealSheet bind:open={sheetOpen} meal={sheetMeal} {meals} />
<ShoppingCreateSheet bind:open={createOpen} weekOf={start} />
