<script lang="ts">
	import { toast } from 'svelte-sonner';
	import ResponsiveModal from '$lib/components/ui/responsive-modal/ResponsiveModal.svelte';
	import LedgerSection from '$lib/components/ledger/LedgerSection.svelte';
	import SettingRow from '$lib/components/ledger/SettingRow.svelte';
	import { Switch } from '$lib/components/ui/switch/index.js';
	import { approvalKinds, type ApprovalKey } from '$lib/chat/approvals';
	import { useLiveQuery } from '$lib/db/live.svelte';
	import { preferencesService } from '$lib/services/preferences-service.svelte';
	import * as m from '$lib/paraglide/messages';

	let { open = $bindable(false) }: { open?: boolean } = $props();

	const prefs = useLiveQuery(() => preferencesService.preferences());
	const all = $derived(prefs.value?.chatAutoApproveAll ?? false);

	const toggle = async (key: ApprovalKey, checked: boolean) => {
		if (await preferencesService.update({ [key]: checked })) {
			toast.success(m.settings_saved(), { duration: 1500 });
		} else {
			toast.error(m.settings_save_failed());
		}
	};
</script>

<ResponsiveModal
	width="narrow"
	title={m.chat_web_approvals()}
	eyebrow={m.chat_web_eyebrow()}
	bind:open
>
	<div class="flex flex-col gap-6">
		<div>
			<p class="type-label pb-2 text-ink-secondary">{m.chat_web_approvals_intro()}</p>
			<SettingRow
				label={m.chat_web_approvals_all()}
				description={m.chat_web_approvals_all_hint()}
				labelFor="chat-approvals-all"
			>
				{#snippet control()}
					<Switch
						id="chat-approvals-all"
						checked={all}
						onCheckedChange={(checked) => toggle('chatAutoApproveAll', checked)}
					/>
				{/snippet}
			</SettingRow>
		</div>
		<LedgerSection title={m.chat_web_approvals_by_kind()}>
			{#each approvalKinds() as kind (kind.key)}
				<SettingRow label={kind.label} description={kind.hint} labelFor={kind.key}>
					{#snippet control()}
						<Switch
							id={kind.key}
							checked={all || (prefs.value?.[kind.key] ?? false)}
							disabled={all}
							onCheckedChange={(checked) => toggle(kind.key, checked)}
						/>
					{/snippet}
				</SettingRow>
			{/each}
		</LedgerSection>
	</div>
</ResponsiveModal>
