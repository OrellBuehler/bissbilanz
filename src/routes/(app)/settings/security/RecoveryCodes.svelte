<script lang="ts">
	import * as Sentry from '@sentry/sveltekit';
	import { Button } from '$lib/components/ui/button/index.js';
	import Check from '@lucide/svelte/icons/check';
	import Copy from '@lucide/svelte/icons/copy';
	import Download from '@lucide/svelte/icons/download';
	import * as m from '$lib/paraglide/messages';

	let { codes }: { codes: string[] } = $props();

	let copied = $state(false);

	async function copy() {
		try {
			await navigator.clipboard.writeText(codes.join('\n'));
			copied = true;
			setTimeout(() => (copied = false), 2000);
		} catch (err) {
			Sentry.captureException(err, { level: 'warning', extra: { context: 'recovery-codes.copy' } });
		}
	}

	const file = $derived(
		`data:text/plain;charset=utf-8,${encodeURIComponent(
			`${m.signin_recovery_file({ server: window.location.host })}\n\n${codes.join('\n')}\n`
		)}`
	);
</script>

<div class="flex flex-col gap-4 pt-1">
	<p class="type-body-dense text-ink">{m.signin_recovery_save()}</p>
	<ol
		class="grid grid-cols-1 border-t border-hairline min-[26rem]:grid-cols-2 min-[26rem]:gap-x-6"
		data-testid="recovery-codes"
	>
		{#each codes as code (code)}
			<li class="num border-b border-hairline py-2 text-sm text-ink select-all">{code}</li>
		{/each}
	</ol>
	<div class="flex flex-wrap gap-2.5">
		<Button variant="outline" class="flex-1" onclick={copy}>
			{#if copied}<Check class="text-positive" />{:else}<Copy />{/if}
			{copied ? m.signin_copied() : m.signin_copy()}
		</Button>
		<Button variant="outline" class="flex-1" href={file} download="bissbilanz-recovery-codes.txt">
			<Download />
			{m.signin_recovery_download()}
		</Button>
	</div>
</div>
