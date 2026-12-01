<script lang="ts">
	import { ResponsiveModal } from '$lib/components/ui/responsive-modal/index.js';
	import * as RadioGroup from '$lib/components/ui/radio-group/index.js';
	import { Button } from '$lib/components/ui/button/index.js';
	import SectionHeader from '$lib/components/ledger/SectionHeader.svelte';
	import { mealLabel } from '$lib/utils/meal-label';
	import * as m from '$lib/paraglide/messages';

	type Props = {
		open: boolean;
		itemName: string;
		mealOptions: string[];
		onConfirm: (mealType: string) => void;
		onClose: () => void;
	};

	let { open = $bindable(), itemName, mealOptions, onConfirm, onClose }: Props = $props();

	const groupId = $props.id();
	let selectedMeal = $state('');

	$effect(() => {
		if (open) {
			selectedMeal = mealOptions[0] ?? '';
		}
	});

	let wasOpen = $state(false);
	$effect(() => {
		if (wasOpen && !open) {
			onClose();
			selectedMeal = '';
		}
		wasOpen = open;
	});

	const handleConfirm = () => {
		if (!selectedMeal) return;
		onConfirm(selectedMeal);
	};
</script>

<!-- Inline action rather than a pinned footer: the short sheet opens at 70% height. -->
<ResponsiveModal bind:open title={itemName} eyebrow={m.ledger_log_to()} width="narrow">
	<div class="flex flex-col">
		<SectionHeader id="{groupId}-meal" title={m.edit_entry_meal()} level={3} />
		<RadioGroup.Root bind:value={selectedMeal} aria-labelledby="{groupId}-meal" class="gap-0">
			{#each mealOptions as meal (meal)}
				<label
					class="flex min-h-12 cursor-pointer items-center gap-3 border-b border-hairline transition-colors hover:bg-raised"
				>
					<RadioGroup.Item value={meal} />
					<span class="type-body text-ink">{mealLabel(meal)}</span>
				</label>
			{/each}
		</RadioGroup.Root>
		<Button size="lg" class="mt-5 w-full" onclick={handleConfirm} disabled={!selectedMeal}>
			{selectedMeal ? m.ledger_log_to_meal({ meal: mealLabel(selectedMeal) }) : m.favorites_log()}
		</Button>
	</div>
</ResponsiveModal>
