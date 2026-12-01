<script lang="ts">
	import * as Sentry from '@sentry/sveltekit';
	import { toast } from 'svelte-sonner';
	import { ResponsiveModal } from '$lib/components/ui/responsive-modal/index.js';
	import { Button } from '$lib/components/ui/button/index.js';
	import RecipeForm, { type RecipeFormPayload } from './RecipeForm.svelte';
	import { db } from '$lib/db';
	import { recipeService } from '$lib/services/recipe-service.svelte';
	import { foodService } from '$lib/services/food-service.svelte';
	import { removeImage, uploadImage, uploadImageFile } from '$lib/utils/image-upload';
	import * as m from '$lib/paraglide/messages';

	type EditingRecipe = {
		id: string;
		name: string;
		totalServings: number;
		isFavorite: boolean;
		imageUrl: string | null;
		cookedWeight: number | null;
		calories: number | null;
		labels: string[];
		ingredients: Array<{ foodId: string; quantity: number; servingUnit: string }>;
		// null while the steps are not cached (opened offline before ever loading them).
		steps: Array<{ text: string; imageUrl: string | null }> | null;
	};

	type Props = {
		open: boolean;
		/** The recipe to edit; null creates a new one. */
		recipeId: string | null;
		onSaved?: () => void;
	};

	let { open = $bindable(false), recipeId, onSaved }: Props = $props();

	const formId = $props.id();

	let editing = $state<EditingRecipe | null>(null);
	let loading = $state(false);
	let imageUrl: string | null = $state(null);
	let uploading = $state(false);
	let extendedNutrients: Record<string, number | null> | null = $state(null);
	let canSave = $state(false);
	let saving = $state(false);

	const load = async (id: string) => {
		loading = true;
		try {
			// Best-effort refresh so an edit starts from the latest server copy;
			// offline (or a failed fetch) falls back to whatever is cached.
			const fresh = await recipeService.refreshById(id);
			extendedNutrients = fresh?.extendedNutrientsPerServing ?? null;
			const recipe = await db.recipes.get(id);
			if (!recipe) return;
			const ingredients = await db.recipeIngredients
				.where('recipeId')
				.equals(id)
				.sortBy('sortOrder');
			const cachedSteps = await recipeService.cachedSteps(recipe);
			editing = {
				id: recipe.id,
				name: recipe.name,
				totalServings: recipe.totalServings,
				isFavorite: recipe.isFavorite,
				imageUrl: recipe.imageUrl,
				cookedWeight: recipe.cookedWeight,
				calories: recipe.calories,
				labels: recipe.labels ?? [],
				ingredients: ingredients.map((i) => ({
					foodId: i.foodId,
					quantity: i.quantity,
					servingUnit: i.servingUnit
				})),
				steps: cachedSteps?.map((step) => ({ text: step.text, imageUrl: step.imageUrl })) ?? null
			};
			imageUrl = recipe.imageUrl;
		} finally {
			loading = false;
		}
	};

	// (Re)load whenever the editor opens.
	let wasOpen = false;
	$effect(() => {
		const isOpen = open;
		const id = recipeId;
		if (isOpen && !wasOpen) {
			editing = null;
			imageUrl = null;
			extendedNutrients = null;
			if (id) void load(id);
			// The ingredient pickers show names from the foods mirror.
			void foodService.refresh();
		}
		wasOpen = isOpen;
	});

	const close = () => {
		open = false;
	};

	const create = async (payload: RecipeFormPayload) => {
		const body = imageUrl ? { ...payload, imageUrl } : payload;
		const result = await recipeService.create(body);
		if (result.status === 'failed') {
			toast.error(m.detail_save_failed());
			return;
		}
		// The service mirrors the server row under the server's id but keeps its
		// optimistic row under the local one; a refresh drops the leftover.
		if (result.status === 'applied') void recipeService.refresh();
		close();
		onSaved?.();
	};

	const update = async (payload: RecipeFormPayload, labels?: string[]) => {
		if (!editing) return;
		const result = await recipeService.update(editing.id, payload);
		if (result.status === 'failed') {
			toast.error(m.detail_save_failed());
			return;
		}
		// Labels live in their own table: only an actual edit is sent, because a
		// user write is authoritative and replaces whatever a labeller had seeded.
		const before = editing.labels;
		if (
			labels &&
			(labels.length !== before.length || labels.some((label, i) => label !== before[i]))
		) {
			try {
				const dropped = await recipeService.setLabels(editing.id, labels);
				if (dropped.length > 0) {
					toast.info(m.detail_labels_dropped({ labels: dropped.join(', ') }));
				}
			} catch (err) {
				Sentry.captureException(err, { extra: { recipeId: editing.id } });
				toast.error(m.detail_save_failed());
				return;
			}
		}
		toast.success(m.detail_saved());
		close();
		onSaved?.();
	};

	const onImageUpload = async (file: File) => {
		if (uploading) return;
		uploading = true;
		try {
			// Creating: there is no row to attach to yet, so the URL rides along in
			// the create body instead of a PATCH.
			const newUrl = editing
				? await uploadImage(file, { type: 'recipe', id: editing.id })
				: await uploadImageFile(file, 'recipe-create');
			if (newUrl) imageUrl = newUrl;
		} finally {
			uploading = false;
		}
	};

	const onImageRemove = async () => {
		if (uploading) return;
		// Creating: nothing is attached yet, so dropping the pending URL is enough.
		if (!editing) {
			imageUrl = null;
			return;
		}
		uploading = true;
		try {
			if (await removeImage({ type: 'recipe', id: editing.id })) imageUrl = null;
		} finally {
			uploading = false;
		}
	};

	const onUploadStepImage = (file: File) => uploadImageFile(file, 'recipe-step', 'recipe_step');

	const isNew = $derived(!recipeId);
	const ready = $derived(isNew || (!!editing && editing.id === recipeId));
</script>

{#snippet footer()}
	<Button
		type="submit"
		form={formId}
		size="lg"
		class="w-full"
		disabled={!ready || !canSave || uploading}
	>
		{saving ? m.detail_saving() : m.recipe_form_save()}
	</Button>
{/snippet}

<ResponsiveModal
	bind:open
	title={isNew ? m.recipes_new() : m.ledger_day_recipe_edit()}
	eyebrow={isNew ? m.recipes_title() : editing?.name}
	description={isNew ? m.recipes_new_description() : undefined}
	openFull
	{footer}
>
	{#if ready}
		{#key editing?.id ?? 'new'}
			<RecipeForm
				id={formId}
				recipe={editing}
				{imageUrl}
				{uploading}
				{extendedNutrients}
				bind:canSave
				bind:saving
				onSave={isNew ? create : update}
				{onImageUpload}
				{onImageRemove}
				cookHref={editing ? `/recipes/${editing.id}/cook` : undefined}
				{onUploadStepImage}
			/>
		{/key}
	{:else}
		<p class="type-label py-6 text-ink-secondary" aria-live="polite">
			{loading ? m.favorites_loading() : m.recipe_cook_not_found()}
		</p>
	{/if}
</ResponsiveModal>
