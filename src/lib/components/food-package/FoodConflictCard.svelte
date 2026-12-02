<script lang="ts">
	import Info from '@lucide/svelte/icons/info';
	import TriangleAlert from '@lucide/svelte/icons/triangle-alert';
	import { cn } from '$lib/utils';
	import * as m from '$lib/paraglide/messages';
	import ResolutionToggle from './ResolutionToggle.svelte';
	import type { FoodConflict, PackageAction } from './foodPackage';
	import { formatNumber } from '$lib/utils/number';

	type Props = {
		conflict: FoodConflict;
		value: PackageAction;
		onChange: (action: PackageAction) => void;
	};

	let { conflict, value, onChange }: Props = $props();

	const reasonLabel = $derived(
		conflict.reason === 'barcode'
			? m.food_package_reason_barcode()
			: conflict.reason === 'name_brand'
				? m.food_package_reason_name()
				: m.food_package_reason_barcode_and_name()
	);

	const macros = ['calories', 'protein', 'carbs', 'fat', 'fiber'] as const;
	const differs = (key: (typeof macros)[number]) =>
		conflict.incoming[key] !== conflict.existing[key];
	const servingDiffers = $derived(
		conflict.incoming.servingSize !== conflict.existing.servingSize ||
			conflict.incoming.servingUnit !== conflict.existing.servingUnit
	);
	const macroLabel = (key: (typeof macros)[number]) =>
		key === 'calories' ? 'kcal' : key === 'fiber' ? 'Fi' : key[0].toUpperCase();
	// "402 kcal", "P 27": the calorie unit follows the number, the macro letters lead.
	const macroText = (key: (typeof macros)[number], value: number) =>
		key === 'calories'
			? `${formatNumber(value)} kcal`
			: `${macroLabel(key)} ${formatNumber(value)}`;

	const notes = $derived(
		conflict.notes
			.map((note) => {
				switch (note) {
					case 'replace_changes_history':
						return {
							warn: value === 'replace',
							text: m.food_package_note_history({
								entries: conflict.existing.entryCount,
								recipes: conflict.existing.recipeCount
							})
						};
					case 'replace_unit_blocked':
						return { warn: false, text: m.food_package_note_unit_blocked() };
					case 'barcode_dropped_on_keep_both':
						return value === 'keep_both'
							? { warn: false, text: m.food_package_note_barcode_dropped() }
							: null;
					case 'skip_may_copy_for_recipe':
						return value === 'skip' ? { warn: false, text: m.food_package_note_skip_copy() } : null;
					case 'shared_target':
						return { warn: false, text: m.food_package_note_shared_target() };
				}
			})
			.filter((note) => note !== null)
	);
</script>

{#snippet side(title: string, item: FoodConflict['incoming'], highlight: boolean)}
	<div class="flex min-w-0 flex-col gap-1">
		<p class="type-eyebrow text-ink-secondary">{title}</p>
		<p class="type-body truncate font-semibold text-ink">{item.name}</p>
		{#if item.brand}<p class="type-label truncate text-ink-secondary">{item.brand}</p>{/if}
		<p class="type-meta flex flex-wrap gap-x-2 gap-y-0.5 text-ink-secondary">
			<span class={cn(highlight && servingDiffers && 'font-semibold text-ink')}
				>{formatNumber(item.servingSize)} {item.servingUnit.replace('_', ' ')}</span
			>
			{#each macros as key (key)}
				<span class={cn(highlight && differs(key) && 'font-semibold text-ink')}
					>{macroText(key, item[key])}</span
				>
			{/each}
		</p>
		{#if item.barcode}
			<p class="type-meta truncate text-ink-secondary">{item.barcode}</p>
		{/if}
		{#if item.labels.length > 0}
			<p class="type-label truncate text-ink-secondary">{item.labels.join(', ')}</p>
		{/if}
	</div>
{/snippet}

<!-- One conflict as a Ledger group: why it matched, both sides, the choice, notes. -->
<article class="flex flex-col gap-3.5 border-b border-hairline py-4">
	<p class="type-label min-w-0">
		<span class="font-semibold text-ink">{reasonLabel}</span>
		{#if conflict.alsoMatches.length > 0}
			<span class="text-ink-secondary">
				· {m.food_package_also_matches({
					names: conflict.alsoMatches.map((match) => match.name).join(', ')
				})}
			</span>
		{/if}
	</p>
	<div class="grid gap-x-6 gap-y-3 sm:grid-cols-2">
		{@render side(m.food_package_incoming(), conflict.incoming, true)}
		{@render side(m.food_package_existing(), conflict.existing, false)}
	</div>
	<ResolutionToggle {value} allowed={conflict.allowed} {onChange} label={conflict.incoming.name} />
	{#each notes as note (note.text)}
		<p
			class={cn(
				'type-label flex items-start gap-1.5',
				note.warn ? 'font-medium text-warning' : 'text-ink-secondary'
			)}
		>
			{#if note.warn}
				<TriangleAlert class="mt-px size-3.5 shrink-0" />
			{:else}
				<Info class="mt-px size-3.5 shrink-0" />
			{/if}
			{note.text}
		</p>
	{/each}
</article>
