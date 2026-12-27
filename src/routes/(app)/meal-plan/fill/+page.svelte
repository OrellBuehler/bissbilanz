<script lang="ts">
	import * as Sentry from '@sentry/sveltekit';
	import { onMount, untrack } from 'svelte';
	import { page } from '$app/state';
	import { toast } from 'svelte-sonner';
	import ChevronDown from '@lucide/svelte/icons/chevron-down';
	import RefreshCw from '@lucide/svelte/icons/refresh-cw';
	import * as DropdownMenu from '$lib/components/ui/dropdown-menu/index.js';
	import { Button } from '$lib/components/ui/button/index.js';
	import { Switch } from '$lib/components/ui/switch/index.js';
	import ScreenHeader from '$lib/components/ledger/ScreenHeader.svelte';
	import HeaderAction from '$lib/components/ledger/HeaderAction.svelte';
	import HeaderTextAction from '$lib/components/ledger/HeaderTextAction.svelte';
	import LedgerSection from '$lib/components/ledger/LedgerSection.svelte';
	import LedgerRow from '$lib/components/ledger/LedgerRow.svelte';
	import SettingRow from '$lib/components/ledger/SettingRow.svelte';
	import ChoiceRow from '$lib/components/ledger/ChoiceRow.svelte';
	import BottomActionBar from '$lib/components/ledger/BottomActionBar.svelte';
	import EmptyState from '$lib/components/ledger/EmptyState.svelte';
	import RatingMark from '$lib/components/ledger/RatingMark.svelte';
	import NumText from '$lib/components/ledger/NumText.svelte';
	import { useLiveQuery } from '$lib/db/live.svelte';
	import { emptySlots, fillCandidates, fillDrafts, suggestFill } from '$lib/meal-plan/fill';
	import { weekStart, isoWeek } from '$lib/meal-plan/plan';
	import type { FillPick, FillReason, FillRules } from '$lib/meal-plan/types';
	import { chatService } from '$lib/services/chat-service.svelte';
	import { loadFillData, type FillData } from '$lib/services/fill-data';
	import { foodService } from '$lib/services/food-service.svelte';
	import { goalsService } from '$lib/services/goals-service.svelte';
	import { mealPlanService } from '$lib/services/meal-plan-service.svelte';
	import { mealTypeService } from '$lib/services/meal-type-service.svelte';
	import { preferencesService } from '$lib/services/preferences-service.svelte';
	import { recipeService } from '$lib/services/recipe-service.svelte';
	import { openNewChat } from '$lib/chat/new-chat';
	import { goto } from '$lib/i18n';
	import { isValidIsoDate, shiftDate, today } from '$lib/utils/dates';
	import {
		chosenMealTypes,
		DEFAULT_FILL_RULES,
		FILL_RULES_KEY,
		parseFillRules,
		toggleMealType
	} from '$lib/utils/fill-rules';
	import { shortDate, shortWeekday } from '$lib/utils/ledger-dates';
	import { mealLabel } from '$lib/utils/meal-label';
	import { orderMealTypes } from '$lib/utils/meals';
	import { mealShortLabel } from '$lib/utils/meal-plan-view';
	import { formatKcal } from '$lib/utils/number';
	import { afterRows, picksAsMeals } from '$lib/utils/plan-balance-view';
	import { getLocale } from '$lib/paraglide/runtime';
	import type { DexiePlannedMeal } from '$lib/db/types';
	import * as m from '$lib/paraglide/messages';

	const asked = $derived(page.url.searchParams.get('week'));
	const start = $derived(weekStart(asked && isValidIsoDate(asked) ? asked : today()));
	const end = $derived(shiftDate(start, 6));
	const back = $derived(start === weekStart(today()) ? '/meal-plan' : `/meal-plan?week=${start}`);

	const mealsQuery = useLiveQuery(
		() => mealPlanService.planned(shiftDate(start, -3), end),
		[] as DexiePlannedMeal[]
	);
	const goalsQuery = useLiveQuery(() => goalsService.goals(), undefined);
	const prefsQuery = useLiveQuery(() => preferencesService.preferences(), undefined);
	const customQuery = useLiveQuery(() => mealTypeService.mealTypes(), []);
	const meals = $derived(mealsQuery.value);
	const goals = $derived(goalsQuery.value);
	const mealTypes = $derived(
		orderMealTypes(
			customQuery.value.map((type) => type.name),
			prefsQuery.value?.mealOrder
		)
	);

	// Read after mounting: the server renders the defaults.
	let rules = $state.raw<FillRules>(DEFAULT_FILL_RULES);
	onMount(() => (rules = parseFillRules(localStorage.getItem(FILL_RULES_KEY))));
	const chosen = $derived(chosenMealTypes(rules, mealTypes));

	let seed = $state(0);
	let skip = $state<Record<string, string[]>>({});
	let accepting = $state(false);

	function setRules(patch: Partial<FillRules>) {
		rules = { ...rules, ...patch };
		localStorage.setItem(FILL_RULES_KEY, JSON.stringify(rules));
	}

	// The data is gathered once the plan, foods and recipes are up to date.
	let data = $state.raw<FillData | null>(null);
	let failed = $state(false);
	let loads = 0;
	$effect(() => {
		const [from, to] = [shiftDate(start, -3), end];
		const run = ++loads;
		data = null;
		failed = false;
		void untrack(async () => {
			await Promise.all([
				mealPlanService.refresh(from, to),
				foodService.refresh(),
				recipeService.refresh(),
				goalsService.refresh()
			]);
			const loaded = await loadFillData(await mealPlanService.between(from, to), today());
			if (run === loads) data = loaded;
		}).catch((err) => {
			Sentry.captureException(err, { extra: { context: 'meal-plan.fill' } });
			if (run === loads) failed = true;
		});
	});
	$effect(() => {
		void preferencesService.refresh();
		void mealTypeService.refresh();
		void chatService.loadCapability();
	});

	const candidates = $derived(data ? fillCandidates(today(), data.items, data.history) : []);
	const slots = $derived(emptySlots(meals, start, today(), chosen));
	const ids = $derived(Array.from({ length: slots.length }, () => crypto.randomUUID()));
	const picks = $derived(
		data && !accepting
			? suggestFill({
					date: start,
					today: today(),
					meals,
					candidates,
					foods: data.foods,
					recipes: data.recipes,
					rules: { ...rules, mealTypes: chosen },
					calorieGoal: goals?.calorieGoal || null,
					seed,
					skip,
					ids
				})
			: []
	);
	const rows = $derived(
		slots.map((slot) => ({
			...slot,
			key: `${slot.date}|${slot.mealType}`,
			pick: picks.find((pick) => pick.date === slot.date && pick.mealType === slot.mealType)
		}))
	);
	const after = $derived(
		data && picks.length > 0
			? afterRows({
					meals,
					added: picksAsMeals(picks, new Map(data.items.map((item) => [item.key, item.protein]))),
					date: start,
					foods: data.foods,
					recipes: data.recipes,
					goals
				})
			: []
	);
	const nothing = $derived(!!data && picks.length === 0 && candidates.length === 0);

	const REASONS: Record<Exclude<FillReason, 'leftover'>, () => string> = {
		fish: m.mealplan_reason_fish,
		legumes: m.mealplan_reason_legumes,
		produce: m.mealplan_reason_produce,
		rated: m.mealplan_reason_rated,
		usual: m.mealplan_reason_usual,
		untried: m.mealplan_reason_untried
	};

	const reasonText = (pick: FillPick) =>
		pick.reasons
			.map((reason) => {
				if (reason !== 'leftover') return REASONS[reason]();
				const cook = [...meals, ...picks].find((other) => other.id === pick.leftoverOfId);
				return m.mealplan_reason_leftover({ day: shortWeekday(cook?.date ?? pick.date) });
			})
			.join(', ');

	function swap(key: string, pick: FillPick) {
		const dish = pick.recipeId ? `recipe:${pick.recipeId}` : `food:${pick.foodId}`;
		skip = { ...skip, [key]: [...(skip[key] ?? []), dish] };
	}

	function shuffle() {
		seed = 1 + Math.floor(Math.random() * 2 ** 31);
		skip = {};
	}

	async function accept() {
		if (accepting || picks.length === 0) return;
		const drafts = fillDrafts(picks);
		accepting = true;
		try {
			const created = Date.now();
			let refused = 0;
			for (const [index, draft] of drafts.entries()) {
				const result = await mealPlanService.create(draft, new Date(created + index).toISOString());
				if (result.status === 'error') refused += 1;
			}
			if (refused === 0) await goto(back);
			else {
				toast.error(m.mealplan_accept_failed({ count: refused }));
				accepting = false;
			}
		} catch (err) {
			Sentry.captureException(err, { extra: { context: 'meal-plan.accept' } });
			toast.error(m.mealplan_save_failed());
			accepting = false;
		}
	}

	const mealsValue = $derived(
		new Intl.ListFormat(getLocale(), { type: 'conjunction' }).format(chosen.map(mealShortLabel))
	);

	const askAssistant = () =>
		openNewChat(m.mealplan_assistant_draft({ from: shortDate(start), to: shortDate(end) }), {
			date: start
		});
</script>

<svelte:head>
	<title>{m.mealplan_fill()} — {m.app_title()}</title>
</svelte:head>

<div class="mx-auto flex w-full max-w-2xl flex-1 flex-col gap-[22px]">
	<ScreenHeader
		eyebrow={slots.length === 1
			? m.mealplan_gaps_one({ week: isoWeek(start) })
			: m.mealplan_gaps({ week: isoWeek(start), count: slots.length })}
		title={m.mealplan_fill()}
	>
		{#snippet actions()}
			<HeaderTextAction dismiss onclick={() => goto(back)}>{m.ledger_close()}</HeaderTextAction>
		{/snippet}
	</ScreenHeader>

	<LedgerSection id="fill-rules" title={m.mealplan_rules()}>
		<div class="flex min-h-12 border-b border-hairline">
			<DropdownMenu.Root>
				<DropdownMenu.Trigger>
					{#snippet child({ props })}
						<button
							{...props}
							type="button"
							class="-mx-2 flex min-w-0 flex-1 items-center gap-3 rounded-md px-2 py-3 text-left hover:bg-raised data-[state=open]:bg-raised"
						>
							<span class="type-body flex-1 text-ink">{m.mealplan_rule_meals()}</span>
							<span class="type-body-dense max-w-[60%] text-right text-ink-secondary"
								>{mealsValue}</span
							>
							<ChevronDown class="size-4 shrink-0 text-ink-secondary" strokeWidth={2} />
						</button>
					{/snippet}
				</DropdownMenu.Trigger>
				<DropdownMenu.Content align="end" class="min-w-52">
					{#each mealTypes as type (type)}
						<DropdownMenu.CheckboxItem
							checked={chosen.includes(type)}
							closeOnSelect={false}
							disabled={chosen.length === 1 && chosen.includes(type)}
							onCheckedChange={() => setRules({ mealTypes: toggleMealType(chosen, type) })}
						>
							{mealLabel(type)}
						</DropdownMenu.CheckboxItem>
					{/each}
				</DropdownMenu.Content>
			</DropdownMenu.Root>
		</div>
		<SettingRow label={m.mealplan_rule_rated()} labelFor="fill-rated">
			{#snippet control()}
				<Switch
					id="fill-rated"
					checked={rules.onlyRated}
					onCheckedChange={(onlyRated) => setRules({ onlyRated })}
				/>
			{/snippet}
		</SettingRow>
		<ChoiceRow
			label={m.mealplan_rule_same()}
			value={String(rules.maxPerWeek)}
			valueLabel={m.mealplan_rule_same_value({ count: rules.maxPerWeek })}
			options={[1, 2, 3, 4, 5, 6, 7].map((count) => ({
				value: String(count),
				label: m.mealplan_rule_same_value({ count })
			}))}
			onChange={(value) => setRules({ maxPerWeek: Number(value) })}
		/>
		<SettingRow label={m.mealplan_rule_leftovers()} labelFor="fill-leftovers">
			{#snippet control()}
				<Switch
					id="fill-leftovers"
					checked={rules.useLeftovers}
					onCheckedChange={(useLeftovers) => setRules({ useLeftovers })}
				/>
			{/snippet}
		</SettingRow>
	</LedgerSection>

	{#if nothing}
		<EmptyState title={m.mealplan_nothing_to_suggest()} />
	{:else if !data}
		<p class="type-label text-ink-secondary" role="status">
			{failed ? m.mealplan_load_failed() : m.mealplan_loading()}
		</p>
	{:else if !accepting && rows.length > 0}
		<LedgerSection
			id="fill-suggestion"
			title={m.mealplan_suggestion()}
			total={String(picks.length)}
		>
			<ul class="flex flex-col">
				{#each rows as row (row.key)}
					{@const pick = row.pick}
					<li class="flex min-h-15 items-center gap-3 border-b border-hairline py-2">
						<span class="type-label w-[4.5rem] shrink-0 break-words text-ink-secondary">
							{shortWeekday(row.date)}, {mealShortLabel(row.mealType)}
						</span>
						{#if pick}
							<span class="flex min-w-0 flex-1 flex-col gap-[3px]">
								<span class="type-body break-words text-ink">
									{pick.name}
									{#if pick.rating}<span class="ml-1 inline-flex align-baseline"
											><RatingMark rating={pick.rating} /></span
										>{/if}
								</span>
								<span class="type-label text-ink-secondary">{reasonText(pick)}</span>
							</span>
							{#if pick.calories !== null}
								<span class="type-row-value shrink-0 text-ink">
									{formatKcal(pick.calories * pick.servings)}
								</span>
							{/if}
							<HeaderAction
								class="-mr-3"
								label={m.mealplan_swap_pick()}
								icon={RefreshCw}
								onclick={() => swap(row.key, pick)}
							/>
						{:else}
							<span class="type-body flex-1 text-ink-secondary">{m.mealplan_no_pick()}</span>
						{/if}
					</li>
				{/each}
			</ul>
		</LedgerSection>

		{#if after.length > 0}
			<LedgerSection id="fill-after" title={m.mealplan_after()}>
				{#each after as row (row.key)}
					<LedgerRow label={row.label} labelSize="body" class="min-h-10">
						{#snippet valueContent()}
							<span class="type-row-value text-right text-ink">
								<NumText text={row.value} />
								{#if row.word}
									<span class={row.verdict === 'met' ? 'text-positive' : 'text-warning'}
										>{row.word}</span
									>
								{/if}
							</span>
						{/snippet}
					</LedgerRow>
				{/each}
			</LedgerSection>
		{/if}
	{/if}

	{#if chatService.capability?.available && !nothing}
		<button
			type="button"
			class="type-label self-start text-ledger-accent hover:underline"
			onclick={askAssistant}>{m.mealplan_ask_assistant()}</button
		>
	{/if}

	<div class="mt-auto">
		<BottomActionBar>
			<Button variant="outline" size="lg" disabled={!data || accepting} onclick={shuffle}>
				{m.mealplan_shuffle()}
			</Button>
			<Button size="lg" class="flex-1" disabled={picks.length === 0 || accepting} onclick={accept}>
				{m.mealplan_accept_all()}
			</Button>
		</BottomActionBar>
	</div>
</div>
