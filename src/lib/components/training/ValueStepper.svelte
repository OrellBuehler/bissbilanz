<script lang="ts">
	import Minus from '@lucide/svelte/icons/minus';
	import Plus from '@lucide/svelte/icons/plus';
	import { typedNumber } from '$lib/training/typed-number';
	import { formatNumber, parseDecimalInput } from '$lib/utils/number';

	type Props = {
		label: string;
		unit?: string;
		hint?: string;
		/** null shows an empty field. */
		value: number | null;
		step: number;
		/** Extra weight on a bodyweight exercise may be negative (assistance). */
		signed?: boolean;
		onStep: (delta: number) => void;
		onType: (value: number | null) => void;
		input?: HTMLInputElement | null;
		invalid?: boolean;
	};

	let {
		label,
		unit,
		hint,
		value,
		step,
		signed = false,
		onStep,
		onType,
		input = $bindable(null),
		invalid = false
	}: Props = $props();

	const id = $props.id();
	let typed = $state<string | null>(null);

	const type = (text: string) => {
		typed = text;
		const parsed = parseDecimalInput(text.replace('−', '-'));
		if (text.trim() === '') onType(null);
		else if (Number.isFinite(parsed) && (signed || parsed >= 0))
			onType(typedNumber(parsed, { signed }));
	};

	const buttonClass =
		'flex size-13 shrink-0 items-center justify-center rounded-xl border-[1.5px] border-ink text-ink transition-colors hover:bg-raised disabled:border-hairline disabled:text-ink-tertiary disabled:hover:bg-transparent';
</script>

<!-- One figure of a set: minus, the number set large (tap to type), plus. -->
<div class="flex flex-col gap-1.5 border-b border-hairline pt-3 pb-3.5">
	<div class="flex items-baseline justify-between gap-3">
		<label for={id} class="type-label text-ink-secondary">{label}</label>
		{#if hint}<span class={['type-label', invalid ? 'text-destructive' : 'text-ink-secondary']}
				>{hint}</span
			>{/if}
	</div>
	<div class="flex items-center gap-3" role="group" aria-label={label}>
		<button
			type="button"
			class={buttonClass}
			aria-label="{label} −"
			disabled={!signed && (value === null || value <= 0)}
			onclick={() => onStep(-step)}
		>
			<Minus class="size-6" strokeWidth={2} />
		</button>
		<div class="flex min-w-0 flex-1 items-baseline justify-center gap-1.5">
			<input
				bind:this={input}
				{id}
				type="text"
				inputmode={signed ? 'text' : 'decimal'}
				autocomplete="off"
				class="type-figure w-[4.2ch] min-w-0 rounded-md bg-transparent text-center text-ink placeholder:text-ink-tertiary"
				placeholder="–"
				aria-invalid={invalid || undefined}
				value={typed ?? (value === null ? '' : formatNumber(value))}
				oninput={(e) => type(e.currentTarget.value)}
				onfocus={(e) => e.currentTarget.select()}
				onblur={() => (typed = null)}
				onkeydown={(e) => {
					if (e.key === 'Enter') e.currentTarget.blur();
				}}
			/>
			{#if unit}<span class="type-label text-ink-secondary">{unit}</span>{/if}
		</div>
		<button type="button" class={buttonClass} aria-label="{label} +" onclick={() => onStep(step)}>
			<Plus class="size-6" strokeWidth={2} />
		</button>
	</div>
</div>
