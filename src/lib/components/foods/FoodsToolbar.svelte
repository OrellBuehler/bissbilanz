<script lang="ts">
	import { goto } from '$app/navigation';
	import * as DropdownMenu from '$lib/components/ui/dropdown-menu/index.js';
	import HeaderAction from '$lib/components/ledger/HeaderAction.svelte';
	import HeaderTextAction from '$lib/components/ledger/HeaderTextAction.svelte';
	import Clock from '@lucide/svelte/icons/clock';
	import CookingPot from '@lucide/svelte/icons/cooking-pot';
	import Ellipsis from '@lucide/svelte/icons/ellipsis';
	import FileArchive from '@lucide/svelte/icons/file-archive';
	import FileSpreadsheet from '@lucide/svelte/icons/file-spreadsheet';
	import GitMerge from '@lucide/svelte/icons/git-merge';
	import ListChecks from '@lucide/svelte/icons/list-checks';
	import Plus from '@lucide/svelte/icons/plus';
	import Share2 from '@lucide/svelte/icons/share-2';
	import Utensils from '@lucide/svelte/icons/utensils';
	import * as m from '$lib/paraglide/messages';

	type Props = {
		selecting: boolean;
		allSelected?: boolean;
		onSelectAll?: () => void;
		onClearSelection?: () => void;
		onImportCsv: () => void;
		onImportPackage: () => void;
		onShare: () => void;
		onToggleSelecting: () => void;
		onCreateFood: () => void;
		onCreateRecipe: () => void;
	};

	let {
		selecting,
		allSelected = false,
		onSelectAll,
		onClearSelection,
		onImportCsv,
		onImportPackage,
		onShare,
		onToggleSelecting,
		onCreateFood,
		onCreateRecipe
	}: Props = $props();
</script>

<!--
	The Foods header actions, as on mobile: duplicates, a "…" menu for the
	list's tools, and an accent "+" that creates a food or a recipe (the tab
	bar's round "+" already means "log food"). In selection mode they give way
	to "Select all" and "Done".
-->
{#if selecting}
	<HeaderTextAction onclick={allSelected ? onClearSelection : onSelectAll}>
		{allSelected ? m.foods_select_none() : m.foods_select_all()}
	</HeaderTextAction>
	<HeaderTextAction aria-pressed="true" onclick={onToggleSelecting}>
		{m.foods_select_done()}
	</HeaderTextAction>
{:else}
	<HeaderAction label={m.foods_duplicates_title()} icon={GitMerge} href="/foods/duplicates" />
	<DropdownMenu.Root>
		<DropdownMenu.Trigger>
			{#snippet child({ props })}
				<HeaderAction {...props} label={m.ledger_more_actions()} icon={Ellipsis} />
			{/snippet}
		</DropdownMenu.Trigger>
		<DropdownMenu.Content align="end" class="min-w-60">
			<DropdownMenu.Item onclick={() => goto('/foods/recent')}>
				<Clock />
				{m.foods_recent_link()}
			</DropdownMenu.Item>
			<DropdownMenu.Item onclick={onToggleSelecting}>
				<ListChecks />
				{m.ledger_foods_select_foods()}
			</DropdownMenu.Item>
			<DropdownMenu.Separator />
			<DropdownMenu.Item onclick={onImportCsv}>
				<FileSpreadsheet />
				{m.ledger_foods_import_csv()}
			</DropdownMenu.Item>
			<DropdownMenu.Item onclick={onImportPackage}>
				<FileArchive />
				{m.food_package_import_title()}
			</DropdownMenu.Item>
			<DropdownMenu.Item onclick={onShare}>
				<Share2 />
				{m.food_package_export_title()}
			</DropdownMenu.Item>
		</DropdownMenu.Content>
	</DropdownMenu.Root>
	<DropdownMenu.Root>
		<DropdownMenu.Trigger>
			{#snippet child({ props })}
				<HeaderAction {...props} label={m.ledger_foods_create()} icon={Plus} tone="accent" />
			{/snippet}
		</DropdownMenu.Trigger>
		<DropdownMenu.Content align="end" class="min-w-52">
			<DropdownMenu.Item onclick={onCreateFood}>
				<Utensils />
				{m.ledger_create_food()}
			</DropdownMenu.Item>
			<DropdownMenu.Item onclick={onCreateRecipe}>
				<CookingPot />
				{m.ledger_foods_create_recipe()}
			</DropdownMenu.Item>
		</DropdownMenu.Content>
	</DropdownMenu.Root>
{/if}
