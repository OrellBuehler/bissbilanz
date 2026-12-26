<script lang="ts">
	import NumberInput from '$lib/components/shared/NumberInput.svelte';
	import { cn } from '$lib/utils';
	import type { Snippet } from 'svelte';

	type Props = {
		/** The control's id, so the label names it. */
		id: string;
		label: string;
		/** Set after the label in the secondary colour: "g", "kcal", "mg". */
		unit?: string;
		/** A 13 secondary line under the label ("1.2 × 50 g"). */
		hint?: string;
		/** The number, when the row holds the standard mono number field. */
		value?: number | null;
		placeholder?: string;
		/** Replaces the number field with another control (text input, select). */
		control?: Snippet;
		/** Content after the field, e.g. a unit picker. */
		after?: Snippet;
		divider?: boolean;
		disabled?: boolean;
		invalid?: boolean;
		/** "text" for a number that may be negative: decimal keypads have no minus. */
		inputmode?: 'decimal' | 'text';
		describedBy?: string;
		class?: string;
		inputClass?: string;
	};

	let {
		id,
		label,
		unit,
		hint,
		value = $bindable(null),
		placeholder,
		control,
		after,
		divider = true,
		disabled = false,
		invalid = false,
		inputmode = 'decimal',
		describedBy,
		class: className,
		inputClass
	}: Props = $props();
</script>

<!--
	A Ledger form row: the label (and its unit) on the left, a compact field on
	the right, a hairline below. Every number field of a form is one of these.
-->
<div
	class={cn(
		'flex min-h-14 min-w-0 items-center justify-between gap-3 py-1.5',
		divider && 'border-b border-hairline',
		className
	)}
>
	<div class="flex min-w-0 flex-col gap-[3px]">
		<label
			for={id}
			class={cn('type-body-dense min-w-0 break-words', disabled ? 'text-ink-tertiary' : 'text-ink')}
			>{label}{#if unit}<span class="type-label ml-1 text-ink-secondary">{unit}</span>{/if}</label
		>
		{#if hint}
			<span class="type-meta text-ink-secondary">{hint}</span>
		{/if}
	</div>
	<div class="flex shrink-0 items-center gap-2">
		{#if control}
			{@render control()}
		{:else}
			<NumberInput
				{id}
				bind:value
				{placeholder}
				{disabled}
				{inputmode}
				aria-invalid={invalid || undefined}
				aria-describedby={describedBy}
				class={cn('h-10 w-28 px-3 text-right text-[0.9375rem]', inputClass)}
			/>
		{/if}
		{@render after?.()}
	</div>
</div>
