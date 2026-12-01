<script lang="ts">
	import { cn } from '$lib/utils';
	import * as m from '$lib/paraglide/messages';
	import type { PackageAction } from './foodPackage';

	type Props = {
		value: PackageAction | null;
		allowed?: PackageAction[];
		onChange: (action: PackageAction) => void;
		size?: 'sm' | 'default';
		/** Spoken name of the group, e.g. the item it decides about. */
		label?: string;
	};

	let {
		value,
		allowed = ['skip', 'replace', 'keep_both'],
		onChange,
		size = 'sm',
		label
	}: Props = $props();

	const options = [
		{ action: 'skip', label: m.food_package_skip, hint: m.food_package_skip_hint },
		{ action: 'replace', label: m.food_package_replace, hint: m.food_package_replace_hint },
		{ action: 'keep_both', label: m.food_package_keep_both, hint: m.food_package_keep_both_hint }
	] as const;

	let buttons: HTMLButtonElement[] = $state([]);

	const onKeydown = (event: KeyboardEvent, index: number) => {
		const step =
			event.key === 'ArrowRight' || event.key === 'ArrowDown'
				? 1
				: event.key === 'ArrowLeft' || event.key === 'ArrowUp'
					? -1
					: 0;
		if (!step) return;
		event.preventDefault();
		for (let i = 1; i <= options.length; i++) {
			const next = (index + step * i + options.length) % options.length;
			if (allowed.includes(options[next].action)) {
				buttons[next]?.focus();
				onChange(options[next].action);
				return;
			}
		}
	};
</script>

<!--
	Skip / Replace / Keep both as a Ledger segmented control: a 1.5 ink outline,
	the chosen action solid ink. A "mixed" state (null) selects nothing.
-->
<div
	role="radiogroup"
	aria-label={label ?? m.food_package_apply_all()}
	class={cn(
		'flex w-full overflow-hidden rounded-[10px] border-[1.5px] border-ink text-[0.8125rem]',
		size === 'sm' ? 'h-9' : 'h-11'
	)}
>
	{#each options as option, i (option.action)}
		{@const selected = value === option.action}
		{@const enabled = allowed.includes(option.action)}
		<button
			bind:this={buttons[i]}
			type="button"
			role="radio"
			aria-checked={selected}
			disabled={!enabled}
			title={option.hint()}
			tabindex={selected || (value === null && i === 0) ? 0 : -1}
			class={cn(
				'flex min-w-0 flex-1 items-center justify-center px-2 transition-colors focus-visible:-outline-offset-4',
				selected
					? 'bg-ink font-semibold text-on-ink'
					: 'text-ink hover:bg-raised disabled:text-ink-tertiary disabled:hover:bg-transparent'
			)}
			onclick={() => onChange(option.action)}
			onkeydown={(event) => onKeydown(event, i)}
		>
			<span class="truncate">{option.label()}</span>
		</button>
	{/each}
</div>
