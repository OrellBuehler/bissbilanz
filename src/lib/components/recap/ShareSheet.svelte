<script lang="ts">
	import * as Sentry from '@sentry/sveltekit';
	import { toast } from 'svelte-sonner';
	import * as m from '$lib/paraglide/messages';
	import LedgerSection from '$lib/components/ledger/LedgerSection.svelte';
	import SettingRow from '$lib/components/ledger/SettingRow.svelte';
	import { Button } from '$lib/components/ui/button/index.js';
	import { ResponsiveModal } from '$lib/components/ui/responsive-modal/index.js';
	import { Switch } from '$lib/components/ui/switch/index.js';
	import { cardItemSummary } from '$lib/recap/card';
	import { availableShareItems, type ShareItem } from '$lib/recap/share';
	import type { DesignKey } from '$lib/recap/designs';
	import type { Recap } from '$lib/recap/types';
	import CardImage from './CardImage.svelte';
	import DesignPicker from './DesignPicker.svelte';

	type Props = {
		open: boolean;
		recap: Recap;
		items: ShareItem[];
		design: DesignKey;
		unfinished: boolean;
		saveOnly: boolean;
		onshare: (image: Blob, name: string) => Promise<void>;
		ondesign: (design: DesignKey) => void;
	};
	let {
		open = $bindable(false),
		recap,
		items = $bindable(),
		design,
		unfinished,
		saveOnly,
		onshare,
		ondesign
	}: Props = $props();

	const available = $derived(availableShareItems(recap));
	let canvas = $state<HTMLCanvasElement>();
	let busy = $state(false);

	const toggle = (key: ShareItem, on: boolean) => {
		items = available.filter((item) => (item === key ? on : items.includes(item)));
	};

	async function share() {
		if (!canvas || busy) return;
		busy = true;
		try {
			const image = await new Promise<Blob | null>((resolve) =>
				canvas!.toBlob(resolve, 'image/png')
			);
			if (!image) throw new Error('The share card could not be encoded');
			await onshare(image, `bissbilanz-${recap.year}.png`);
		} catch (error) {
			if (error instanceof DOMException && error.name === 'AbortError') return;
			Sentry.captureException(error);
			toast.error(m.recap_share_failed());
		} finally {
			busy = false;
		}
	}
</script>

<ResponsiveModal bind:open title={m.recap_share_title()} description={m.recap_share_note()}>
	<div class="grid gap-6 pb-2 md:grid-cols-[minmax(0,14rem)_minmax(0,1fr)]">
		<div class="grid content-start gap-4">
			<div role="img" aria-label={m.recap_share_preview()} class="flex items-start justify-center">
				<CardImage
					bind:canvas
					{recap}
					{items}
					{design}
					open={unfinished}
					background
					class="h-[38dvh] rounded-xl md:h-auto md:w-full"
				/>
			</div>
			<DesignPicker {recap} {items} {design} open={unfinished} onselect={ondesign} />
		</div>
		<LedgerSection title={m.recap_share_items()}>
			{#each available as key (key)}
				{@const summary = cardItemSummary(recap, key)}
				<SettingRow label={summary.label} description={summary.value} labelFor="recap-item-{key}">
					{#snippet control()}
						<Switch
							id="recap-item-{key}"
							checked={items.includes(key)}
							onCheckedChange={(on) => toggle(key, on)}
						/>
					{/snippet}
				</SettingRow>
			{/each}
		</LedgerSection>
	</div>
	{#snippet footer()}
		<Button class="w-full" disabled={items.length === 0 || busy} onclick={share}>
			{items.length === 0
				? m.recap_share_empty()
				: saveOnly
					? m.recap_share_save()
					: m.recap_share_image()}
		</Button>
	{/snippet}
</ResponsiveModal>
