<script lang="ts">
	import Ellipsis from '@lucide/svelte/icons/ellipsis';
	import Info from '@lucide/svelte/icons/info';
	import ListChecks from '@lucide/svelte/icons/list-checks';
	import Pencil from '@lucide/svelte/icons/pencil';
	import Trash2 from '@lucide/svelte/icons/trash-2';
	import * as DropdownMenu from '$lib/components/ui/dropdown-menu/index.js';
	import HeaderAction from '$lib/components/ledger/HeaderAction.svelte';
	import { chatDialogs, type ChatDialogTarget } from '$lib/stores/chat-dialogs.svelte';
	import * as m from '$lib/paraglide/messages';

	type Props = {
		target: ChatDialogTarget;
		withAbout?: boolean;
		class?: string;
	};

	let { target, withAbout = false, class: className }: Props = $props();
</script>

<DropdownMenu.Root>
	<DropdownMenu.Trigger>
		{#snippet child({ props })}
			<HeaderAction
				{...props}
				class={className}
				label={m.chat_web_more_actions()}
				icon={Ellipsis}
				tone="secondary"
			/>
		{/snippet}
	</DropdownMenu.Trigger>
	<DropdownMenu.Content align="end" class="min-w-44">
		<DropdownMenu.Item onSelect={() => chatDialogs.askRename(target)}>
			<Pencil />
			{m.chat_web_rename()}
		</DropdownMenu.Item>
		{#if withAbout}
			<DropdownMenu.Item onSelect={() => chatDialogs.showApprovals()}>
				<ListChecks />
				{m.chat_web_approvals()}
			</DropdownMenu.Item>
			<DropdownMenu.Item onSelect={() => chatDialogs.showAbout()}>
				<Info />
				{m.chat_web_about()}
			</DropdownMenu.Item>
		{/if}
		<DropdownMenu.Item
			class="text-destructive focus:text-destructive [&_svg]:text-destructive"
			onSelect={() => chatDialogs.askDelete(target)}
		>
			<Trash2 />
			{m.chat_web_delete()}
		</DropdownMenu.Item>
	</DropdownMenu.Content>
</DropdownMenu.Root>
