<script lang="ts">
	import { liveQuery } from 'dexie';
	import { ResponsiveModal } from '$lib/components/ui/responsive-modal/index.js';
	import * as Select from '$lib/components/ui/select/index.js';
	import { Button } from '$lib/components/ui/button/index.js';
	import { Label } from '$lib/components/ui/label/index.js';
	import { Input } from '$lib/components/ui/input/index.js';
	import NumberInput from '$lib/components/shared/NumberInput.svelte';
	import AmountInput from '$lib/components/entries/AmountInput.svelte';
	import DeleteButton from '$lib/components/ui/delete-button.svelte';
	import HeroNumber from '$lib/components/ledger/HeroNumber.svelte';
	import MacroSplitBar from '$lib/components/ledger/MacroSplitBar.svelte';
	import MacroColumns, { type MacroColumn } from '$lib/components/ledger/MacroColumns.svelte';
	import SectionHeader from '$lib/components/ledger/SectionHeader.svelte';
	import LedgerRow from '$lib/components/ledger/LedgerRow.svelte';
	import Stepper from '$lib/components/ledger/Stepper.svelte';
	import NumText from '$lib/components/ledger/NumText.svelte';
	import ChevronDown from '@lucide/svelte/icons/chevron-down';
	import { formatGrams, formatKcal, round2 } from '$lib/utils/number';
	import { timeToIsoString, formatTime24h } from '$lib/utils/dates';
	import { mealLabel } from '$lib/utils/meal-label';
	import { DEFAULT_MEAL_TYPES } from '$lib/utils/meals';
	import { cn } from '$lib/utils';
	import * as Sentry from '@sentry/sveltekit';
	import * as m from '$lib/paraglide/messages';
	import NutrientCategoryInputs from '$lib/components/foods/NutrientCategoryInputs.svelte';
	import { db } from '$lib/db';
	import { useLiveQuery } from '$lib/db/live.svelte';
	import { preferencesService } from '$lib/services/preferences-service.svelte';
	import { recipeService } from '$lib/services/recipe-service.svelte';
	import { recipeServingAmount } from '$lib/utils/recipe-yield';
	import type { ServingUnit } from '$lib/units';
	import { DEFAULT_VISIBLE_NUTRIENTS } from '$lib/nutrients';

	const formId = $props.id();

	type Props = {
		open?: boolean;
		date: string;
		entry: {
			id: string;
			servings: number;
			mealType: string;
			foodName?: string;
			recipeId?: string | null;
			servingSize?: number | null;
			servingUnit?: string | null;
			calories?: number | null;
			eatenAt?: string | null;
			quickCalories?: number | null;
			quickProtein?: number | null;
			quickCarbs?: number | null;
			quickFat?: number | null;
			quickFiber?: number | null;
			quickNutrients?: Record<string, number> | null;
			quickName?: string | null;
			imageUrl?: string | null;
		} | null;
		onClose: () => void;
		onSave: (payload: {
			id: string;
			servings: number;
			mealType: string;
			date: string;
			eatenAt?: string;
			quickName?: string | null;
			quickCalories?: number | null;
			quickProtein?: number | null;
			quickCarbs?: number | null;
			quickFat?: number | null;
			quickFiber?: number | null;
			quickNutrients?: Record<string, number> | null;
		}) => void;
		onDelete: (id: string) => void;
	};

	let { open = $bindable(false), date, entry, onClose, onSave, onDelete }: Props = $props();

	let wasOpen = $state(false);
	$effect(() => {
		if (wasOpen && !open) {
			onClose();
		}
		wasOpen = open;
	});

	let editServings = $state(1);
	let editMealType = $state('');
	let editDate = $state('');
	let editTime = $state('');

	let editQuickName = $state('');
	let editQuickCalories = $state<number | null>(null);
	let editQuickProtein = $state<number | null>(null);
	let editQuickCarbs = $state<number | null>(null);
	let editQuickFat = $state<number | null>(null);
	let editQuickFiber = $state<number | null>(null);
	let editQuickNutrients = $state<Record<string, number>>({});
	let editNutrientsOpen = $state(false);

	const cachedPrefs = useLiveQuery(() => preferencesService.preferences(), undefined);
	let visibleNutrients = $derived(cachedPrefs.value?.visibleNutrients ?? DEFAULT_VISIBLE_NUTRIENTS);

	const recipeQuery = useLiveQuery(() => recipeService.recipeById(entry?.recipeId ?? ''));
	// The cached row carries the per-serving macros the day log does not pass in.
	const storedQuery = useLiveQuery(() => {
		const id = entry?.id ?? '';
		return liveQuery(() => (id ? db.foodEntries.get(id) : undefined));
	});

	// The recipe list is cached without ingredients; without a cooked weight the
	// serving amount needs them, so fetch the detail once per opened entry.
	let requestedRecipeId: string | null = null;
	$effect(() => {
		const id = entry?.recipeId ?? null;
		if (!id) {
			requestedRecipeId = null;
			return;
		}
		if (recipeQuery.loading || requestedRecipeId === id) return;
		const cached = recipeQuery.value;
		if (cached && cached.recipe.id !== id) return;
		if ((cached?.recipe.cookedWeight ?? 0) > 0 || (cached?.ingredients.length ?? 0) > 0) return;
		requestedRecipeId = id;
		recipeService.refreshById(id).catch((err) =>
			Sentry.captureException(err, {
				extra: { context: 'EditEntryModal.refreshRecipe', recipeId: id }
			})
		);
	});

	const servingInfo = $derived.by(() => {
		if (entry?.servingSize && entry.servingUnit) {
			return { size: entry.servingSize, unit: entry.servingUnit, estimated: false };
		}
		const detail = recipeQuery.value;
		if (!entry?.recipeId || detail?.recipe.id !== entry.recipeId) return null;
		const amount = recipeServingAmount(
			detail.recipe.cookedWeight,
			detail.recipe.totalServings,
			detail.ingredients as { quantity: number; servingUnit: ServingUnit }[]
		);
		return amount && { size: amount.amount, unit: amount.unit, estimated: amount.estimated };
	});

	const setQuickNutrient = (key: string, value: number | null) => {
		if (value == null) {
			delete editQuickNutrients[key];
		} else {
			editQuickNutrients[key] = value;
		}
	};

	const isQuickEntry = $derived(entry?.quickCalories != null);

	let editMacroCalories = $derived(
		(editQuickProtein ?? 0) * 4 + (editQuickCarbs ?? 0) * 4 + (editQuickFat ?? 0) * 9
	);
	let editHasMacros = $derived(
		(editQuickProtein != null || editQuickCarbs != null || editQuickFat != null) &&
			editQuickCalories != null
	);
	let editMacrosMatch = $derived(
		Math.round(editMacroCalories) === Math.round(editQuickCalories ?? 0)
	);

	$effect(() => {
		if (entry) {
			editServings = round2(entry.servings);
			editMealType = entry.mealType;
			editDate = date;
			editTime = formatTime24h(entry.eatenAt);
			if (entry.quickCalories != null) {
				editQuickName = entry.quickName ?? '';
				editQuickCalories = entry.quickCalories;
				editQuickProtein = entry.quickProtein ?? null;
				editQuickCarbs = entry.quickCarbs ?? null;
				editQuickFat = entry.quickFat ?? null;
				editQuickFiber = entry.quickFiber ?? null;
				// A local copy: reading the state back here would make the effect depend on it.
				const nutrients = entry.quickNutrients ? { ...entry.quickNutrients } : {};
				editQuickNutrients = nutrients;
				editNutrientsOpen = Object.keys(nutrients).length > 0;
			}
		}
	});

	// ── The figure and macro columns for what is being edited ───────────
	const figures = $derived.by(() => {
		if (isQuickEntry) {
			return {
				calories: editQuickCalories ?? 0,
				protein: editQuickProtein ?? 0,
				carbs: editQuickCarbs ?? 0,
				fat: editQuickFat ?? 0,
				fiber: editQuickFiber ?? 0
			};
		}
		const stored = storedQuery.value;
		const s = editServings;
		return {
			calories: (entry?.calories ?? stored?.calories ?? 0) * s,
			protein: (stored?.protein ?? 0) * s,
			carbs: (stored?.carbs ?? 0) * s,
			fat: (stored?.fat ?? 0) * s,
			fiber: (stored?.fiber ?? 0) * s
		};
	});

	const split = $derived.by(() => {
		const p = figures.protein * 4;
		const c = figures.carbs * 4;
		const f = figures.fat * 9;
		const total = p + c + f;
		if (total <= 0) return { protein: 0, carbs: 0, fat: 0 };
		return {
			protein: Math.round((p / total) * 100),
			carbs: Math.round((c / total) * 100),
			fat: Math.round((f / total) * 100)
		};
	});

	const columns = $derived<MacroColumn[]>([
		{ key: 'protein', label: m.macro_protein(), value: formatGrams(figures.protein), suffix: ' g' },
		{ key: 'carbs', label: m.macro_carbs(), value: formatGrams(figures.carbs), suffix: ' g' },
		{ key: 'fat', label: m.macro_fat(), value: formatGrams(figures.fat), suffix: ' g' },
		{ key: 'fiber', label: m.macro_fiber(), value: formatGrams(figures.fiber), suffix: ' g' }
	]);

	const title = $derived(
		isQuickEntry
			? editQuickName.trim() || entry?.quickName || entry?.foodName || m.ledger_unknown_food()
			: (entry?.foodName ?? m.ledger_unknown_food())
	);

	const canSave = $derived(
		!!editDate &&
			editDate >= '1900-01-01' &&
			editDate <= '2100-12-31' &&
			!(isQuickEntry && (editQuickCalories == null || editQuickCalories <= 0))
	);

	const handleSave = () => {
		if (!entry || !canSave) return;
		const eatenAt = timeToIsoString(editTime, editDate) ?? undefined;
		if (isQuickEntry) {
			const cal = editQuickCalories;
			if (!cal || cal < 0) return;
			onSave({
				id: entry.id,
				servings: 1,
				mealType: editMealType,
				date: editDate,
				eatenAt,
				quickName: editQuickName.trim() || null,
				quickCalories: cal,
				quickProtein: editQuickProtein,
				quickCarbs: editQuickCarbs,
				quickFat: editQuickFat,
				quickFiber: editQuickFiber,
				quickNutrients: Object.keys(editQuickNutrients).length ? { ...editQuickNutrients } : null
			});
		} else {
			onSave({
				id: entry.id,
				servings: editServings,
				mealType: editMealType,
				date: editDate,
				eatenAt
			});
		}
	};

	const handleDelete = () => {
		if (entry) {
			onDelete(entry.id);
		}
	};

	// The four meals, plus the entry's own meal when it is a custom one.
	const mealOptions = $derived([
		...DEFAULT_MEAL_TYPES,
		...(entry && !DEFAULT_MEAL_TYPES.includes(entry.mealType as never) ? [entry.mealType] : [])
	]);

	const formatServings = (v: number) => String(Math.round(v * 100) / 100);
	const quickFields = $derived([
		{
			id: 'protein',
			label: m.quick_log_protein(),
			get: () => editQuickProtein,
			set: (v: number | null) => (editQuickProtein = v)
		},
		{
			id: 'carbs',
			label: m.quick_log_carbs(),
			get: () => editQuickCarbs,
			set: (v: number | null) => (editQuickCarbs = v)
		},
		{
			id: 'fat',
			label: m.quick_log_fat(),
			get: () => editQuickFat,
			set: (v: number | null) => (editQuickFat = v)
		},
		{
			id: 'fiber',
			label: m.quick_log_fiber(),
			get: () => editQuickFiber,
			set: (v: number | null) => (editQuickFiber = v)
		}
	]);
</script>

{#snippet actions()}
	<DeleteButton onDelete={handleDelete} title={m.edit_entry_delete()} />
{/snippet}

{#snippet footer()}
	{#if !isQuickEntry}
		<Stepper
			value={editServings}
			onChange={(v) => (editServings = v)}
			step={0.5}
			min={0.05}
			max={100}
			size={52}
			format={formatServings}
			suffix=" ×"
			label={m.ledger_servings()}
			decrementLabel={m.ledger_less()}
			incrementLabel={m.ledger_more()}
		/>
	{/if}
	<Button size="lg" class="min-w-0 flex-1" disabled={!canSave} onclick={handleSave}>
		{m.edit_entry_save()}
	</Button>
{/snippet}

<ResponsiveModal bind:open {title} eyebrow={m.edit_entry_title()} openFull {actions} {footer}>
	<div class="flex flex-col gap-[22px]">
		<!-- What the entry adds up to, first: the calorie figure, its split and the macros. -->
		<div class="flex flex-col gap-3">
			<div class="flex items-end justify-between gap-4">
				<HeroNumber value={formatKcal(figures.calories)} unit={m.ledger_kcal()} size="figure" />
				{#if !isQuickEntry && entry?.imageUrl}
					<img
						src={entry.imageUrl}
						alt=""
						class="size-14 shrink-0 rounded-[10px] object-cover"
						loading="lazy"
					/>
				{/if}
			</div>
			<MacroSplitBar
				label={m.ledger_split_description(split)}
				segments={[
					{ share: figures.protein * 4, fillClass: 'bg-protein' },
					{ share: figures.carbs * 4, fillClass: 'bg-carbs' },
					{ share: figures.fat * 9, fillClass: 'bg-fat' }
				]}
			/>
			<MacroColumns {columns} />
		</div>

		{#if isQuickEntry}
			<section class="flex flex-col" aria-labelledby="{formId}-quick">
				<SectionHeader id="{formId}-quick" title={m.ledger_quick_entry()} level={3} />
				<div class="grid gap-2 border-b border-hairline py-3">
					<Label for="{formId}-quick-name">{m.quick_log_name_placeholder()}</Label>
					<Input id="{formId}-quick-name" bind:value={editQuickName} />
				</div>
				<LedgerRow labelSize="body" class="min-h-14">
					{#snippet labelContent()}
						<Label
							for="{formId}-quick-calories"
							class="type-body text-base leading-[1.4] font-normal text-ink"
						>
							{m.quick_log_calories()}
						</Label>
					{/snippet}
					{#snippet valueContent()}
						<NumberInput
							id="{formId}-quick-calories"
							class="h-10 w-28 text-right font-mono"
							bind:value={editQuickCalories}
						/>
					{/snippet}
				</LedgerRow>
				{#each quickFields as field (field.id)}
					<LedgerRow labelSize="body" class="min-h-14">
						{#snippet labelContent()}
							<Label
								for="{formId}-quick-{field.id}"
								class="type-body text-base leading-[1.4] font-normal text-ink"
							>
								{field.label}
							</Label>
						{/snippet}
						{#snippet valueContent()}
							<NumberInput
								id="{formId}-quick-{field.id}"
								class="h-10 w-28 text-right font-mono"
								bind:value={field.get, field.set}
							/>
						{/snippet}
					</LedgerRow>
				{/each}
				{#if editHasMacros}
					<p class={cn('type-label pt-2.5', editMacrosMatch ? 'text-positive' : 'text-warning')}>
						<NumText
							format={(v) => m.quick_log_macro_calories({ calories: v })}
							value={Math.round(editMacroCalories)}
						/>
					</p>
				{/if}
				<button
					type="button"
					class="type-label -ml-1 flex items-center gap-1 self-start rounded-md px-1 py-2 font-medium text-ledger-accent hover:underline"
					aria-expanded={editNutrientsOpen}
					onclick={() => (editNutrientsOpen = !editNutrientsOpen)}
				>
					<ChevronDown
						class={cn('size-4 transition-transform', editNutrientsOpen && 'rotate-180')}
					/>
					{m.quick_log_nutrients()}
				</button>
				{#if editNutrientsOpen}
					<div class="flex flex-col gap-2">
						<NutrientCategoryInputs
							values={editQuickNutrients}
							onChange={setQuickNutrient}
							{visibleNutrients}
							idPrefix="edit-quick-"
						/>
					</div>
				{/if}
			</section>
		{/if}

		<section class="flex flex-col" aria-labelledby="{formId}-details">
			<SectionHeader id="{formId}-details" title={m.ledger_day_details()} level={3} />
			<LedgerRow labelSize="body" class="min-h-14">
				{#snippet labelContent()}
					<Label for="{formId}-meal" class="type-body text-base leading-[1.4] font-normal text-ink">
						{m.edit_entry_meal()}
					</Label>
				{/snippet}
				{#snippet valueContent()}
					<Select.Root type="single" bind:value={editMealType}>
						<Select.Trigger id="{formId}-meal" class="h-10 min-w-36">
							{editMealType ? mealLabel(editMealType) : m.edit_entry_select_meal()}
						</Select.Trigger>
						<Select.Content align="end">
							{#each mealOptions as meal (meal)}
								<Select.Item value={meal}>{mealLabel(meal)}</Select.Item>
							{/each}
						</Select.Content>
					</Select.Root>
				{/snippet}
			</LedgerRow>
			<LedgerRow labelSize="body" class="min-h-14">
				{#snippet labelContent()}
					<Label for="{formId}-date" class="type-body text-base leading-[1.4] font-normal text-ink">
						{m.edit_entry_date()}
					</Label>
				{/snippet}
				{#snippet valueContent()}
					<Input
						id="{formId}-date"
						type="date"
						min="1900-01-01"
						max="2100-12-31"
						class="h-10 w-auto font-mono"
						bind:value={editDate}
					/>
				{/snippet}
			</LedgerRow>
			<LedgerRow labelSize="body" class="min-h-14">
				{#snippet labelContent()}
					<Label for="{formId}-time" class="type-body text-base leading-[1.4] font-normal text-ink">
						{m.edit_entry_time()}
					</Label>
				{/snippet}
				{#snippet valueContent()}
					<Input
						id="{formId}-time"
						type="time"
						class="h-10 w-auto font-mono"
						bind:value={editTime}
					/>
				{/snippet}
			</LedgerRow>
			{#if !isQuickEntry}
				<AmountInput
					servings={editServings}
					servingSize={servingInfo?.size}
					servingUnit={servingInfo?.unit}
					estimated={servingInfo?.estimated}
					onServingsChange={(v) => (editServings = v)}
				/>
			{/if}
		</section>
	</div>
</ResponsiveModal>
