<script lang="ts">
	import { Button } from '$lib/components/ui/button/index.js';
	import { Label } from '$lib/components/ui/label/index.js';
	import { Textarea } from '$lib/components/ui/textarea/index.js';
	import ResponsiveModal from '$lib/components/ui/responsive-modal/ResponsiveModal.svelte';
	import ShieldCheck from '@lucide/svelte/icons/shield-check';
	import ShieldOff from '@lucide/svelte/icons/shield-off';
	import * as m from '$lib/paraglide/messages';

	type Props = {
		open: boolean;
		grant: boolean;
		note: string | null;
		saving: boolean;
		onConfirm: (note: string | null) => void;
	};

	let { open = $bindable(false), grant, note, saving, onConfirm }: Props = $props();

	let text = $state('');

	$effect(() => {
		if (open) text = note ?? '';
	});

	const title = $derived(grant ? m.admin_user_grant() : m.admin_user_revoke());
</script>

<ResponsiveModal bind:open openFull {title} width="narrow">
	<div class="flex flex-col gap-2 pt-2 pb-2">
		<Label for="admin-access-note" class="type-label font-medium text-ink">
			{m.admin_user_note()}
		</Label>
		<Textarea
			id="admin-access-note"
			bind:value={text}
			maxlength={500}
			rows={3}
			placeholder={m.admin_user_note_placeholder()}
		/>
	</div>

	{#snippet footer()}
		<Button variant="outline" size="lg" onclick={() => (open = false)} disabled={saving}>
			{m.cancel()}
		</Button>
		<Button
			size="lg"
			class="min-w-0 flex-1"
			variant={grant ? 'default' : 'destructive'}
			onclick={() => onConfirm(text.trim() || null)}
			disabled={saving}
		>
			{#if grant}
				<ShieldCheck />
			{:else}
				<ShieldOff />
			{/if}
			{title}
		</Button>
	{/snippet}
</ResponsiveModal>
