<script lang="ts">
	import Trash2 from '@lucide/svelte/icons/trash-2';
	import { page } from '$app/state';
	import { toast } from 'svelte-sonner';
	import * as AlertDialog from '$lib/components/ui/alert-dialog/index.js';
	import { Button, buttonVariants } from '$lib/components/ui/button/index.js';
	import ResponsiveModal from '$lib/components/ui/responsive-modal/ResponsiveModal.svelte';
	import FormField from '$lib/components/ledger/FormField.svelte';
	import OutlinedField from '$lib/components/ledger/OutlinedField.svelte';
	import ChatApprovalsDialog from './ChatApprovalsDialog.svelte';
	import ChatPrivacyBody from './ChatPrivacyBody.svelte';
	import { chatService } from '$lib/services/chat-service.svelte';
	import { chatDialogs } from '$lib/stores/chat-dialogs.svelte';
	import { noticeForFailure } from '$lib/chat/notices';
	import { noticeText } from '$lib/chat/texts';
	import { ChatLimits } from '$lib/chat/types';
	import { goto } from '$lib/i18n';
	import { deLocalizeHref } from '$lib/paraglide/runtime';
	import * as m from '$lib/paraglide/messages';

	let title = $derived(chatDialogs.renaming?.title ?? '');
	let saving = $state(false);
	let deleting = $state(false);

	const save = async () => {
		const target = chatDialogs.renaming;
		if (!target || saving) return;
		saving = true;
		try {
			await chatService.rename(target.id, title);
			chatDialogs.closeRename();
		} catch (error) {
			toast.error(noticeText(noticeForFailure(error)));
		} finally {
			saving = false;
		}
	};

	const remove = async () => {
		const target = chatDialogs.deleting;
		if (!target || deleting) return;
		deleting = true;
		const viewing = deLocalizeHref(page.url.pathname).startsWith(`/chat/${target.id}`);
		try {
			await chatService.remove(target.id);
			chatDialogs.closeDelete();
			toast.success(m.chat_web_deleted());
			if (viewing) await goto('/chat');
		} catch (error) {
			toast.error(noticeText(noticeForFailure(error)));
		} finally {
			deleting = false;
		}
	};
</script>

<ResponsiveModal
	width="narrow"
	title={m.chat_web_rename_title()}
	eyebrow={m.chat_web_eyebrow()}
	bind:open={() => chatDialogs.renaming !== null, (open) => !open && chatDialogs.closeRename()}
>
	<form
		id="chat-rename-form"
		class="flex flex-col gap-2"
		onsubmit={(event) => {
			event.preventDefault();
			void save();
		}}
	>
		<FormField id="chat-rename-title" label={m.chat_web_title_label()}>
			<OutlinedField
				id="chat-rename-title"
				placeholder={m.chat_web_title_placeholder()}
				maxlength={ChatLimits.maxTitleLength}
				bind:value={title}
			/>
		</FormField>
	</form>
	{#snippet footer()}
		<Button variant="outline" class="flex-1 md:flex-none" onclick={() => chatDialogs.closeRename()}>
			{m.chat_web_cancel()}
		</Button>
		<Button type="submit" form="chat-rename-form" class="flex-1 md:flex-none" disabled={saving}>
			{m.chat_web_save()}
		</Button>
	{/snippet}
</ResponsiveModal>

<ResponsiveModal
	width="narrow"
	title={m.chat_web_about()}
	eyebrow={m.chat_web_eyebrow()}
	bind:open={() => chatDialogs.about, (open) => !open && chatDialogs.closeAbout()}
>
	<ChatPrivacyBody />
</ResponsiveModal>

<ChatApprovalsDialog
	bind:open={() => chatDialogs.approvals, (open) => !open && chatDialogs.closeApprovals()}
/>

<AlertDialog.Root
	bind:open={() => chatDialogs.deleting !== null, (open) => !open && chatDialogs.closeDelete()}
>
	<AlertDialog.Content>
		<AlertDialog.Header>
			<AlertDialog.Title class="text-left">{m.chat_web_delete_title()}</AlertDialog.Title>
			<AlertDialog.Description>{m.chat_web_delete_message()}</AlertDialog.Description>
		</AlertDialog.Header>
		<AlertDialog.Footer>
			<AlertDialog.Cancel>{m.chat_web_cancel()}</AlertDialog.Cancel>
			<AlertDialog.Action
				class={buttonVariants({ variant: 'destructive' })}
				disabled={deleting}
				onclick={(event) => {
					event.preventDefault();
					void remove();
				}}
			>
				<Trash2 class="size-4" />
				{m.chat_web_delete()}
			</AlertDialog.Action>
		</AlertDialog.Footer>
	</AlertDialog.Content>
</AlertDialog.Root>
