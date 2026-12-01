<script lang="ts">
	import SectionCount from '$lib/components/shared/SectionCount.svelte';
	import { goto } from '$app/navigation';
	import { api } from '$lib/api/client';
	import type { components } from '$lib/api/generated/schema';
	import { ResponsiveModal } from '$lib/components/ui/responsive-modal/index.js';
	import LedgerSection from '$lib/components/ledger/LedgerSection.svelte';
	import LedgerRow from '$lib/components/ledger/LedgerRow.svelte';
	import MonoText from '$lib/components/shared/MonoText.svelte';
	import { dayLabel } from '$lib/components/shared/day-label';
	import { mealLabel } from '$lib/utils/meal-label';
	import * as Sentry from '@sentry/sveltekit';
	import { round2 } from '$lib/utils/number';
	import * as m from '$lib/paraglide/messages';

	type Usage = {
		entries: components['schemas']['UsageEntry'][];
		totalEntries: number;
		recipes: components['schemas']['FoodUsageRecipe'][];
		supplements: components['schemas']['FoodUsageSupplement'][];
	};

	type Props = {
		open: boolean;
		kind: 'recipe' | 'food';
		id: string | null;
		name: string;
	};

	let { open = $bindable(false), kind, id, name }: Props = $props();

	let usage = $state<Usage | null>(null);
	let loading = $state(false);
	let failed = $state(false);

	const load = async (targetId: string, targetKind: 'recipe' | 'food') => {
		loading = true;
		failed = false;
		usage = null;
		try {
			if (targetKind === 'recipe') {
				const { data } = await api.GET('/api/recipes/{id}/usage', {
					params: { path: { id: targetId } }
				});
				if (targetId !== id) return;
				usage = data ? { ...data, recipes: [], supplements: [] } : null;
			} else {
				const { data } = await api.GET('/api/foods/{id}/usage', {
					params: { path: { id: targetId } }
				});
				if (targetId !== id) return;
				usage = data ?? null;
			}
			failed = usage === null;
		} catch (err) {
			Sentry.captureException(err, { extra: { kind: targetKind, id: targetId } });
			failed = true;
		} finally {
			if (targetId === id) loading = false;
		}
	};

	$effect(() => {
		if (open && id) load(id, kind);
	});

	const openEntry = (entry: components['schemas']['UsageEntry']) => {
		open = false;
		goto(`/home?date=${entry.date}&entry=${entry.id}`);
	};

	const openRecipe = (recipeId: string) => {
		open = false;
		goto(`/recipes?edit=${recipeId}`);
	};

	const openSupplements = () => {
		open = false;
		goto('/supplements');
	};

	const isEmpty = $derived(
		usage !== null &&
			usage.totalEntries === 0 &&
			usage.recipes.length === 0 &&
			usage.supplements.length === 0
	);
</script>

<ResponsiveModal
	bind:open
	title={kind === 'recipe' ? m.usage_where_logged() : m.usage_where_used()}
	eyebrow={name}
>
	<div class="flex flex-col gap-6 pt-2 pb-2">
		{#if loading}
			<p class="type-label text-ink-secondary" role="status">{m.usage_loading()}</p>
		{:else if failed}
			<p class="type-label text-destructive" role="alert">{m.usage_load_failed()}</p>
		{:else if isEmpty}
			<p class="type-label text-ink-secondary">{m.usage_empty()}</p>
		{:else if usage}
			{#if usage.recipes.length > 0}
				<LedgerSection id="usage-recipes" title={m.food_package_recipes()} level={3}>
					{#snippet trailing()}
						<SectionCount value={usage?.recipes.length ?? 0} />
					{/snippet}
					{#each usage.recipes as recipe (recipe.id)}
						<LedgerRow
							label={recipe.name}
							value={recipe.isLastIngredient ? m.usage_last_ingredient() : undefined}
							valueTone="warning"
							labelSize="body"
							chevron
							onclick={() => openRecipe(recipe.id)}
						/>
					{/each}
				</LedgerSection>
			{/if}

			{#if usage.supplements.length > 0}
				<LedgerSection id="usage-supplements" title={m.nav_supplements()} level={3}>
					{#snippet trailing()}
						<SectionCount value={usage?.supplements.length ?? 0} />
					{/snippet}
					{#each usage.supplements as supplement (supplement.id)}
						<LedgerRow label={supplement.name} labelSize="body" chevron onclick={openSupplements} />
					{/each}
				</LedgerSection>
			{/if}

			{#if usage.totalEntries > 0}
				<LedgerSection id="usage-entries" title={m.ledger_foods_usage_entries()} level={3}>
					{#snippet trailing()}
						<SectionCount value={usage?.totalEntries ?? 0} />
					{/snippet}
					{#each usage.entries as entry (entry.id)}
						<LedgerRow
							label={dayLabel(entry.date)}
							suffix={mealLabel(entry.mealType)}
							labelSize="body"
							chevron
							onclick={() => openEntry(entry)}
						>
							{#snippet valueContent()}
								<span class="type-label text-ink-secondary"
									><MonoText text={m.usage_servings({ count: round2(entry.servings) })} /></span
								>
							{/snippet}
						</LedgerRow>
					{/each}
					{#if usage.totalEntries > usage.entries.length}
						<p class="type-label pt-2.5 text-ink-secondary">
							<MonoText
								text={m.usage_showing_newest({
									shown: usage.entries.length,
									total: usage.totalEntries
								})}
							/>
						</p>
					{/if}
				</LedgerSection>
			{/if}
		{/if}
	</div>
</ResponsiveModal>
