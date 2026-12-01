<script lang="ts" module>
	import type { buildRecipePayload } from '$lib/utils/recipe-builder';

	export type RecipeFormPayload = ReturnType<typeof buildRecipePayload> & { isFavorite: boolean };
</script>

<script lang="ts">
	import IngredientRow from './IngredientRow.svelte';
	import AddFromRecipeDialog from './AddFromRecipeDialog.svelte';
	import RecipeStepsEditor from './RecipeStepsEditor.svelte';
	import FoodLabelsInput from '$lib/components/foods/FoodLabelsInput.svelte';
	import {
		buildRecipePayload as buildPayload,
		type RecipeFormState
	} from '$lib/utils/recipe-builder';
	import { Button } from '$lib/components/ui/button/index.js';
	import { Input } from '$lib/components/ui/input/index.js';
	import { Label } from '$lib/components/ui/label/index.js';
	import { Switch } from '$lib/components/ui/switch/index.js';
	import NumberInput from '$lib/components/shared/NumberInput.svelte';
	import SectionHeader from '$lib/components/ledger/SectionHeader.svelte';
	import SectionAction from '$lib/components/ledger/SectionAction.svelte';
	import LedgerRow from '$lib/components/ledger/LedgerRow.svelte';
	import NumText from '$lib/components/ledger/NumText.svelte';
	import Plus from '@lucide/svelte/icons/plus';
	import BookCopy from '@lucide/svelte/icons/book-copy';
	import ChefHat from '@lucide/svelte/icons/chef-hat';
	import PhotoField from '$lib/components/ledger/PhotoField.svelte';
	import ExtendedNutrientsList from '$lib/components/shared/ExtendedNutrientsList.svelte';
	import * as m from '$lib/paraglide/messages';
	import type { ServingUnit } from '$lib/units';
	import { caloriesPerHundredGrams } from '$lib/utils/recipe-yield';
	import {
		MAX_RECIPE_STEPS,
		newStepDraft,
		toStepDrafts,
		type StepDraft
	} from '$lib/utils/recipe-steps';

	type Props = {
		/** Form id, so a Save button outside the form (a bottom bar) can submit it. */
		id?: string;
		// When provided, the form starts pre-filled for editing instead of a
		// blank "new recipe" state, and does not reset after a successful save.
		recipe?: {
			id?: string;
			name: string;
			totalServings: number;
			isFavorite: boolean;
			cookedWeight?: number | null;
			calories?: number | null;
			// Only present when editing: a create has no labels to show yet.
			labels?: string[];
			ingredients: Array<{ foodId: string; quantity: number; servingUnit: string }>;
			// null = not downloaded yet (offline): the editor is hidden and the save
			// leaves the server's steps untouched. Omitted = no steps.
			steps?: Array<{ text: string; imageUrl?: string | null }> | null;
		} | null;
		// Set for a saved recipe; shows a "Start cooking" shortcut when it has steps.
		cookHref?: string;
		onUploadStepImage?: (file: File) => Promise<string | null>;
		onSave: (payload: RecipeFormPayload, labels?: string[]) => Promise<void>;
		imageUrl?: string | null;
		onImageUpload?: (file: File) => Promise<void>;
		onImageRemove?: () => Promise<void>;
		uploading?: boolean;
		// Best-effort: only available when the edit form was opened online, since
		// it isn't cached offline like the rest of the recipe.
		extendedNutrients?: Record<string, number | null | undefined> | null;
		/** Whether the form can be submitted right now (for an outside Save button). */
		canSave?: boolean;
		saving?: boolean;
		/** Renders its own Save button at the end (when nothing outside submits it). */
		inlineSave?: boolean;
	};

	let {
		id,
		recipe = null,
		onSave,
		imageUrl,
		onImageUpload,
		onImageRemove,
		uploading = false,
		extendedNutrients = null,
		cookHref,
		onUploadStepImage,
		canSave = $bindable(false),
		saving = $bindable(false),
		inlineSave = false
	}: Props = $props();

	const fieldId = $props.id();

	const emptyIngredient = () => ({ foodId: '', quantity: 1, servingUnit: 'g' as ServingUnit });

	const initialSteps = (): StepDraft[] => toStepDrafts(recipe?.steps);

	const initialState = (): RecipeFormState & { isFavorite: boolean } => ({
		name: recipe?.name ?? '',
		totalServings: recipe?.totalServings ?? 1,
		isFavorite: recipe?.isFavorite ?? false,
		cookedWeight: recipe?.cookedWeight ?? null,
		ingredients:
			recipe && recipe.ingredients.length > 0
				? recipe.ingredients.map((i) => ({
						foodId: i.foodId,
						quantity: i.quantity,
						servingUnit: i.servingUnit as ServingUnit
					}))
				: [emptyIngredient()]
	});

	// svelte-ignore state_referenced_locally
	let formState: RecipeFormState & { isFavorite: boolean } = $state(initialState());
	// svelte-ignore state_referenced_locally
	let steps: StepDraft[] = $state(initialSteps());
	// svelte-ignore state_referenced_locally
	const stepsAvailable = recipe?.steps !== null;
	// svelte-ignore state_referenced_locally
	const hadSteps = (recipe?.steps?.length ?? 0) > 0;
	// svelte-ignore state_referenced_locally
	let labels = $state<string[] | undefined>(recipe?.labels);
	let addFromRecipeOpen = $state(false);

	const addIngredient = () => {
		formState.ingredients = [...formState.ingredients, emptyIngredient()];
	};

	const addStep = () => {
		if (steps.length >= MAX_RECIPE_STEPS) return;
		steps = [...steps, newStepDraft()];
	};

	const filledIngredients = $derived(formState.ingredients.filter((i) => i.foodId !== ''));

	const addFromRecipe = (
		added: Array<{ foodId: string; quantity: number; servingUnit: string }>
	) => {
		formState.ingredients = [
			...filledIngredients,
			...added.map((i) => ({ ...i, servingUnit: i.servingUnit as ServingUnit }))
		];
	};

	const removeIngredient = (index: number) => {
		formState.ingredients = formState.ingredients.filter((_, i) => i !== index);
	};

	const perHundredGramCalories = $derived(
		recipe?.calories != null
			? caloriesPerHundredGrams(recipe.calories, formState.cookedWeight)
			: null
	);

	$effect(() => {
		canSave =
			!saving &&
			formState.name.trim().length > 0 &&
			formState.totalServings > 0 &&
			formState.ingredients.length > 0;
	});

	const handleSubmit = async (e: SubmitEvent) => {
		e.preventDefault();
		if (!canSave) return;
		const payload: RecipeFormPayload = {
			...buildPayload({ ...formState, steps: stepsAvailable ? steps : null }),
			isFavorite: formState.isFavorite
		};
		if (payload.ingredients.length === 0) return;
		saving = true;
		try {
			await onSave(payload, labels);
			// A create form clears for the next recipe; an edit form keeps
			// showing what was just saved.
			if (!recipe) {
				formState = initialState();
				steps = initialSteps();
			}
		} finally {
			saving = false;
		}
	};
</script>

<form {id} class="flex flex-col gap-[22px] pb-2" onsubmit={handleSubmit}>
	{#if onImageUpload}
		<PhotoField
			label={m.ledger_day_recipe_photo()}
			{imageUrl}
			{uploading}
			onUpload={onImageUpload}
			onRemove={onImageRemove}
		/>
	{/if}

	<div class="grid gap-2">
		<Label for="{fieldId}-name">{m.recipe_form_name()}</Label>
		<Input
			id="{fieldId}-name"
			placeholder={m.recipe_form_name()}
			autocomplete="off"
			bind:value={formState.name}
		/>
	</div>

	{#if labels !== undefined}
		<FoodLabelsInput
			{labels}
			onChange={(next) => (labels = next)}
			hint={m.recipe_form_labels_hint()}
		/>
	{/if}

	<div class="flex flex-col">
		<LedgerRow labelSize="body" class="min-h-15">
			{#snippet labelContent()}
				<Label
					for="{fieldId}-servings"
					class="type-body text-base leading-[1.4] font-normal text-ink"
				>
					{m.ledger_day_total_servings()}
				</Label>
			{/snippet}
			{#snippet valueContent()}
				<NumberInput
					id="{fieldId}-servings"
					class="w-24 text-right font-mono"
					min="1"
					bind:value={() => formState.totalServings, (v) => (formState.totalServings = v ?? 1)}
				/>
			{/snippet}
		</LedgerRow>
		<LedgerRow labelSize="body" class="min-h-15">
			{#snippet labelContent()}
				<Label
					for="{fieldId}-cooked"
					class="type-body text-base leading-[1.4] font-normal text-ink"
				>
					{m.recipe_form_cooked_weight()}
				</Label>
				<span class="type-label text-ink-secondary">
					{#if perHundredGramCalories != null}
						<NumText
							format={(v) => m.recipe_form_cooked_weight_per_100g({ kcal: v })}
							value={String(Math.round(perHundredGramCalories))}
						/>
					{:else}
						{m.recipe_form_cooked_weight_hint()}
					{/if}
				</span>
			{/snippet}
			{#snippet valueContent()}
				<NumberInput
					id="{fieldId}-cooked"
					class="w-24 text-right font-mono"
					min="0"
					bind:value={() => formState.cookedWeight, (v) => (formState.cookedWeight = v)}
				/>
			{/snippet}
		</LedgerRow>
		<LedgerRow labelSize="body" class="min-h-15">
			{#snippet labelContent()}
				<Label
					for="{fieldId}-favorite"
					class="type-body text-base leading-[1.4] font-normal text-ink"
				>
					{m.mark_as_favorite()}
				</Label>
			{/snippet}
			{#snippet valueContent()}
				<Switch id="{fieldId}-favorite" bind:checked={formState.isFavorite} />
			{/snippet}
		</LedgerRow>
	</div>

	<section class="flex flex-col" aria-labelledby="{fieldId}-ingredients">
		<SectionHeader
			id="{fieldId}-ingredients"
			title={m.ledger_day_section_count({
				title: m.recipe_form_ingredients(),
				count: formState.ingredients.length
			})}
			level={3}
		>
			{#snippet trailing()}
				<SectionAction label={m.ledger_day_add_ingredient()} icon={Plus} onclick={addIngredient} />
			{/snippet}
		</SectionHeader>
		{#each formState.ingredients, i}
			<IngredientRow
				bind:ingredient={formState.ingredients[i]}
				index={i + 1}
				onRemove={() => removeIngredient(i)}
			/>
		{/each}
		<div class="pt-2">
			<Button variant="link" type="button" onclick={() => (addFromRecipeOpen = true)}>
				<BookCopy class="size-[18px]" />
				{m.recipe_form_add_from_recipe()}
			</Button>
		</div>
	</section>

	<section class="flex flex-col" aria-labelledby="{fieldId}-steps">
		<SectionHeader
			id="{fieldId}-steps"
			title={m.ledger_day_section_count({ title: m.recipe_form_steps(), count: steps.length })}
			level={3}
		>
			{#snippet trailing()}
				{#if cookHref && hadSteps}
					<SectionAction label={m.recipe_start_cooking()} icon={ChefHat} href={cookHref} />
				{/if}
				{#if stepsAvailable}
					<SectionAction
						label={m.recipe_form_add_step()}
						icon={Plus}
						disabled={steps.length >= MAX_RECIPE_STEPS}
						onclick={addStep}
					/>
				{/if}
			{/snippet}
		</SectionHeader>
		{#if stepsAvailable}
			<p class="type-label pt-2.5 pb-1 text-ink-secondary">{m.recipe_form_steps_hint()}</p>
			<RecipeStepsEditor bind:steps onUploadImage={onUploadStepImage} />
		{:else}
			<p class="type-label py-3 text-ink-secondary">{m.recipe_form_steps_unavailable()}</p>
		{/if}
	</section>

	{#if extendedNutrients}
		<section class="flex flex-col gap-3" aria-labelledby="{fieldId}-nutrients">
			<SectionHeader id="{fieldId}-nutrients" title={m.recipe_form_nutrients()} level={3} />
			<ExtendedNutrientsList nutrients={extendedNutrients} />
		</section>
	{/if}

	{#if inlineSave}
		<Button size="lg" class="w-full" type="submit" disabled={!canSave}>
			{saving ? m.detail_saving() : m.recipe_form_save()}
		</Button>
	{/if}
</form>

<AddFromRecipeDialog
	bind:open={addFromRecipeOpen}
	existingCount={filledIngredients.length}
	excludeRecipeId={recipe?.id}
	onAdd={addFromRecipe}
/>
