<script lang="ts">
	import FoodForm from '$lib/components/foods/FoodForm.svelte';
	import FoodQualityPanel from '$lib/components/quality/FoodQualityPanel.svelte';
	import { ResponsiveModal } from '$lib/components/ui/responsive-modal/index.js';
	import { Button } from '$lib/components/ui/button/index.js';
	import SectionHeader from '$lib/components/ledger/SectionHeader.svelte';
	import ChevronDown from '@lucide/svelte/icons/chevron-down';
	import { cn } from '$lib/utils';
	import * as m from '$lib/paraglide/messages';
	import type { ComponentProps } from 'svelte';
	import type { components } from '$lib/api/generated/schema';

	type Food = components['schemas']['Food'];
	type OffProduct = components['schemas']['OpenFoodFactsProduct'];

	type Props = {
		open: boolean;
		editingFood: Food | null;
		offData: OffProduct | null;
		offLoading: boolean;
		offNotFound: boolean;
		activeBarcode: string;
		qualityOpen: boolean;
		initial: ComponentProps<typeof FoodForm>['initial'];
		imageUrl: string | null;
		uploading: boolean;
		visibleNutrients: string[];
		onSave: ComponentProps<typeof FoodForm>['onSave'];
		onBarcodeScan?: (barcode: string) => void;
		onImageUpload: (file: File) => Promise<void>;
		onImageRemove: () => Promise<void>;
	};

	let {
		open = $bindable(),
		editingFood,
		offData,
		offLoading,
		offNotFound,
		activeBarcode,
		qualityOpen = $bindable(),
		initial,
		imageUrl,
		uploading,
		visibleNutrients,
		onSave,
		onBarcodeScan,
		onImageUpload,
		onImageRemove
	}: Props = $props();

	let form = $state<ReturnType<typeof FoodForm> | null>(null);
	let canSave = $state(false);

	// The quality facts that came with the product: from the scan when creating,
	// from the food itself when editing.
	const quality = $derived.by(() => {
		if (offData && !editingFood) {
			return {
				nutriScore: offData.nutriScore as 'a' | 'b' | 'c' | 'd' | 'e' | null,
				novaGroup: offData.novaGroup as 1 | 2 | 3 | 4 | null,
				additives: offData.additives,
				ingredientsText: offData.ingredientsText
			};
		}
		if (
			editingFood &&
			(editingFood.novaGroup ||
				(editingFood.additives?.length ?? 0) > 0 ||
				editingFood.ingredientsText)
		) {
			return {
				nutriScore: null,
				novaGroup: editingFood.novaGroup as 1 | 2 | 3 | 4 | null,
				additives: editingFood.additives,
				ingredientsText: editingFood.ingredientsText
			};
		}
		return null;
	});
</script>

<ResponsiveModal
	bind:open
	openFull
	title={editingFood ? m.ledger_foods_edit_food() : m.foods_new()}
	eyebrow={editingFood ? editingFood.name : undefined}
>
	{#if offLoading}
		<p class="type-label py-4 text-ink-secondary" role="status">{m.quality_off_loading()}</p>
	{:else}
		<div class="flex flex-col gap-6 pt-2">
			{#if offNotFound && activeBarcode}
				<p class="type-label text-warning" role="status">{m.quality_off_not_found()}</p>
			{:else if offData && !editingFood}
				<p class="type-label text-positive" role="status">{m.quality_off_prefilled()}</p>
			{/if}
			{#if quality}
				<section class="flex flex-col">
					<SectionHeader
						title={m.ledger_quality()}
						onTitleClick={() => (qualityOpen = !qualityOpen)}
						titleExpanded={qualityOpen}
					>
						{#snippet trailing()}
							<button
								type="button"
								tabindex="-1"
								aria-hidden="true"
								class="flex size-9 items-center justify-center text-ink-secondary"
								onclick={() => (qualityOpen = !qualityOpen)}
							>
								<ChevronDown
									class={cn('size-4 transition-transform', qualityOpen && 'rotate-180')}
								/>
							</button>
						{/snippet}
					</SectionHeader>
					{#if qualityOpen}
						<FoodQualityPanel {...quality} />
					{/if}
				</section>
			{/if}
			{#key editingFood?.id ?? offData ?? activeBarcode}
				<FoodForm
					bind:this={form}
					bind:canSave
					externalSave
					{initial}
					{onSave}
					{onBarcodeScan}
					{imageUrl}
					{onImageUpload}
					{onImageRemove}
					{uploading}
					{visibleNutrients}
				/>
			{/key}
		</div>
	{/if}

	{#snippet footer()}
		<Button size="lg" class="w-full" disabled={offLoading || !canSave} onclick={() => form?.save()}>
			{m.food_form_save()}
		</Button>
	{/snippet}
</ResponsiveModal>
