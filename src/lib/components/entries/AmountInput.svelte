<script lang="ts">
	import NumberInput from '$lib/components/shared/NumberInput.svelte';
	import { Label } from '$lib/components/ui/label/index.js';
	import { formatGrams } from '$lib/utils/number';
	import * as m from '$lib/paraglide/messages';

	const inputId = $props.id();

	type Props = {
		servings: number;
		servingSize?: number | null;
		servingUnit?: string | null;
		estimated?: boolean;
		onServingsChange: (servings: number) => void;
	};

	let { servings, servingSize, servingUnit, estimated = false, onServingsChange }: Props = $props();

	const hasServingSize = $derived(!!servingSize && !!servingUnit);
	// An estimate only previews the amount: typing grams against it would log the wrong servings.
	const editable = $derived(hasServingSize && !estimated);

	const round1 = (v: number) => Math.round(v * 10) / 10;
	const amount = $derived(
		servingSize
			? estimated
				? Math.round(servings * servingSize)
				: round1(servings * servingSize)
			: 0
	);

	// Local mirror of the amount so a half-typed value is not forced back while typing;
	// only a valid amount (> 0) goes up as servings.
	let draft = $state<number | null>(null);
	$effect(() => {
		draft = amount;
	});

	const handleAmountChange = (val: number | null) => {
		draft = val;
		if (val != null && val > 0 && servingSize) {
			onServingsChange(Math.round((val / servingSize) * 1000) / 1000);
		}
	};

	const servingsText = $derived(String(Math.round(servings * 100) / 100));
</script>

<!-- The entry's amount as a ledger row: "1.2 × 50 g" and the amount itself, editable in its unit. -->
{#if hasServingSize && servingSize && servingUnit}
	<div class="flex min-h-14 min-w-0 items-center gap-3 border-b border-hairline py-2">
		<span class="flex min-w-0 flex-1 flex-col gap-[3px]">
			{#if editable}
				<Label for={inputId} class="type-body text-base leading-[1.4] font-normal text-ink"
					>{m.amount_mode_unit()}</Label
				>
			{:else}
				<span class="type-body text-ink">{m.amount_mode_unit()}</span>
			{/if}
			<span class="type-meta text-ink-secondary">
				{servingsText} × {formatGrams(servingSize)}
				{servingUnit}
			</span>
			{#if estimated}
				<span class="type-label text-ink-secondary">{m.amount_estimated_hint()}</span>
			{/if}
		</span>
		{#if editable}
			<div class="relative w-32 shrink-0">
				<NumberInput
					id={inputId}
					bind:value={() => draft, handleAmountChange}
					class="h-10 pr-10 text-right font-mono"
				/>
				<span
					class="type-label pointer-events-none absolute top-1/2 right-3 -translate-y-1/2 text-ink-secondary"
					aria-hidden="true">{servingUnit}</span
				>
			</div>
		{:else}
			<span class="type-row-value shrink-0 text-ink-secondary">≈ {amount} {servingUnit}</span>
		{/if}
	</div>
{/if}
