<script lang="ts">
	import { ALL_NUTRIENT_KEYS, NUTRIENT_BY_KEY } from '$lib/nutrients';
	import { nutrientName } from '$lib/nutrients-i18n';
	import { formatGrams } from '$lib/utils/number';

	type Props = {
		nutrients: Record<string, number | null | undefined>;
	};

	let { nutrients }: Props = $props();

	const rows = $derived(
		ALL_NUTRIENT_KEYS.map((key) => ({ key, value: nutrients[key] }))
			.filter((row): row is { key: string; value: number } => typeof row.value === 'number')
			.map((row) => {
				const def = NUTRIENT_BY_KEY.get(row.key);
				return {
					key: row.key,
					label: def ? nutrientName(def) : row.key,
					value: row.value,
					unit: def?.unit ?? 'g'
				};
			})
	);
</script>

<!-- Dense ledger rows, two columns from sm up: name left, mono amount right. -->
{#if rows.length > 0}
	<ul class="grid gap-x-8 sm:grid-cols-2">
		{#each rows as row (row.key)}
			<li class="flex min-h-9 items-center justify-between gap-3 border-b border-hairline">
				<span class="type-body-dense min-w-0 truncate text-ink">{row.label}</span>
				<span class="type-row-value shrink-0 text-ink-secondary"
					>{formatGrams(row.value)} {row.unit}</span
				>
			</li>
		{/each}
	</ul>
{/if}
