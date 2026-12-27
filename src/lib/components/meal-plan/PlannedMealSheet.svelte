<script lang="ts">
	import * as Sentry from '@sentry/sveltekit';
	import { untrack } from 'svelte';
	import { toast } from 'svelte-sonner';
	import { parseDate, type DateValue } from '@internationalized/date';
	import ChevronDown from '@lucide/svelte/icons/chevron-down';
	import { ResponsiveModal } from '$lib/components/ui/responsive-modal/index.js';
	import { Button } from '$lib/components/ui/button/index.js';
	import { Calendar } from '$lib/components/ui/calendar/index.js';
	import ChoiceRow from '$lib/components/ledger/ChoiceRow.svelte';
	import FieldRow from '$lib/components/ledger/FieldRow.svelte';
	import LedgerRow from '$lib/components/ledger/LedgerRow.svelte';
	import Stepper from '$lib/components/ledger/Stepper.svelte';
	import { eatenServings, leftoverRest } from '$lib/meal-plan/plan';
	import { mealPlanService, type PlannedMealPatch } from '$lib/services/meal-plan-service.svelte';
	import { mealTypeService } from '$lib/services/meal-type-service.svelte';
	import { preferencesService } from '$lib/services/preferences-service.svelte';
	import { useLiveQuery } from '$lib/db/live.svelte';
	import { openLogFood } from '$lib/stores/log-food.svelte';
	import { goto } from '$lib/i18n';
	import { DEFAULT_MEAL_TYPES, orderMealTypes } from '$lib/utils/meals';
	import { mealLabel } from '$lib/utils/meal-label';
	import { mealKcal, storedCookedServings } from '$lib/utils/meal-plan-view';
	import { planDayLabel } from '$lib/utils/ledger-dates';
	import { formatKcal } from '$lib/utils/number';
	import { shiftDate, today } from '$lib/utils/dates';
	import { logPlannedMeal } from './log-planned';
	import type { DexiePlannedMeal } from '$lib/db/types';
	import * as m from '$lib/paraglide/messages';

	type Props = {
		open: boolean;
		meal: DexiePlannedMeal | null;
		/** The meals around it, for what its leftovers use up. */
		meals: DexiePlannedMeal[];
	};

	let { open = $bindable(false), meal, meals }: Props = $props();

	let date = $state('');
	let mealType = $state('');
	let servings = $state(1);
	let people = $state(1);
	let cooked = $state<number | null>(null);
	let dayPickerOpen = $state(false);
	// The meal as it was opened: only what the user changed since then is written,
	// so a change from another device is not undone.
	let opened = $state.raw<DexiePlannedMeal | null>(null);

	// Only opening another meal resets the fields, not a background refresh of this one.
	$effect.pre(() => {
		if (!open) {
			opened = null;
			return;
		}
		if (!meal || untrack(() => opened?.id) === meal.id) return;
		opened = meal;
		date = meal.date;
		mealType = meal.mealType;
		servings = meal.servings;
		people = meal.people;
		cooked = meal.cookedServings;
		dayPickerOpen = false;
	});

	const prefsQuery = useLiveQuery(() => preferencesService.preferences(), undefined);
	const customMealsQuery = useLiveQuery(() => mealTypeService.mealTypes(), []);
	const mealOptions = $derived(
		orderMealTypes(
			[
				...DEFAULT_MEAL_TYPES,
				...customMealsQuery.value.map((mt: { name: string }) => mt.name),
				...(meal ? [meal.mealType] : [])
			],
			prefsQuery.value?.mealOrder
		).map((value) => ({ value, label: mealLabel(value) }))
	);

	const draft = $derived(meal ? { ...meal, date, mealType, servings, people } : null);
	const others = $derived(
		draft ? meals.map((other) => (other.id === draft.id ? draft : other)) : meals
	);
	const eaten = $derived(draft ? eatenServings(others, draft) : 0);
	const cooks = $derived(!!meal && meal.leftoverOfId === null && meal.quickName === null);
	const cookedShown = $derived(Math.max(cooked ?? 0, eaten));
	const rest = $derived(
		draft
			? leftoverRest(others, {
					...draft,
					cookedServings: cooks ? storedCookedServings(others, draft, cookedShown) : null
				})
			: 0
	);
	const kcal = $derived(draft ? mealKcal(draft) : null);
	const canLog = $derived(!!meal && !meal.logged && date <= today());

	function changes(): PlannedMealPatch {
		if (!meal || !draft || !opened) return {};
		const patch: PlannedMealPatch = {};
		if (date !== opened.date) patch.date = date;
		if (mealType !== opened.mealType) patch.mealType = mealType;
		if (servings !== opened.servings) patch.servings = servings;
		if (people !== opened.people) patch.people = people;
		if (cooks && (cooked !== opened.cookedServings || servings !== opened.servings)) {
			const stored = storedCookedServings(others, draft, cookedShown);
			if (stored !== meal.cookedServings) patch.cookedServings = stored;
		}
		return patch;
	}

	/** Returns the meal as it now is, or null when it could not be saved. */
	async function save(): Promise<DexiePlannedMeal | null> {
		if (!meal) return null;
		const patch = changes();
		const saved = { ...meal, ...patch } as DexiePlannedMeal;
		if (Object.keys(patch).length === 0) return saved;
		try {
			const result = await mealPlanService.update(meal.id, patch);
			return result.status === 'error' ? null : saved;
		} catch (err) {
			Sentry.captureException(err, { extra: { context: 'PlannedMealSheet.save' } });
			toast.error(m.mealplan_save_failed());
			return null;
		}
	}

	async function done() {
		if (await save()) open = false;
	}

	/** Saves what was changed, closes, and goes on with the meal as it now is. */
	async function then(next: (saved: DexiePlannedMeal) => unknown) {
		const saved = await save();
		if (!saved) return;
		open = false;
		await next(saved);
	}

	async function remove() {
		if (!meal) return;
		const { name, logged } = meal;
		open = false;
		const removed = await mealPlanService.delete(meal.id);
		if (!removed) return;
		// Deleting a logged meal unlinks its entry, so restoring it would offer it for logging again.
		const undo = {
			label: m.favorites_undo(),
			onClick: () => void mealPlanService.restore(removed)
		};
		toast.success(m.mealplan_removed({ name }), {
			action: logged ? undefined : undo,
			duration: 5000
		});
	}
</script>

{#snippet footer()}
	<Button variant={canLog ? 'outline' : 'default'} size="lg" class="min-w-0 flex-1" onclick={done}>
		{m.mealplan_done()}
	</Button>
	{#if canLog}
		<Button size="lg" class="min-w-0 flex-1" onclick={() => then(logPlannedMeal)}>
			{m.mealplan_log_now()}
		</Button>
	{/if}
{/snippet}

<ResponsiveModal bind:open title={meal?.name ?? ''} width="narrow" {footer}>
	{#if meal}
		<div class="flex flex-col gap-[22px]">
			<div class="flex flex-col">
				<LedgerRow
					label={m.mealplan_day()}
					labelSize="body"
					class="min-h-12"
					value={planDayLabel(date || meal.date)}
					valueTone="ink"
					valueFont="text"
					icon={ChevronDown}
					onclick={() => (dayPickerOpen = !dayPickerOpen)}
				/>
				{#if dayPickerOpen}
					<div class="flex justify-center border-b border-hairline">
						<Calendar
							type="single"
							value={parseDate(date)}
							onValueChange={(value: DateValue | undefined) => {
								if (!value) return;
								date = value.toString();
								dayPickerOpen = false;
							}}
						/>
					</div>
				{/if}
				<ChoiceRow
					label={m.mealplan_meal()}
					value={mealType}
					options={mealOptions}
					onChange={(value) => (mealType = value)}
				/>
				<FieldRow id="planned-servings" label={m.mealplan_your_servings()}>
					{#snippet control()}
						<Stepper
							value={servings}
							onChange={(value) => (servings = value)}
							step={0.5}
							min={0.5}
							max={100}
							label={m.mealplan_your_servings()}
						/>
					{/snippet}
				</FieldRow>
				<FieldRow id="planned-people" label={m.mealplan_people()}>
					{#snippet control()}
						<Stepper
							value={people}
							onChange={(value) => (people = Math.round(value))}
							step={1}
							min={1}
							max={50}
							label={m.mealplan_people()}
						/>
					{/snippet}
				</FieldRow>
				{#if cooks}
					<FieldRow id="planned-cooked" label={m.mealplan_cooked()}>
						{#snippet control()}
							<Stepper
								value={cookedShown}
								onChange={(value) => (cooked = value)}
								step={1}
								min={eaten}
								max={1000}
								label={m.mealplan_cooked()}
							/>
						{/snippet}
					</FieldRow>
				{/if}
				{#if kcal !== null}
					<LedgerRow
						label={m.ledger_kcal()}
						labelSize="body"
						class="min-h-12"
						value={formatKcal(kcal)}
						valueTone="ink"
						caption={meal.logged ? m.mealplan_logged() : undefined}
					/>
				{/if}
			</div>

			<div class="flex flex-col">
				<LedgerRow
					label={m.mealplan_swap()}
					labelSize="body"
					class="min-h-12"
					chevron
					onclick={() =>
						then((saved) =>
							openLogFood({
								plan: true,
								swapId: saved.id,
								date: saved.date,
								mealType: saved.mealType
							})
						)}
				/>
				{#if rest > 0}
					<LedgerRow
						label={m.mealplan_plan_leftovers()}
						labelSize="body"
						class="min-h-12"
						chevron
						onclick={() =>
							then((saved) =>
								openLogFood({
									plan: true,
									date: shiftDate(saved.date, 1),
									mealType: saved.mealType
								})
							)}
					/>
				{/if}
				{#if meal.recipeId}
					<LedgerRow
						label={m.mealplan_open_recipe()}
						labelSize="body"
						class="min-h-12"
						chevron
						onclick={() => then((saved) => goto(`/recipes/${saved.recipeId}`))}
					/>
				{:else if meal.foodId}
					<LedgerRow
						label={m.mealplan_open_food()}
						labelSize="body"
						class="min-h-12"
						chevron
						onclick={() => then((saved) => goto(`/foods/${saved.foodId}`))}
					/>
				{/if}
				<LedgerRow
					label={m.mealplan_remove()}
					labelSize="body"
					labelTone="destructive"
					class="min-h-12"
					onclick={remove}
				/>
			</div>
		</div>
	{/if}
</ResponsiveModal>
