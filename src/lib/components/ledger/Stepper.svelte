<script lang="ts">
	import Minus from '@lucide/svelte/icons/minus';
	import Plus from '@lucide/svelte/icons/plus';
	import { cn } from '$lib/utils';
	import { formatServings, parseDecimalInput } from '$lib/utils/number';

	type Props = {
		value: number;
		onChange: (value: number) => void;
		step?: number;
		min?: number;
		max?: number;
		/** Formats the value for display ("1.5", "150"). */
		format?: (value: number) => string;
		/** Turns typed text back into a value when `format` shows another unit (grams for servings). */
		parse?: (text: string) => number;
		/** Mono suffix after the value (" ×", " g"). */
		suffix?: string;
		/** What the value is, e.g. "Servings"; names the field and the buttons. */
		label: string;
		decrementLabel?: string;
		incrementLabel?: string;
		/** 44 inline, 52 in a bottom action bar. */
		size?: 44 | 52;
		/** Lets the value be typed. */
		editable?: boolean;
		/** Spoken value, e.g. "1.5 servings, 225 grams". */
		valueText?: string;
		class?: string;
	};

	let {
		value,
		onChange,
		step = 0.5,
		min = 0,
		max = 9999,
		format = formatServings,
		parse = (text: string) => parseDecimalInput(text),
		suffix = '',
		label,
		decrementLabel,
		incrementLabel,
		size = 44,
		editable = true,
		valueText,
		class: className
	}: Props = $props();

	let draft = $state<string | null>(null);

	const clamp = (v: number) => Math.min(max, Math.max(min, v));
	// Snap to the step grid so 1.3 + 0.5 lands on 1.5, not 1.8.
	const stepBy = (direction: 1 | -1) => {
		const snapped =
			direction > 0
				? Math.floor(value / step + 1e-9) * step + step
				: Math.ceil(value / step - 1e-9) * step - step;
		const next = clamp(Math.round(snapped * 1000) / 1000);
		if (next !== value) onChange(next);
	};

	// A typed amount applies as it is typed, not on blur: the log or save button beside the
	// stepper can be tapped while the field still has focus (iOS keeps it).
	const apply = (text: string) => {
		const parsed = parse(text);
		if (!Number.isFinite(parsed) || parsed <= 0) return;
		const next = clamp(parsed);
		if (next !== value) onChange(next);
	};

	const type = (text: string) => {
		draft = text;
		apply(text);
	};

	const commit = () => {
		if (draft === null) return;
		apply(draft);
		draft = null;
	};

	const heightClass = $derived(size === 52 ? 'h-13 rounded-xl' : 'h-11 rounded-[10px]');
	const buttonClass = $derived(
		cn(
			'flex w-11 shrink-0 items-center justify-center self-stretch text-ink transition-colors hover:bg-raised disabled:text-ink-tertiary disabled:hover:bg-transparent',
			'focus-visible:-outline-offset-4'
		)
	);
</script>

<div
	class={cn(
		'inline-flex shrink-0 items-center overflow-hidden border-[1.5px] border-ink bg-ground has-[input:focus-visible]:outline-2 has-[input:focus-visible]:outline-offset-2 has-[input:focus-visible]:outline-ring',
		heightClass,
		className
	)}
	role="group"
	aria-label={label}
>
	<button
		type="button"
		class={buttonClass}
		aria-label={decrementLabel ?? `${label} −`}
		disabled={value - step < min - 1e-9}
		onclick={() => stepBy(-1)}
	>
		<Minus class="size-5" strokeWidth={2} />
	</button>
	<div
		class="flex min-w-16 items-center justify-center px-1 font-mono text-[0.9375rem] font-medium"
	>
		{#if editable}
			<input
				type="text"
				inputmode="decimal"
				class="w-[5ch] min-w-0 bg-transparent text-right text-ink outline-none focus-visible:outline-none"
				aria-label={valueText ? `${label}, ${valueText}` : label}
				value={draft ?? format(value)}
				oninput={(e) => type((e.currentTarget as HTMLInputElement).value)}
				onblur={commit}
				onkeydown={(e) => {
					if (e.key === 'Enter') {
						e.preventDefault();
						commit();
					}
				}}
				onfocus={(e) => (e.currentTarget as HTMLInputElement).select()}
			/>{#if suffix}<span class="whitespace-pre text-ink" aria-hidden="true">{suffix}</span>{/if}
		{:else}
			<output aria-live="polite" aria-label={valueText}
				>{format(value)}{#if suffix}<span class="whitespace-pre">{suffix}</span>{/if}</output
			>
		{/if}
	</div>
	<button
		type="button"
		class={buttonClass}
		aria-label={incrementLabel ?? `${label} +`}
		disabled={value + step > max + 1e-9}
		onclick={() => stepBy(1)}
	>
		<Plus class="size-5" strokeWidth={2} />
	</button>
</div>
