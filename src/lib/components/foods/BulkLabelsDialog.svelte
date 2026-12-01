<script lang="ts">
	import { ResponsiveModal } from '$lib/components/ui/responsive-modal/index.js';
	import { Button } from '$lib/components/ui/button/index.js';
	import SegmentedRange from '$lib/components/ledger/SegmentedRange.svelte';
	import FoodLabelsInput from '$lib/components/foods/FoodLabelsInput.svelte';
	import * as m from '$lib/paraglide/messages';
	import type { BulkLabelMode } from '$lib/components/foods/bulkActions';

	type Props = {
		open: boolean;
		count: number;
		onApply: (mode: BulkLabelMode, labels: string[]) => void;
	};

	let { open = $bindable(false), count, onApply }: Props = $props();

	let mode = $state<BulkLabelMode>('add_labels');
	let labels = $state<string[]>([]);

	const modes = $derived([
		{ value: 'add_labels', label: m.foods_bulk_labels_mode_add() },
		{ value: 'remove_labels', label: m.foods_bulk_labels_mode_remove() },
		{ value: 'set_labels', label: m.foods_bulk_labels_mode_set() }
	]);

	// "Replace" with an empty list is a deliberate clear; the other two modes
	// would be a no-op, so they stay disabled until something is typed.
	const canApply = $derived(mode === 'set_labels' || labels.length > 0);

	$effect(() => {
		if (open) {
			mode = 'add_labels';
			labels = [];
		}
	});
</script>

<ResponsiveModal
	openFull
	bind:open
	width="narrow"
	title={m.foods_bulk_labels_title({ count })}
	description={m.foods_bulk_labels_description()}
>
	<div class="flex flex-col gap-6 pt-2">
		<div class="flex flex-col gap-2">
			<p class="type-label font-medium text-ink" id="bulk-labels-mode">
				{m.foods_bulk_labels_mode()}
			</p>
			<SegmentedRange
				options={modes}
				value={mode}
				onChange={(value) => (mode = value as BulkLabelMode)}
				label={m.foods_bulk_labels_mode()}
				mono={false}
				fill
			/>
		</div>

		<FoodLabelsInput {labels} onChange={(next) => (labels = next)} />
	</div>

	{#snippet footer()}
		<Button size="lg" class="w-full" disabled={!canApply} onclick={() => onApply(mode, labels)}>
			{m.foods_bulk_labels_apply()}
		</Button>
	{/snippet}
</ResponsiveModal>
