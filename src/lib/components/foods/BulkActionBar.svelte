<script lang="ts">
	import { Button } from '$lib/components/ui/button/index.js';
	import BottomActionBar from '$lib/components/ledger/BottomActionBar.svelte';
	import NumText from '$lib/components/ledger/NumText.svelte';
	import Heart from '@lucide/svelte/icons/heart';
	import HeartOff from '@lucide/svelte/icons/heart-off';
	import Tag from '@lucide/svelte/icons/tag';
	import Share2 from '@lucide/svelte/icons/share-2';
	import Trash2 from '@lucide/svelte/icons/trash-2';
	import * as m from '$lib/paraglide/messages';

	type Props = {
		count: number;
		busy?: boolean;
		onFavorite: (favorite: boolean) => void;
		onLabels: () => void;
		onExport?: () => void;
		onDelete: () => void;
		class?: string;
	};

	let {
		count,
		busy = false,
		onFavorite,
		onLabels,
		onExport,
		onDelete,
		class: className
	}: Props = $props();

	const disabled = $derived(busy || count === 0);
	// Icon-only on a phone, icon and word from sm up.
	const actionClass = 'w-11 px-0 sm:w-auto sm:px-3';
</script>

<!--
	The selection's actions in a Ledger bottom bar: the count on the left, the
	actions on the right. On a phone the tab bar steps aside while it is shown.
-->
<BottomActionBar class={className}>
	<p class="type-label mr-auto min-w-0 text-ink" aria-live="polite">
		<NumText format={(value) => m.foods_selected_count({ count: value })} value={count} />
	</p>
	<div class="-mr-2 flex shrink-0 items-center gap-1 sm:mr-0 sm:gap-2">
		<Button
			variant="ghost"
			class={actionClass}
			{disabled}
			aria-label={m.foods_bulk_favorite()}
			title={m.foods_bulk_favorite()}
			onclick={() => onFavorite(true)}
		>
			<Heart class="size-5" /><span class="hidden sm:inline">{m.foods_bulk_favorite()}</span>
		</Button>
		<Button
			variant="ghost"
			class={actionClass}
			{disabled}
			aria-label={m.foods_bulk_unfavorite()}
			title={m.foods_bulk_unfavorite()}
			onclick={() => onFavorite(false)}
		>
			<HeartOff class="size-5" /><span class="hidden sm:inline">{m.foods_bulk_unfavorite()}</span>
		</Button>
		<Button
			variant="ghost"
			class={actionClass}
			{disabled}
			aria-label={m.foods_bulk_labels()}
			title={m.foods_bulk_labels()}
			onclick={onLabels}
		>
			<Tag class="size-5" /><span class="hidden sm:inline">{m.foods_bulk_labels()}</span>
		</Button>
		{#if onExport}
			<Button
				variant="ghost"
				class={actionClass}
				{disabled}
				aria-label={m.food_package_share()}
				title={m.food_package_share()}
				onclick={onExport}
			>
				<Share2 class="size-5" /><span class="hidden sm:inline">{m.food_package_share()}</span>
			</Button>
		{/if}
		<Button
			variant="destructive"
			class={actionClass}
			{disabled}
			aria-label={m.foods_delete()}
			title={m.foods_delete()}
			onclick={onDelete}
		>
			<Trash2 class="size-5" /><span class="hidden sm:inline">{m.foods_delete()}</span>
		</Button>
	</div>
</BottomActionBar>
