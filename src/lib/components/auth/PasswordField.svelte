<script lang="ts">
	import FormField from '$lib/components/ledger/FormField.svelte';
	import OutlinedField from '$lib/components/ledger/OutlinedField.svelte';
	import { Button } from '$lib/components/ui/button/index.js';
	import { PASSWORD_MAX_LENGTH, PASSWORD_MIN_LENGTH } from '$lib/auth-rules';
	import Eye from '@lucide/svelte/icons/eye';
	import EyeOff from '@lucide/svelte/icons/eye-off';
	import * as m from '$lib/paraglide/messages';

	type Props = {
		id: string;
		value: string;
		/** A new password shows its rule and lets password managers suggest one. */
		isNew?: boolean;
		label?: string;
	};

	let { id, value = $bindable(), isNew = false, label = m.signin_password() }: Props = $props();

	let visible = $state(false);
</script>

<FormField
	{id}
	{label}
	hint={isNew ? m.signin_password_hint({ min: PASSWORD_MIN_LENGTH }) : undefined}
>
	<OutlinedField
		{id}
		name="password"
		type={visible ? 'text' : 'password'}
		autocomplete={isNew ? 'new-password' : 'current-password'}
		autocapitalize="off"
		autocorrect="off"
		spellcheck={false}
		maxlength={PASSWORD_MAX_LENGTH}
		required
		bind:value
	>
		{#snippet trailing()}
			<Button
				variant="ghost"
				size="icon-sm"
				class="-mr-2 text-ink-secondary"
				aria-label={visible ? m.signin_hide_password() : m.signin_show_password()}
				onclick={() => (visible = !visible)}
			>
				{#if visible}<EyeOff class="size-[18px]" />{:else}<Eye class="size-[18px]" />{/if}
			</Button>
		{/snippet}
	</OutlinedField>
</FormField>
