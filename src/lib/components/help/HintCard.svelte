<script lang="ts">
	import X from '@lucide/svelte/icons/x';
	import { dismiss } from '$lib/stores/hints.svelte';
	import * as m from '$lib/paraglide/messages';

	type Props = {
		/** Stable id used for dismissal persistence — usually the help guide slug. */
		id: string;
		title: string;
		text: string;
		/** Guide path, e.g. `/help/getting-started`. */
		href: string;
		linkLabel?: string;
		/** In place of remembering `id` as dismissed. */
		onDismiss?: () => void;
	};

	let {
		id,
		title,
		text,
		href,
		linkLabel = m.hint_learn_more(),
		onDismiss = () => dismiss(id)
	}: Props = $props();
</script>

<!-- A tip is a raised block (the one filled surface in Ledger), dismissible. -->
<aside
	class="relative flex flex-col gap-1 rounded-xl bg-raised py-3.5 pr-12 pl-4"
	aria-label={title}
>
	<p class="text-[0.9375rem] font-semibold text-ink">{title}</p>
	<p class="type-label text-ink-secondary">
		{text}
		<a {href} class="font-medium text-ledger-accent hover:underline">{linkLabel}</a>
	</p>
	<button
		type="button"
		class="absolute top-1 right-1 flex size-11 items-center justify-center rounded-lg text-ink-secondary hover:text-ink"
		aria-label={m.hint_dismiss()}
		onclick={onDismiss}
	>
		<X class="size-4" />
	</button>
</aside>
