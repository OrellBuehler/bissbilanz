<script lang="ts">
	import * as DropdownMenu from '$lib/components/ui/dropdown-menu/index.js';
	import Ellipsis from '@lucide/svelte/icons/ellipsis';
	import Pencil from '@lucide/svelte/icons/pencil';
	import Trash2 from '@lucide/svelte/icons/trash-2';
	import Sparkles from '@lucide/svelte/icons/sparkles';
	import GitMerge from '@lucide/svelte/icons/git-merge';
	import EmptyState from '$lib/components/ledger/EmptyState.svelte';
	import FoodPickRow from '$lib/components/foods/FoodPickRow.svelte';
	import * as m from '$lib/paraglide/messages';
	import * as Sentry from '@sentry/sveltekit';
	import { toast } from 'svelte-sonner';
	import type { EnrichFromOffResult } from '$lib/services/food-service.svelte';
	import type { Snippet } from 'svelte';

	type FoodItem = {
		id: string;
		name: string;
		brand?: string | null;
		barcode?: string | null;
		calories: number;
		protein: number;
		carbs: number;
		fat: number;
		servingSize: number;
		servingUnit: string;
		nutriScore?: string | null;
		isFavorite?: boolean;
		imageUrl?: string | null;
	};

	type Props = {
		foods?: FoodItem[];
		onEdit: (id: string) => void;
		onDelete: (id: string) => void;
		onEnrich?: (id: string) => Promise<EnrichFromOffResult>;
		onMerge?: (id: string) => void;
		/** The accent "+" on each row: log this food. */
		onLog?: (id: string) => void;
		/** Bulk-edit mode: a tap selects instead of opening the food. */
		selecting?: boolean;
		selectedIds?: string[];
		onToggleSelect?: (id: string) => void;
		/** Shown instead of the default "no foods yet" message. */
		empty?: Snippet;
	};

	let {
		foods = [],
		onEdit,
		onDelete,
		onEnrich,
		onMerge,
		onLog,
		selecting = false,
		selectedIds = [],
		onToggleSelect,
		empty
	}: Props = $props();

	const selected = $derived(new Set(selectedIds));

	let enrichingId = $state<string | null>(null);

	async function handleEnrich(food: FoodItem) {
		if (!food.barcode || !onEnrich) return;
		enrichingId = food.id;
		try {
			const result = await onEnrich(food.id);
			if (result === 'updated') toast.success(m.quality_enrich_success());
			else if (result === 'unchanged') toast(m.quality_enrich_nothing_new());
			else if (result === 'not_found') toast(m.quality_off_not_found());
			else if (result === 'offline') toast.error(m.quality_enrich_offline());
			else toast.error(m.quality_enrich_failed());
		} catch (err) {
			Sentry.captureException(err, { extra: { foodId: food.id } });
			toast.error(m.quality_enrich_failed());
		} finally {
			enrichingId = null;
		}
	}
</script>

{#if foods.length === 0}
	{#if empty}
		{@render empty()}
	{:else}
		<EmptyState title={m.foods_empty()} />
	{/if}
{:else}
	<ul class="flex flex-col">
		{#each foods as food (food.id)}
			<li>
				<FoodPickRow
					name={food.name}
					brand={food.brand}
					macros={food}
					calories={food.calories}
					href="/foods/{food.id}"
					onclick={selecting ? () => onToggleSelect?.(food.id) : undefined}
					selected={selecting ? selected.has(food.id) : undefined}
					ariaLabel={selecting ? m.foods_select_row({ name: food.name }) : undefined}
					onAdd={onLog ? () => onLog(food.id) : undefined}
					addLabel={m.ledger_foods_log_food({ name: food.name })}
				>
					{#snippet trailing()}
						{#if !selecting}
							<DropdownMenu.Root>
								<DropdownMenu.Trigger>
									{#snippet child({ props })}
										<button
											{...props}
											type="button"
											class="inline-flex size-11 shrink-0 items-center justify-center rounded-lg text-ink-secondary transition-colors hover:bg-raised hover:text-ink"
											aria-label={m.ledger_foods_actions_for({ name: food.name })}
											title={m.common_actions()}
										>
											<Ellipsis class="size-5" strokeWidth={2} />
										</button>
									{/snippet}
								</DropdownMenu.Trigger>
								<DropdownMenu.Content align="end" class="min-w-52">
									<DropdownMenu.Item onclick={() => onEdit(food.id)}>
										<Pencil />
										{m.foods_edit()}
									</DropdownMenu.Item>
									{#if food.barcode && onEnrich}
										<DropdownMenu.Item
											disabled={enrichingId === food.id}
											onclick={() => handleEnrich(food)}
										>
											<Sparkles />
											{enrichingId === food.id ? m.quality_enriching() : m.quality_enrich()}
										</DropdownMenu.Item>
									{/if}
									{#if onMerge}
										<DropdownMenu.Item onclick={() => onMerge(food.id)}>
											<GitMerge />
											{m.foods_merge()}
										</DropdownMenu.Item>
									{/if}
									<DropdownMenu.Separator />
									<DropdownMenu.Item variant="destructive" onclick={() => onDelete(food.id)}>
										<Trash2 />
										{m.foods_delete()}
									</DropdownMenu.Item>
								</DropdownMenu.Content>
							</DropdownMenu.Root>
						{/if}
					{/snippet}
				</FoodPickRow>
			</li>
		{/each}
	</ul>
{/if}
