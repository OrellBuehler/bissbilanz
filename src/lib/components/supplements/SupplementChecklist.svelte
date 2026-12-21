<script lang="ts">
	import DashboardCard from '$lib/components/dashboard/DashboardCard.svelte';
	import SectionAction from '$lib/components/ledger/SectionAction.svelte';
	import SupplementCheckRow from './SupplementCheckRow.svelte';
	import NumText from '$lib/components/ledger/NumText.svelte';
	import * as m from '$lib/paraglide/messages';

	type ChecklistItem = {
		supplement: {
			id: string;
			name: string;
			timeOfDay: string | null;
			scheduleRule?: string | null;
			scheduleType?: string;
			scheduleDays?: number[] | null;
			ingredients?: { foodId: string; food: { name: string; ingredientsText?: string | null } }[];
		};
		taken: boolean;
		takenAt: string | null;
	};

	let {
		checklist = [],
		onToggle
	}: {
		checklist: ChecklistItem[];
		onToggle: (supplementId: string, taken: boolean) => void;
	} = $props();

	const takenCount = $derived(checklist.filter((c) => c.taken).length);

	// Morning first, anytime last, as on the Supplements page.
	const timeOrder = ['morning', 'noon', 'evening'];
	const ordered = $derived(
		[...checklist].sort((a, b) => {
			const ai = timeOrder.indexOf(a.supplement.timeOfDay ?? '');
			const bi = timeOrder.indexOf(b.supplement.timeOfDay ?? '');
			return (ai < 0 ? timeOrder.length : ai) - (bi < 0 ? timeOrder.length : bi);
		})
	);

	const allTaken = $derived(checklist.length > 0 && takenCount === checklist.length);
</script>

<!-- Today's supplements as a check list; the header says how many are taken. -->
<DashboardCard title={m.dashboard_supplements()} contentClass="pt-0">
	{#snippet headerRight()}
		{#if checklist.length > 0}
			<span
				class="type-label flex h-9 items-center {allTaken
					? 'font-semibold text-positive'
					: 'text-ink-secondary'}"
			>
				{#if allTaken}
					{m.dashboard_supplements_all_taken()}
				{:else}
					<span
						><NumText
							format={(v) => m.ledger_day_taken_count({ count: v })}
							value="{takenCount}/{checklist.length}"
						/></span
					>
				{/if}
			</span>
		{/if}
		<SectionAction label={m.supplements_title()} href="/supplements">
			{m.insights_see_more()}
		</SectionAction>
	{/snippet}
	{#if checklist.length === 0}
		<p class="type-label flex min-h-10 items-center text-ink-secondary">
			{m.supplements_empty()}
		</p>
	{:else}
		{#each ordered as item (item.supplement.id)}
			<SupplementCheckRow
				supplement={item.supplement}
				taken={item.taken}
				onToggle={(taken) => onToggle(item.supplement.id, taken)}
			/>
		{/each}
	{/if}
</DashboardCard>
