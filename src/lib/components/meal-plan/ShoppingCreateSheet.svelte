<script lang="ts">
	import * as Sentry from '@sentry/sveltekit';
	import { untrack } from 'svelte';
	import { liveQuery } from 'dexie';
	import { toast } from 'svelte-sonner';
	import { parseDate, type DateValue } from '@internationalized/date';
	import ChevronDown from '@lucide/svelte/icons/chevron-down';
	import { ResponsiveModal } from '$lib/components/ui/responsive-modal/index.js';
	import { Button } from '$lib/components/ui/button/index.js';
	import { Calendar } from '$lib/components/ui/calendar/index.js';
	import { Checkbox } from '$lib/components/ui/checkbox/index.js';
	import LedgerRow from '$lib/components/ledger/LedgerRow.svelte';
	import LedgerSection from '$lib/components/ledger/LedgerSection.svelte';
	import NumText from '$lib/components/ledger/NumText.svelte';
	import Stepper from '$lib/components/ledger/Stepper.svelte';
	import { useLiveQuery } from '$lib/db/live.svelte';
	import {
		cookingRows,
		nameKey,
		rebuildShoppingList,
		shoppingNeeds
	} from '$lib/meal-plan/shopping';
	import type { PlannedMeal, ShoppingPref } from '$lib/meal-plan/types';
	import { mealPlanService } from '$lib/services/meal-plan-service.svelte';
	import { shoppingService } from '$lib/services/shopping-service.svelte';
	import { loadShoppingData, type ShoppingData } from '$lib/services/shopping-data';
	import { goto } from '$lib/i18n';
	import { shiftDate, today } from '$lib/utils/dates';
	import { defaultShoppingPeriod } from '$lib/utils/meal-plan-period';
	import { amountText, cookingCaption, storedCookedServings } from '$lib/utils/meal-plan-view';
	import { planDayLabel } from '$lib/utils/ledger-dates';
	import type { DexiePlannedMeal, DexieShoppingItem, DexieShoppingPref } from '$lib/db/types';
	import * as m from '$lib/paraglide/messages';

	type Props = {
		open: boolean;
		/** A day of the week shown on the meal plan; unset when opened from the list. */
		weekOf?: string;
	};

	let { open = $bindable(false), weekOf }: Props = $props();

	let from = $state(today());
	let to = $state(today());
	let picking = $state<'from' | 'to' | null>(null);
	let cooked = $state<Record<string, number>>({});
	let ticks = $state<Record<string, boolean>>({});
	let data = $state.raw<ShoppingData | null>(null);
	let loading = $state(false);
	let saving = $state(false);
	let listSynced = $state(false);
	let failed = $state(false);
	// Ids for the items a rebuild creates; the same ones while the sheet is open.
	let ids: string[] = [];

	let wasOpen = false;
	$effect(() => {
		const isOpen = open;
		if (isOpen === wasOpen) return;
		wasOpen = isOpen;
		if (!isOpen) return;
		untrack(() => {
			({ from, to } = defaultShoppingPeriod(today(), weekOf));
			picking = null;
			cooked = {};
			ticks = {};
			data = null;
			ids = [];
			// Items and pantry choices of the server come first, or a new device
			// would create its items again. Offline the refresh gives up.
			listSynced = false;
			void shoppingService.refresh().then(() => (listSynced = true));
		});
	});

	// Leftovers of what is cooked in the period may be eaten after it.
	const span = $derived([from, shiftDate(to, 14)] as const);
	const mealsQuery = useLiveQuery(
		() =>
			open
				? mealPlanService.planned(...span)
				: liveQuery(async (): Promise<DexiePlannedMeal[]> => []),
		[] as DexiePlannedMeal[]
	);
	const prefsQuery = useLiveQuery(() => shoppingService.prefs(), [] as DexieShoppingPref[]);
	const itemsQuery = useLiveQuery(() => shoppingService.items(), [] as DexieShoppingItem[]);

	const meals = $derived(mealsQuery.value);
	const cooking = $derived(
		meals.filter(
			(meal) => meal.date >= from && meal.date <= to && !meal.logged && meal.leftoverOfId === null
		)
	);
	const sources = $derived(
		cooking.map((meal) => `${meal.foodId ?? ''}|${meal.recipeId ?? ''}`).join()
	);

	let loads = 0;
	// Nothing is built before the period's meals are up to date: a week never opened
	// here would be missing, and an update would remove its items. Offline the
	// refresh gives up and the cache has to do.
	let synced = $state('');
	$effect(() => {
		if (!open) {
			synced = '';
			return;
		}
		const [start, end] = span;
		void mealPlanService.refresh(start, end).then(() => (synced = `${start}|${end}`));
	});
	$effect(() => {
		if (!open) return;
		void sources;
		const run = ++loads;
		loading = true;
		failed = false;
		void untrack(() => loadShoppingData(cooking))
			.then((loaded) => {
				if (run === loads) data = loaded;
			})
			.catch((err) => {
				Sentry.captureException(err, { extra: { context: 'shopping-create.load' } });
				if (run !== loads) return;
				data = null;
				failed = true;
			})
			.finally(() => {
				if (run === loads) loading = false;
			});
	});

	const adjusted = $derived(
		meals.map((meal): PlannedMeal => {
			const value = cooked[meal.id];
			return value === undefined
				? meal
				: { ...meal, cookedServings: storedCookedServings(meals, meal, value) };
		})
	);
	const rows = $derived(cookingRows({ from, to, meals: adjusted }));

	const prefs = $derived.by((): ShoppingPref[] => {
		const known = prefsQuery.value;
		const added = Object.keys(ticks).filter((key) => !known.some((pref) => pref.key === key));
		return [
			...known.map((pref) =>
				pref.key in ticks ? { ...pref, pantry: ticks[pref.key] } : (pref as ShoppingPref)
			),
			...added.map((key) => ({ key, name: null, category: null, pantry: ticks[key] }))
		];
	});

	const input = $derived(
		data ? { from, to, meals: adjusted, foods: data.foods, recipes: data.recipes, prefs } : null
	);
	const staples = $derived(input ? shoppingNeeds(input).filter((need) => need.staple) : []);
	const changes = $derived.by(() => {
		if (!input) return null;
		while (ids.length < shoppingNeeds(input).length + itemsQuery.value.length) {
			ids.push(crypto.randomUUID());
		}
		return rebuildShoppingList({ ...input, today: today(), items: itemsQuery.value, ids });
	});
	const updating = $derived(itemsQuery.value.some((item) => item.fromPlan && !item.checked));
	const edited = $derived.by(() => {
		if (!input) return false;
		const stored = shoppingNeeds({ ...input, meals, prefs: prefsQuery.value as ShoppingPref[] });
		return (
			staples.some((need) =>
				stored.some(
					(other) => nameKey(other.key) === nameKey(need.key) && other.pantry !== need.pantry
				)
			) || adjusted.some((meal, index) => meal.cookedServings !== meals[index].cookedServings)
		);
	});
	const hasChanges = $derived(
		!!changes &&
			(edited || changes.create.length + changes.update.length + changes.remove.length > 0)
	);
	const missing = $derived(
		failed ? [...new Set(cooking.map((meal) => meal.name))] : (data?.missing ?? [])
	);
	const ready = $derived(
		synced === span.join('|') && listSynced && !loading && !!changes && missing.length === 0
	);

	async function create() {
		if (!ready || !changes) return;
		saving = true;
		try {
			for (const row of rows) {
				const meal = meals.find((other) => other.id === row.mealId);
				if (!meal || cooked[meal.id] === undefined) continue;
				const stored = storedCookedServings(meals, meal, cooked[meal.id]);
				if (stored !== meal.cookedServings) {
					await mealPlanService.update(meal.id, { cookedServings: stored });
				}
			}
			const list = changes;
			for (const [key, pantry] of Object.entries(ticks)) {
				const known = prefsQuery.value.find((pref) => pref.key === key)?.pantry;
				if (known !== pantry) await shoppingService.setPref(key, { pantry });
			}
			await shoppingService.apply(list);
			open = false;
			toast.success(m.shopping_created());
			await goto('/shopping');
		} catch (err) {
			Sentry.captureException(err, { extra: { context: 'shopping-create.create' } });
			toast.error(m.sync_error_item({ reason: String(err) }));
		} finally {
			saving = false;
		}
	}

	const buttonLabel = $derived(
		updating
			? m.shopping_update_button()
			: changes?.open === 1
				? m.shopping_create_button_one()
				: m.shopping_create_button({ count: changes?.open ?? 0 })
	);
</script>

{#snippet dateRow(which: 'from' | 'to', label: string, value: string)}
	<LedgerRow
		{label}
		labelSize="body"
		class="min-h-11"
		value={planDayLabel(value)}
		valueTone="ink"
		icon={ChevronDown}
		onclick={() => (picking = picking === which ? null : which)}
	/>
	{#if picking === which}
		<div class="flex justify-center border-b border-hairline">
			<Calendar
				type="single"
				value={parseDate(value)}
				onValueChange={(next: DateValue | undefined) => {
					if (!next) return;
					const day = next.toString();
					if (which === 'from') {
						from = day;
						if (to < day) to = day;
					} else {
						to = day;
						if (from > day) from = day;
					}
					picking = null;
				}}
			/>
		</div>
	{/if}
{/snippet}

{#snippet footer()}
	<Button size="lg" class="w-full" disabled={!ready || saving || !hasChanges} onclick={create}>
		{buttonLabel}
	</Button>
{/snippet}

<ResponsiveModal
	bind:open
	title={m.shopping_create_title()}
	eyebrow={m.shopping_create_eyebrow()}
	width="narrow"
	footer={cooking.length > 0 ? footer : undefined}
>
	<div class="flex flex-col gap-[22px]">
		<LedgerSection id="shopping-period" title={m.shopping_period()} level={3}>
			{@render dateRow('from', m.shopping_from(), from)}
			{@render dateRow('to', m.shopping_to(), to)}
		</LedgerSection>

		{#if cooking.length === 0}
			<p class="type-label text-ink-secondary">{m.shopping_nothing_planned()}</p>
		{:else}
			{#if rows.length > 0}
				<LedgerSection
					id="shopping-cooking"
					title={m.shopping_cooking()}
					status={m.shopping_cooking_unit()}
					level={3}
				>
					{#each rows as row (row.mealId)}
						{@const value = cooked[row.mealId] ?? row.cooked}
						{@const eaten = row.eaten.reduce((total, part) => total + part.servings, 0)}
						<div class="flex min-h-15 items-center gap-3 border-b border-hairline py-2">
							<div class="flex min-w-0 flex-1 flex-col gap-[3px]">
								<span class="type-body break-words text-ink">{row.name}</span>
								<span class="type-label text-ink-secondary"
									><NumText text={cookingCaption(row, value)} /></span
								>
							</div>
							<Stepper
								{value}
								onChange={(next) => (cooked[row.mealId] = next)}
								step={1}
								min={eaten}
								max={1000}
								label={`${m.mealplan_cooked()} ${row.name}`}
							/>
						</div>
					{/each}
				</LedgerSection>
			{/if}

			{#if staples.length > 0}
				<LedgerSection
					id="shopping-staples"
					title={m.shopping_still_have()}
					status={m.shopping_remembered()}
					level={3}
				>
					{#each staples as need (`${need.key}|${need.unit}|${need.category}`)}
						<label class="flex min-h-11 items-center gap-3 border-b border-hairline py-2">
							<Checkbox
								checked={need.pantry}
								onCheckedChange={(checked) => (ticks[nameKey(need.key)] = checked)}
							/>
							<span class="type-body min-w-0 flex-1 break-words text-ink">{need.name}</span>
							<span class="type-row-value shrink-0 text-ink-secondary">{amountText(need)}</span>
						</label>
					{/each}
				</LedgerSection>
			{/if}

			{#if missing.length > 0}
				<p class="type-label text-destructive" role="alert">
					{m.shopping_load_failed({ names: missing.join(', ') })}
				</p>
			{:else if loading && !data}
				<p class="type-label text-ink-secondary">{m.shopping_loading()}</p>
			{/if}
			<p class="type-label text-ink-secondary">{m.shopping_create_note()}</p>
		{/if}
	</div>
</ResponsiveModal>
