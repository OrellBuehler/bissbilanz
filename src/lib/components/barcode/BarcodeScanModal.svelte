<script lang="ts">
	import BarcodeScanner from './BarcodeScanner.svelte';
	import { ResponsiveModal } from '$lib/components/ui/responsive-modal/index.js';
	import * as m from '$lib/paraglide/messages';

	type Props = {
		open?: boolean;
		onClose: () => void;
		onBarcode: (barcode: string) => void;
		onClosed?: () => void;
	};

	let { open = $bindable(false), onClose, onBarcode, onClosed }: Props = $props();

	let error = $state('');

	let wasOpen = $state(false);
	$effect(() => {
		if (wasOpen && !open) {
			onClose();
		}
		wasOpen = open;
	});

	const handleScan = (barcode: string) => {
		onBarcode(barcode);
		open = false;
	};

	const handleError = (err: string) => {
		error = err;
	};
</script>

<ResponsiveModal
	bind:open
	title={m.barcode_title()}
	openFull
	onAnimationEnd={(isOpen) => {
		if (!isOpen) onClosed?.();
	}}
>
	{#if error}
		<div class="mb-4 flex flex-col gap-1 border-b border-hairline pb-4" role="alert">
			<p class="type-body-dense font-semibold text-destructive">{m.barcode_error()}</p>
			<p class="type-label text-ink-secondary">{error}</p>
		</div>
	{/if}
	<BarcodeScanner onScan={handleScan} onError={handleError} />
</ResponsiveModal>
