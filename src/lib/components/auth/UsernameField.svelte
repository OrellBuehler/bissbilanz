<script lang="ts">
	import FormField from '$lib/components/ledger/FormField.svelte';
	import OutlinedField from '$lib/components/ledger/OutlinedField.svelte';
	import * as m from '$lib/paraglide/messages';

	type Props = { id: string; value: string; isNew?: boolean };

	let { id, value = $bindable(), isNew = false }: Props = $props();
</script>

<FormField {id} label={m.signin_username()} hint={isNew ? m.signin_username_hint() : undefined}>
	<OutlinedField
		{id}
		name="username"
		autocomplete="username"
		autocapitalize="off"
		autocorrect="off"
		spellcheck={false}
		maxlength={64}
		required
		bind:value
	/>
</FormField>
