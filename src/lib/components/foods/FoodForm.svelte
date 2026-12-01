<script lang="ts">
	import { Button } from '$lib/components/ui/button/index.js';
	import { Input } from '$lib/components/ui/input/index.js';
	import { Label } from '$lib/components/ui/label/index.js';
	import { Switch } from '$lib/components/ui/switch/index.js';
	import * as Select from '$lib/components/ui/select/index.js';
	import BarcodeScanModal from '$lib/components/barcode/BarcodeScanModal.svelte';
	import LabelScanModal from '$lib/components/label/LabelScanModal.svelte';
	import NutriScoreSelector from '$lib/components/quality/NutriScoreSelector.svelte';
	import SectionHeader from '$lib/components/ledger/SectionHeader.svelte';
	import LedgerRow from '$lib/components/ledger/LedgerRow.svelte';
	import ScanBarcode from '@lucide/svelte/icons/scan-barcode';
	import ScanText from '@lucide/svelte/icons/scan-text';
	import ChevronDown from '@lucide/svelte/icons/chevron-down';
	import ImageUploadField from '$lib/components/shared/ImageUploadField.svelte';
	import MonoText from '$lib/components/shared/MonoText.svelte';
	import LedgerFormField from '$lib/components/foods/LedgerFormField.svelte';
	import NumberFieldRow from '$lib/components/foods/NumberFieldRow.svelte';
	import * as m from '$lib/paraglide/messages';
	import { cn } from '$lib/utils';
	import { servingUnitValues, type ServingUnit } from '$lib/units';
	import { round2 } from '$lib/utils/number';
	import { ALL_NUTRIENTS, DEFAULT_VISIBLE_NUTRIENTS } from '$lib/nutrients';
	import NutrientCategoryInputs from '$lib/components/foods/NutrientCategoryInputs.svelte';
	import FoodLabelsInput from '$lib/components/foods/FoodLabelsInput.svelte';
	import type { FoodFormPatch } from '$lib/label-parser';

	const formId = $props.id();

	const unitLabels: Record<ServingUnit, () => string> = {
		g: () => m.food_form_unit_g(),
		kg: () => m.food_form_unit_kg(),
		ml: () => m.food_form_unit_ml(),
		cl: () => m.food_form_unit_cl(),
		l: () => m.food_form_unit_l(),
		oz: () => m.food_form_unit_oz(),
		lb: () => m.food_form_unit_lb(),
		fl_oz: () => m.food_form_unit_fl_oz(),
		cup: () => m.food_form_unit_cup(),
		tbsp: () => m.food_form_unit_tbsp(),
		tsp: () => m.food_form_unit_tsp()
	};

	const unitOptions = servingUnitValues.map((value) => ({
		value,
		label: unitLabels[value]
	}));

	type FoodFormData = {
		name: string;
		brand: string;
		servingSize: number;
		servingUnit: ServingUnit;
		calories: number;
		protein: number;
		carbs: number;
		fat: number;
		fiber: number;
		barcode: string;
		isFavorite: boolean;
		nutriScore?: 'a' | 'b' | 'c' | 'd' | 'e' | null;
		novaGroup?: number | null;
		additives?: string[] | null;
		ingredientsText?: string | null;
		imageUrl?: string | null;
		// Only present when editing: a create has nothing to show yet, and the
		// server seeds scanned products itself.
		labels?: string[];
		[key: string]: unknown;
	};

	type Props = {
		initial?: Partial<FoodFormData>;
		onSave: (payload: FoodFormData) => Promise<void>;
		onBarcodeScan?: (barcode: string) => void;
		imageUrl?: string | null;
		onImageUpload?: (file: File) => Promise<void>;
		onImageRemove?: () => Promise<void>;
		uploading?: boolean;
		visibleNutrients?: string[];
		/**
		 * Whether Save can run now. Bound by a caller that puts the Save button in
		 * its own bottom bar (and calls `save()`); without it the form shows its own.
		 */
		canSave?: boolean;
		externalSave?: boolean;
	};

	let {
		initial = {},
		onSave,
		onBarcodeScan,
		imageUrl,
		onImageUpload,
		onImageRemove,
		uploading = false,
		visibleNutrients = DEFAULT_VISIBLE_NUTRIENTS,
		canSave = $bindable(false),
		externalSave = false
	}: Props = $props();

	let showAdvanced = $state(false);
	let saving = $state(false);
	let scanOpen = $state(false);
	let labelScanOpen = $state(false);

	function handleScanned(barcode: string) {
		form.barcode = barcode;
		onBarcodeScan?.(barcode);
	}

	function handleLabelScanned(patch: FoodFormPatch) {
		form.servingSize = patch.servingSize;
		form.servingUnit = patch.servingUnit;
		for (const [key, value] of Object.entries(patch.values)) {
			form[key] = value;
		}
		if (patch.hasExtendedNutrients) showAdvanced = true;
	}

	// Build initial form values (intentionally captures initial prop once — form state is independent)
	// svelte-ignore state_referenced_locally
	let form = $state<FoodFormData>({
		name: initial.name ?? '',
		brand: initial.brand ?? '',
		servingSize: initial.servingSize != null ? round2(initial.servingSize) : 0,
		servingUnit: initial.servingUnit ?? 'g',
		calories: initial.calories != null ? round2(initial.calories) : 0,
		protein: initial.protein != null ? round2(initial.protein) : 0,
		carbs: initial.carbs != null ? round2(initial.carbs) : 0,
		fat: initial.fat != null ? round2(initial.fat) : 0,
		fiber: initial.fiber != null ? round2(initial.fiber) : 0,
		// Initialize all nutrients from catalog
		...Object.fromEntries(
			ALL_NUTRIENTS.map((n) => {
				const val = (initial as Record<string, unknown>)[n.key];
				return [n.key, val != null ? round2(val as number) : null];
			})
		),
		barcode: initial.barcode ?? '',
		isFavorite: initial.isFavorite ?? false,
		nutriScore: initial.nutriScore ?? null,
		novaGroup: initial.novaGroup ?? null,
		additives: initial.additives ?? null,
		ingredientsText: initial.ingredientsText ?? null,
		imageUrl: initial.imageUrl ?? null,
		labels: initial.labels
	});

	let isValid = $derived(form.name.trim().length > 0 && form.servingSize > 0);

	$effect(() => {
		canSave = isValid && !saving && !uploading;
	});

	let expectedCalories = $derived(
		Math.round(form.protein * 4 + form.carbs * 4 + form.fat * 9 + form.fiber * 2)
	);

	let calorieMismatch = $derived.by(() => {
		if (form.calories === 0 && expectedCalories === 0) return false;
		if (form.calories === 0 || expectedCalories === 0) return true;
		const diff = Math.abs(form.calories - expectedCalories);
		return diff / expectedCalories > 0.1; // >10% difference
	});

	async function handleSave() {
		if (!isValid || saving) return;
		saving = true;
		try {
			await onSave(form);
		} finally {
			saving = false;
		}
	}

	/** Saves the form; for a caller that renders Save in its own bottom bar. */
	export function save() {
		return handleSave();
	}

	const unitShort = (unit: string) => unit.replace('_', ' ');
</script>

<!--
	The food form as a ledger: text in outlined fields under their labels,
	every number a label-left row with a compact mono field, grouped under
	section headers. Save lives in the sheet's bottom bar.
-->
<div class="flex flex-col gap-7">
	<div class="flex flex-col gap-5">
		{#if onImageUpload}
			<ImageUploadField
				name={form.name}
				{imageUrl}
				{uploading}
				onUpload={onImageUpload}
				onRemove={onImageRemove}
			/>
		{/if}

		<LedgerFormField id="name" label={m.food_form_name()}>
			<Input id="name" bind:value={form.name} autocomplete="off" />
		</LedgerFormField>
		<LedgerFormField id="brand" label={m.food_form_brand()}>
			<Input id="brand" bind:value={form.brand} autocomplete="off" />
		</LedgerFormField>
		<LedgerFormField id="barcode" label={m.food_form_barcode()}>
			<div class="relative min-w-0">
				<Input id="barcode" bind:value={form.barcode} autocomplete="off" class="num pr-12" />
				<button
					type="button"
					class="absolute top-1/2 right-0.5 flex size-10 -translate-y-1/2 items-center justify-center rounded-[8px] text-ink hover:bg-raised"
					aria-label={m.dashboard_scan()}
					title={m.dashboard_scan()}
					onclick={() => (scanOpen = true)}
				>
					<ScanBarcode class="size-5" />
				</button>
			</div>
		</LedgerFormField>

		{#if form.labels !== undefined}
			<FoodLabelsInput labels={form.labels} onChange={(labels) => (form.labels = labels)} />
		{/if}

		<LedgerRow labelSize="body" class="min-h-14">
			{#snippet labelContent()}
				<Label for="{formId}-favorite" class="type-body font-normal text-ink">
					{m.food_form_favorite()}
				</Label>
			{/snippet}
			{#snippet valueContent()}
				<Switch id="{formId}-favorite" bind:checked={form.isFavorite} />
			{/snippet}
		</LedgerRow>
	</div>

	<section class="flex flex-col" aria-labelledby="{formId}-macros">
		<SectionHeader id="{formId}-macros" title={m.ledger_foods_macros()}>
			{#snippet trailing()}
				<button
					type="button"
					class="type-label -mr-2 inline-flex h-9 items-center gap-1.5 rounded-lg px-2 font-medium text-ledger-accent hover:bg-raised"
					onclick={() => (labelScanOpen = true)}
				>
					<ScanText class="size-4" />
					{m.label_scan_button()}
				</button>
			{/snippet}
		</SectionHeader>
		<NumberFieldRow
			id="servingSize"
			label={m.food_form_serving_size()}
			bind:value={() => form.servingSize, (v) => (form.servingSize = v ?? 0)}
			inputClass="w-24"
		>
			{#snippet after()}
				<Select.Root type="single" bind:value={form.servingUnit}>
					<Select.Trigger
						id="{formId}-unit"
						class="h-10 w-[5.5rem] px-3 font-mono"
						aria-label={m.food_form_unit()}
					>
						{unitShort(form.servingUnit)}
					</Select.Trigger>
					<Select.Content>
						{#each unitOptions as unit (unit.value)}
							<Select.Item value={unit.value} label={unit.label()}>{unit.label()}</Select.Item>
						{/each}
					</Select.Content>
				</Select.Root>
			{/snippet}
		</NumberFieldRow>
		<NumberFieldRow
			id="calories"
			label={m.food_form_calories()}
			unit="kcal"
			bind:value={() => form.calories, (v) => (form.calories = v ?? 0)}
		/>
		<NumberFieldRow
			id="protein"
			label={m.food_form_protein()}
			unit="g"
			bind:value={() => form.protein, (v) => (form.protein = v ?? 0)}
		/>
		<NumberFieldRow
			id="carbs"
			label={m.food_form_carbs()}
			unit="g"
			bind:value={() => form.carbs, (v) => (form.carbs = v ?? 0)}
		/>
		<NumberFieldRow
			id="fat"
			label={m.food_form_fat()}
			unit="g"
			bind:value={() => form.fat, (v) => (form.fat = v ?? 0)}
		/>
		<NumberFieldRow
			id="fiber"
			label={m.food_form_fiber()}
			unit="g"
			bind:value={() => form.fiber, (v) => (form.fiber = v ?? 0)}
		/>
		{#if calorieMismatch}
			<p class="type-label pt-2.5 text-warning" role="status">
				<MonoText
					text={m.food_form_calorie_hint({
						expected: String(expectedCalories),
						actual: String(form.calories)
					})}
				/>
			</p>
		{/if}
	</section>

	<section class="flex flex-col" aria-labelledby="{formId}-more">
		<SectionHeader
			id="{formId}-more"
			title={m.food_form_advanced()}
			onTitleClick={() => (showAdvanced = !showAdvanced)}
			titleExpanded={showAdvanced}
		>
			{#snippet trailing()}
				<button
					type="button"
					tabindex="-1"
					aria-hidden="true"
					class="flex size-9 items-center justify-center text-ink-secondary"
					onclick={() => (showAdvanced = !showAdvanced)}
				>
					<ChevronDown class={cn('size-4 transition-transform', showAdvanced && 'rotate-180')} />
				</button>
			{/snippet}
		</SectionHeader>
		{#if showAdvanced}
			<LedgerRow labelSize="dense" class="min-h-14">
				{#snippet labelContent()}
					<span class="type-body-dense text-ink" id="{formId}-nutriscore"
						>{m.quality_nutriscore()}</span
					>
				{/snippet}
				{#snippet valueContent()}
					<NutriScoreSelector
						value={form.nutriScore ?? null}
						onchange={(v) => (form.nutriScore = v)}
					/>
				{/snippet}
			</LedgerRow>
			<div class="mt-6">
				<NutrientCategoryInputs
					values={form as Record<string, number | null | undefined>}
					onChange={(key, v) => (form[key] = v)}
					{visibleNutrients}
				/>
			</div>
		{/if}
	</section>

	{#if !externalSave}
		<Button size="lg" class="w-full" disabled={!canSave} onclick={handleSave}>
			{m.food_form_save()}
		</Button>
	{/if}
</div>

<BarcodeScanModal
	bind:open={scanOpen}
	onClose={() => (scanOpen = false)}
	onBarcode={handleScanned}
/>

<LabelScanModal bind:open={labelScanOpen} onApply={handleLabelScanned} />
