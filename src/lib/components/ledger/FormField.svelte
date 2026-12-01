<script lang="ts">
	import { cn } from '$lib/utils';
	import type { Snippet } from 'svelte';

	type Props = {
		/** The id of the control, so the label names it. */
		id: string;
		label: string;
		/** A 13 secondary line under the field. */
		hint?: string;
		class?: string;
		children: Snippet;
	};

	let { id, label, hint, class: className, children }: Props = $props();
</script>

<!-- A text field of a Ledger form: a 13/500 label above the outlined field. -->
<div class={cn('grid min-w-0 gap-2', className)}>
	<label for={id} class="type-label font-medium text-ink">{label}</label>
	{@render children()}
	{#if hint}
		<p class="type-label text-ink-secondary">{hint}</p>
	{/if}
</div>
