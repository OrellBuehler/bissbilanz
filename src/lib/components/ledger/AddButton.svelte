<script lang="ts">
	import Plus from '@lucide/svelte/icons/plus';
	import LoaderCircle from '@lucide/svelte/icons/loader-circle';
	import { cn } from '$lib/utils';
	import type { HTMLButtonAttributes } from 'svelte/elements';

	type Props = Omit<HTMLButtonAttributes, 'children'> & {
		/** e.g. "Add Chicken breast". */
		label: string;
		busy?: boolean;
	};

	let { label, busy = false, class: className, disabled, ...rest }: Props = $props();
</script>

<!-- The accent "+" that adds directly (one serving in Log food). 44x44 target. -->
<button
	type="button"
	class={cn(
		'inline-flex size-11 shrink-0 items-center justify-center rounded-lg text-ledger-accent transition-colors hover:bg-raised disabled:text-ink-tertiary',
		className
	)}
	aria-label={label}
	title={label}
	disabled={disabled || busy}
	{...rest}
>
	{#if busy}
		<LoaderCircle class="size-5 animate-spin" />
	{:else}
		<Plus class="size-[22px]" strokeWidth={2.2} />
	{/if}
</button>
