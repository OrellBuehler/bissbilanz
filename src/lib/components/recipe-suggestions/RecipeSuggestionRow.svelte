<script lang="ts">
	import Star from '@lucide/svelte/icons/star';
	import LedgerBar from '$lib/components/ledger/LedgerBar.svelte';
	import { macroLine } from '$lib/components/ledger/MacroLine.svelte';
	import { formatGrams, formatKcal } from '$lib/utils/number';
	import * as m from '$lib/paraglide/messages';

	type Props = {
		name: string;
		isFavorite?: boolean;
		servings: number;
		macros: { calories: number; protein: number; carbs: number; fat: number; fiber?: number };
		fit: number;
		/** Today's widget: name and macros only, no fit bar. */
		compact?: boolean;
		onTap: () => void;
	};

	let { name, isFavorite = false, servings, macros, fit, compact = false, onTap }: Props = $props();

	const servingsLabel = $derived(`${Math.round(servings * 100) / 100}×`);
	const withFiber = $derived(macros.fiber !== undefined);
	const spoken = $derived(
		[
			name,
			m.ledger_day_servings_count({ count: String(Math.round(servings * 100) / 100) }),
			`${formatKcal(macros.calories)} ${m.ledger_kcal()}`,
			`${m.macro_protein()} ${formatGrams(macros.protein)} g`,
			`${m.macro_carbs()} ${formatGrams(macros.carbs)} g`,
			`${m.macro_fat()} ${formatGrams(macros.fat)} g`,
			compact ? null : m.recipe_suggestions_fit({ percent: String(fit) })
		]
			.filter(Boolean)
			.join(', ')
	);
</script>

<!-- A suggestion as a ledger row: name with the portion, macros in mono, kcal, how well it fits. -->
<div class="border-b border-hairline">
	<button
		type="button"
		class="-mx-2 flex w-[calc(100%+1rem)] min-w-0 items-center gap-3 rounded-md px-2 py-2.5 text-left transition-colors hover:bg-raised {compact
			? 'min-h-15'
			: 'min-h-[4.5rem]'}"
		aria-label={spoken}
		onclick={onTap}
	>
		<span class="flex min-w-0 flex-1 flex-col gap-[5px]" aria-hidden="true">
			<span class="flex min-w-0 items-baseline gap-1.5">
				<span class="type-body truncate text-ink">{name}</span>
				<span class="type-label num shrink-0 text-ink-secondary">{servingsLabel}</span>
				{#if isFavorite}
					<Star
						class="size-3.5 shrink-0 self-center text-ink-secondary"
						fill="currentColor"
						strokeWidth={1.6}
					/>
				{/if}
			</span>
			<span class="type-meta truncate text-ink-secondary">{macroLine(macros, { withFiber })}</span>
			{#if !compact}
				<span class="flex items-center gap-3 pt-0.5">
					<LedgerBar value={fit / 100} fillClass="bg-ink" class="flex-1" />
					<span class="type-meta shrink-0 text-right whitespace-nowrap text-ink-secondary">
						{m.recipe_suggestions_fit({ percent: String(fit) })}
					</span>
				</span>
			{/if}
		</span>
		<span class="type-row-value-large shrink-0 self-start pt-0.5 text-ink" aria-hidden="true">
			{formatKcal(macros.calories)}
		</span>
	</button>
</div>
