<script lang="ts">
	import { untrack } from 'svelte';
	import { Button } from '$lib/components/ui/button/index.js';
	import { Input } from '$lib/components/ui/input/index.js';
	import NumberInput from '$lib/components/shared/NumberInput.svelte';
	import LedgerRow from '$lib/components/ledger/LedgerRow.svelte';
	import CircleCheck from '@lucide/svelte/icons/circle-check';
	import TriangleAlert from '@lucide/svelte/icons/triangle-alert';
	import ChevronDown from '@lucide/svelte/icons/chevron-down';
	import { currentTime24h } from '$lib/utils/dates';
	import * as m from '$lib/paraglide/messages';
	import NutrientCategoryInputs from '$lib/components/foods/NutrientCategoryInputs.svelte';
	import { useLiveQuery } from '$lib/db/live.svelte';
	import { preferencesService } from '$lib/services/preferences-service.svelte';
	import { DEFAULT_VISIBLE_NUTRIENTS } from '$lib/nutrients';

	const formId = $props.id();

	export type QuickLogPayload = {
		quickName?: string;
		quickCalories: number;
		quickProtein?: number;
		quickCarbs?: number;
		quickFat?: number;
		quickFiber?: number;
		quickNutrients?: Record<string, number>;
	};

	type Props = {
		/** Called with the entry and the HH:MM time it was eaten at. */
		onSubmit: (payload: QuickLogPayload, eatenTime: string) => void;
		initialName?: string;
		/** Replaces "Add": the form also plans meals, which have no time. */
		submitLabel?: string;
		withTime?: boolean;
		disabled?: boolean;
	};

	let {
		onSubmit,
		initialName = '',
		submitLabel,
		withTime = true,
		disabled = false
	}: Props = $props();

	let eatenTime = $state(currentTime24h());

	let quickName = $state(untrack(() => initialName));
	let quickCalories = $state<number | null>(null);
	let quickProtein = $state<number | null>(null);
	let quickCarbs = $state<number | null>(null);
	let quickFat = $state<number | null>(null);
	let quickFiber = $state<number | null>(null);
	let quickNutrients = $state<Record<string, number>>({});
	let quickNutrientsOpen = $state(false);

	const cachedPrefs = useLiveQuery(() => preferencesService.preferences(), undefined);
	let visibleNutrients = $derived(cachedPrefs.value?.visibleNutrients ?? DEFAULT_VISIBLE_NUTRIENTS);

	const setQuickNutrient = (key: string, value: number | null) => {
		if (value == null) {
			delete quickNutrients[key];
		} else {
			quickNutrients[key] = value;
		}
	};

	let macroCalories = $derived(
		(quickProtein ?? 0) * 4 + (quickCarbs ?? 0) * 4 + (quickFat ?? 0) * 9
	);
	let hasMacros = $derived(
		(quickProtein != null || quickCarbs != null || quickFat != null) && quickCalories != null
	);
	let macrosMatch = $derived(Math.round(macroCalories) === Math.round(quickCalories ?? 0));

	const submit = () => {
		const cal = quickCalories;
		if (!cal || cal < 0) return;
		onSubmit(
			{
				quickName: quickName.trim() || undefined,
				quickCalories: cal,
				quickProtein: quickProtein ?? undefined,
				quickCarbs: quickCarbs ?? undefined,
				quickFat: quickFat ?? undefined,
				quickFiber: quickFiber ?? undefined,
				quickNutrients: Object.keys(quickNutrients).length ? { ...quickNutrients } : undefined
			},
			eatenTime
		);
		quickName = '';
		quickCalories = null;
		quickProtein = null;
		quickCarbs = null;
		quickFat = null;
		quickFiber = null;
		quickNutrients = {};
	};
</script>

{#snippet numberRow(id: string, label: string, bind: 'cal' | 'p' | 'c' | 'f' | 'fi')}
	<LedgerRow labelSize="body" class="min-h-14">
		{#snippet labelContent()}
			<label for={id} class="type-body text-ink">{label}</label>
		{/snippet}
		{#snippet valueContent()}
			{#if bind === 'cal'}
				<NumberInput {id} class="w-28 text-right" bind:value={quickCalories} />
			{:else if bind === 'p'}
				<NumberInput {id} class="w-28 text-right" bind:value={quickProtein} />
			{:else if bind === 'c'}
				<NumberInput {id} class="w-28 text-right" bind:value={quickCarbs} />
			{:else if bind === 'f'}
				<NumberInput {id} class="w-28 text-right" bind:value={quickFat} />
			{:else}
				<NumberInput {id} class="w-28 text-right" bind:value={quickFiber} />
			{/if}
		{/snippet}
	</LedgerRow>
{/snippet}

<!-- Quick entry as a ledger: the name, then one row per value. -->
<div class="flex flex-col gap-4">
	<Input
		class="h-12"
		aria-label={m.quick_log_name_placeholder()}
		placeholder={m.quick_log_name_placeholder()}
		maxlength={withTime ? undefined : 200}
		bind:value={quickName}
	/>
	<div class="flex flex-col">
		{@render numberRow(`${formId}-input-1`, m.quick_log_calories(), 'cal')}
		{@render numberRow(`${formId}-input-2`, m.quick_log_protein(), 'p')}
		{@render numberRow(`${formId}-input-3`, m.quick_log_carbs(), 'c')}
		{@render numberRow(`${formId}-input-4`, m.quick_log_fat(), 'f')}
		{@render numberRow(`${formId}-input-5`, m.quick_log_fiber(), 'fi')}
		{#if hasMacros}
			<p
				class="type-label flex items-center gap-1.5 pt-2 {macrosMatch
					? 'text-positive'
					: 'text-warning'}"
			>
				{#if macrosMatch}
					<CircleCheck class="size-3.5" />
				{:else}
					<TriangleAlert class="size-3.5" />
				{/if}
				<span class="num"
					>{m.quick_log_macro_calories({ calories: Math.round(macroCalories) })}</span
				>
			</p>
		{/if}
	</div>
	<!-- A planned meal stores calories and macros only. -->
	{#if withTime}
		<div class="flex flex-col">
			<button
				type="button"
				class="flex min-h-11 items-center justify-between gap-2 text-left"
				aria-expanded={quickNutrientsOpen}
				onclick={() => (quickNutrientsOpen = !quickNutrientsOpen)}
			>
				<span class="text-[0.9375rem] font-medium text-ink">{m.quick_log_nutrients()}</span>
				<ChevronDown
					class="size-4 text-ink-secondary transition-transform {quickNutrientsOpen
						? 'rotate-180'
						: ''}"
				/>
			</button>
			{#if quickNutrientsOpen}
				<div class="space-y-2 pt-2">
					<NutrientCategoryInputs
						values={quickNutrients}
						onChange={setQuickNutrient}
						{visibleNutrients}
						idPrefix="quick-"
					/>
				</div>
			{/if}
		</div>
	{/if}
	{#if withTime}
		<LedgerRow labelSize="body" class="min-h-14" divider={false}>
			{#snippet labelContent()}
				<label for={`${formId}-input-6`} class="type-body text-ink">{m.add_food_time()}</label>
			{/snippet}
			{#snippet valueContent()}
				<Input id={`${formId}-input-6`} type="time" class="w-36" bind:value={eatenTime} />
			{/snippet}
		</LedgerRow>
	{/if}
	<Button
		size="lg"
		class="w-full"
		disabled={disabled || quickCalories == null || quickCalories <= 0}
		onclick={submit}
	>
		{submitLabel ?? m.quick_log_add()}
	</Button>
</div>
