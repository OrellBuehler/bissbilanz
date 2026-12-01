<script lang="ts">
	import { Label } from '$lib/components/ui/label/index.js';
	import NumberInput from '$lib/components/shared/NumberInput.svelte';
	import { cn } from '$lib/utils';
	import type { Snippet } from 'svelte';

	type Props = {
		id: string;
		label: string;
		/** Set after the label in the secondary colour: "g", "kcal", "mg". */
		unit?: string;
		value: number | null;
		/** Content after the field, e.g. a unit picker. */
		after?: Snippet;
		divider?: boolean;
		disabled?: boolean;
		class?: string;
		inputClass?: string;
	};

	let {
		id,
		label,
		unit,
		value = $bindable(null),
		after,
		divider = true,
		disabled = false,
		class: className,
		inputClass
	}: Props = $props();
</script>

<!--
	A Ledger form row: the label on the left, a compact mono field on the right,
	a hairline below. Used for every number in the food form.
-->
<div
	class={cn(
		'flex min-h-14 min-w-0 items-center justify-between gap-3 py-1.5',
		divider && 'border-b border-hairline',
		className
	)}
>
	<Label for={id} class="type-body-dense min-w-0 font-normal leading-snug text-ink">
		<span class="break-words"
			>{label}{#if unit}<span class="type-label ml-1 text-ink-secondary">{unit}</span>{/if}</span
		>
	</Label>
	<div class="flex shrink-0 items-center gap-2">
		<NumberInput
			{id}
			bind:value
			{disabled}
			class={cn('h-10 w-28 px-3 text-right text-[0.9375rem]', inputClass)}
		/>
		{@render after?.()}
	</div>
</div>
