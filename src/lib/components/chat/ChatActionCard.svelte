<script lang="ts">
	import { onMount } from 'svelte';
	import LoaderCircle from '@lucide/svelte/icons/loader-circle';
	import { Button } from '$lib/components/ui/button/index.js';
	import NumText from '$lib/components/ledger/NumText.svelte';
	import SectionHeader, {
		type SectionStatusTone
	} from '$lib/components/ledger/SectionHeader.svelte';
	import { chatService } from '$lib/services/chat-service.svelte';
	import { ChatStatus, type ChatMessagePart } from '$lib/chat/types';
	import { timeLabel } from '$lib/utils/ledger-dates';
	import * as m from '$lib/paraglide/messages';

	let { part }: { part: ChatMessagePart } = $props();

	const LONG_DETAIL_LINES = 12;
	const LONG_DETAIL_CHARACTERS = 1200;

	let now = $state(Date.now());

	const expiresAt = $derived(part.expiresAt ? Date.parse(part.expiresAt) : null);
	const hasExpired = $derived(expiresAt !== null && !Number.isNaN(expiresAt) && expiresAt <= now);
	const isOpen = $derived(part.status === ChatStatus.actionPending && !hasExpired);
	const deciding = $derived(part.actionId ? chatService.deciding.has(part.actionId) : false);
	const summary = $derived(part.preview?.summary ?? '');
	const details = $derived(part.preview?.details ?? []);
	const isLong = $derived(
		details.length > LONG_DETAIL_LINES ||
			details.reduce((total, line) => total + line.length, 0) > LONG_DETAIL_CHARACTERS
	);

	const outcome = $derived.by((): { text: string; tone: SectionStatusTone } => {
		const status =
			part.status === ChatStatus.actionPending ? ChatStatus.actionExpired : part.status;
		switch (status) {
			case ChatStatus.actionApproved:
				return { text: m.chat_web_action_approved(), tone: 'positive' };
			case ChatStatus.actionRejected:
				return { text: m.chat_web_action_rejected(), tone: 'secondary' };
			case ChatStatus.actionExpired:
				return { text: m.chat_web_action_expired(), tone: 'secondary' };
			case ChatStatus.actionCancelled:
				return { text: m.chat_web_action_cancelled(), tone: 'secondary' };
			default:
				return { text: m.chat_web_action_closed(), tone: 'secondary' };
		}
	});

	const status = $derived(
		isOpen
			? expiresAt !== null && !Number.isNaN(expiresAt)
				? m.chat_web_action_expires({ time: timeLabel(new Date(expiresAt)) })
				: undefined
			: outcome.text
	);

	onMount(() => {
		if (part.status !== ChatStatus.actionPending || expiresAt === null) return;
		const wait = expiresAt - Date.now();
		if (wait <= 0) {
			now = Date.now();
			return;
		}
		const timer = setTimeout(() => (now = Date.now()), Math.min(wait + 50, 2 ** 31 - 1));
		return () => clearTimeout(timer);
	});

	const decide = (decision: 'approve' | 'reject') => {
		if (part.actionId) void chatService.decide(part.actionId, decision);
	};
</script>

<section class="flex min-w-0 flex-col md:max-w-[40rem]" aria-label={m.chat_web_action_needs()}>
	<SectionHeader
		level={3}
		title={part.label || m.chat_web_action_needs()}
		{status}
		statusTone={isOpen ? 'warning' : outcome.tone}
	/>
	{#if summary}
		<p class="type-body border-b border-hairline py-3 font-semibold break-words text-ink">
			<NumText text={summary} />
		</p>
	{/if}
	{#if details.length > 0}
		<ul
			class={isLong ? 'max-h-72 overflow-y-auto' : undefined}
			aria-label={m.chat_web_action_details()}
		>
			{#each details as line, index (index)}
				<li
					class="type-body-dense border-b border-hairline py-2.5 break-words whitespace-pre-wrap text-ink"
				>
					<NumText text={line} />
				</li>
			{/each}
		</ul>
	{/if}
	{#if isOpen}
		<div class="mt-3.5 flex gap-2.5">
			<Button
				variant="outline"
				class="flex-1"
				disabled={deciding || !part.actionId}
				onclick={() => decide('reject')}
			>
				{m.chat_web_reject()}
			</Button>
			<Button
				class="flex-1"
				disabled={deciding || !part.actionId}
				onclick={() => decide('approve')}
			>
				{#if deciding}
					<LoaderCircle class="animate-spin motion-reduce:animate-none" aria-hidden="true" />
					<span class="sr-only">{m.chat_web_approve()}</span>
				{:else}
					{m.chat_web_approve()}
				{/if}
			</Button>
		</div>
	{/if}
</section>
