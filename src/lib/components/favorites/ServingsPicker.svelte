<script lang="ts">
	import { ResponsiveModal } from '$lib/components/ui/responsive-modal/index.js';
	import { Button } from '$lib/components/ui/button/index.js';
	import Stepper from '$lib/components/ledger/Stepper.svelte';
	import * as m from '$lib/paraglide/messages';
	import { formatServings } from '$lib/utils/number';

	type Props = {
		open: boolean;
		itemName: string;
		initialServings?: number;
		onConfirm: (servings: number) => void;
		onClose: () => void;
	};

	let { open = $bindable(), itemName, initialServings = 1, onConfirm, onClose }: Props = $props();

	// svelte-ignore state_referenced_locally
	let servings = $state(initialServings);

	$effect(() => {
		if (open) servings = initialServings;
	});

	let wasOpen = $state(false);
	$effect(() => {
		if (wasOpen && !open) {
			onClose();
		}
		wasOpen = open;
	});
</script>

<!-- Inline actions rather than a pinned footer: the short sheet opens at 70% height. -->
<ResponsiveModal bind:open title={itemName} eyebrow={m.favorites_servings()} width="narrow">
	<div class="flex flex-col gap-5">
		<p class="type-label text-ink-secondary">{m.ledger_day_servings_hint()}</p>
		<div class="flex items-center gap-2.5">
			<Stepper
				value={servings}
				onChange={(v) => (servings = v)}
				step={0.5}
				min={0.1}
				max={100}
				size={52}
				format={formatServings}
				suffix=" ×"
				label={m.favorites_servings()}
				decrementLabel={m.ledger_less()}
				incrementLabel={m.ledger_more()}
			/>
			<Button size="lg" class="min-w-0 flex-1" onclick={() => onConfirm(servings)}>
				{m.favorites_log()}
			</Button>
		</div>
	</div>
</ResponsiveModal>
