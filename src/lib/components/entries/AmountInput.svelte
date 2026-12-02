<script lang="ts">
	import FieldRow from '$lib/components/ledger/FieldRow.svelte';
	import LedgerRow from '$lib/components/ledger/LedgerRow.svelte';
	import { formatGrams, formatNumber, formatServings } from '$lib/utils/number';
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

	const servingsText = $derived(formatServings(servings));
	const hint = $derived(
		servingSize ? `${servingsText} × ${formatGrams(servingSize)} ${servingUnit}` : undefined
	);
</script>

<!-- The entry's amount as a form row: "1.2 × 50 g" under the label, the amount editable in its unit. -->
{#if hasServingSize && servingSize && servingUnit}
	{#if editable}
		<FieldRow
			id={inputId}
			label={m.amount_mode_unit()}
			unit={servingUnit}
			{hint}
			bind:value={() => draft, handleAmountChange}
		/>
	{:else}
		<LedgerRow
			label={m.amount_mode_unit()}
			meta={hint}
			caption={estimated ? m.amount_estimated_hint() : undefined}
			value="≈ {formatNumber(amount)} {servingUnit}"
			labelSize="body"
			wrap
			class="min-h-14"
		/>
	{/if}
{/if}
