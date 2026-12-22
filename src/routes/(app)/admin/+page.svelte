<script lang="ts">
	import AiModelsCard from '$lib/components/admin/AiModelsCard.svelte';
	import ClaudeOverviewCard from '$lib/components/admin/ClaudeOverviewCard.svelte';
	import UserTable from '$lib/components/admin/UserTable.svelte';
	import ScreenHeader from '$lib/components/ledger/ScreenHeader.svelte';
	import type { AdminClaudeModel } from '$lib/components/admin/admin-api';
	import * as m from '$lib/paraglide/messages';

	let defaultBudget = $state<number | null>(null);
	let models = $state<AdminClaudeModel[]>([]);
	let overviewCard = $state<ClaudeOverviewCard | null>(null);
	let catalogCard = $state<AiModelsCard | null>(null);
</script>

<!-- Administration: Claude and the model catalog side by side from lg up, then the users. -->
<div class="flex flex-col gap-[22px]">
	<ScreenHeader title={m.admin_title()} />
	<div class="grid items-start gap-x-14 gap-y-10 lg:grid-cols-2">
		<ClaudeOverviewCard
			bind:this={overviewCard}
			onLoad={(overview) => {
				defaultBudget = overview.defaultUserBudgetUsd;
				models = overview.models ?? [];
			}}
			onDefaultsChange={() => catalogCard?.refreshCatalog()}
		/>
		<AiModelsCard bind:this={catalogCard} onChange={() => overviewCard?.refresh()} />
	</div>
	<div class="mt-[18px]">
		<UserTable {defaultBudget} {models} />
	</div>
</div>
