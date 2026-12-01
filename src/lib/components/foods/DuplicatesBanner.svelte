<script lang="ts">
	import LedgerSection from '$lib/components/ledger/LedgerSection.svelte';
	import LedgerRow from '$lib/components/ledger/LedgerRow.svelte';
	import SectionAction from '$lib/components/ledger/SectionAction.svelte';
	import { duplicateReasonLabel } from '$lib/components/foods/duplicates';
	import * as m from '$lib/paraglide/messages';
	import type { components } from '$lib/api/generated/schema';

	type DuplicateGroup = components['schemas']['FoodDuplicateGroup'];

	type Props = {
		groups: DuplicateGroup[];
		onResolve: (group: DuplicateGroup) => void;
	};

	let { groups, onResolve }: Props = $props();

	const previewGroups = $derived(groups.slice(0, 2));
</script>

<!-- A Ledger group, not an alert box: the count is the status, each group a row. -->
{#if groups.length > 0}
	<LedgerSection
		id="foods-duplicates"
		title={m.foods_duplicates_banner_title()}
		total={groups.length}
	>
		{#snippet trailing()}
			<SectionAction label={m.foods_duplicates_view_all()} href="/foods/duplicates">
				{m.foods_duplicates_view_all()}
			</SectionAction>
		{/snippet}
		{#each previewGroups as group (group.reason + ':' + group.key)}
			<LedgerRow
				label={group.foods.map((f) => f.name).join(' · ')}
				caption={duplicateReasonLabel(group.reason)}
				labelSize="body"
			>
				{#snippet trailing()}
					<SectionAction
						label="{m.foods_duplicates_resolve()}: {group.foods.map((f) => f.name).join(', ')}"
						onclick={() => onResolve(group)}
					>
						{m.foods_duplicates_resolve()}
					</SectionAction>
				{/snippet}
			</LedgerRow>
		{/each}
	</LedgerSection>
{/if}
