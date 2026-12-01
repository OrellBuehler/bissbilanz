<script lang="ts">
	import { cn } from '$lib/utils';
	import TriangleAlert from '@lucide/svelte/icons/triangle-alert';
	import Info from '@lucide/svelte/icons/info';
	import * as m from '$lib/paraglide/messages';
	import ResolutionToggle from './ResolutionToggle.svelte';
	import type { PackageAction, RecipeConflict } from './foodPackage';

	type Props = {
		conflict: RecipeConflict;
		value: PackageAction;
		onChange: (action: PackageAction) => void;
	};

	let { conflict, value, onChange }: Props = $props();
</script>

{#snippet side(title: string, item: RecipeConflict['incoming'])}
	<div class="flex min-w-0 flex-col gap-1">
		<p class="type-eyebrow text-ink-secondary">{title}</p>
		<p class="type-body truncate font-semibold text-ink">{item.name}</p>
		<p class="type-label text-ink-secondary">
			{m.food_package_ingredients({ count: item.ingredients.length })}
		</p>
		<p class="type-label line-clamp-2 text-ink-secondary">{item.ingredients.join(', ')}</p>
	</div>
{/snippet}

<!-- One recipe conflict as a Ledger group: both sides, the choice, notes. -->
<article class="flex flex-col gap-3.5 border-b border-hairline py-4">
	<div class="grid gap-x-6 gap-y-3 sm:grid-cols-2">
		{@render side(m.food_package_incoming(), conflict.incoming)}
		{@render side(m.food_package_existing(), conflict.existing)}
	</div>
	<ResolutionToggle {value} allowed={conflict.allowed} {onChange} label={conflict.incoming.name} />
	{#if conflict.notes.includes('replace_changes_history')}
		<p
			class={cn(
				'type-label flex items-start gap-1.5',
				value === 'replace' ? 'font-medium text-warning' : 'text-ink-secondary'
			)}
		>
			<TriangleAlert class="mt-px size-3.5 shrink-0" />
			{m.food_package_note_recipe_history({ entries: conflict.existing.entryCount })}
		</p>
	{/if}
	{#if conflict.notes.includes('shared_target')}
		<p class="type-label flex items-start gap-1.5 text-ink-secondary">
			<Info class="mt-px size-3.5 shrink-0" />
			{m.food_package_note_shared_target()}
		</p>
	{/if}
</article>
