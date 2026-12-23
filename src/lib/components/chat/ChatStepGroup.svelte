<script lang="ts">
	import ChevronDown from '@lucide/svelte/icons/chevron-down';
	import NumText from '$lib/components/ledger/NumText.svelte';
	import ChatStepMark from './ChatStepMark.svelte';
	import type { ChatStepsItem, ChatStepState } from '$lib/chat/turn';
	import { cn } from '$lib/utils';
	import * as m from '$lib/paraglide/messages';

	let { item }: { item: ChatStepsItem } = $props();

	let open = $state(false);

	const canExpand = $derived(item.steps.length > 1);
	const expanded = $derived(open && canExpand);
	const countText = $derived(
		item.steps.length === 1
			? m.chat_web_steps_one()
			: m.chat_web_steps_many({ count: item.steps.length })
	);

	const stateText = (state: ChatStepState): string =>
		state === 'running'
			? m.chat_web_tool_running()
			: state === 'failed'
				? m.chat_web_tool_failed()
				: m.chat_web_tool_done();

	const timesText = (count: number): string =>
		count === 1 ? m.chat_web_step_once() : m.chat_web_step_times({ count });
</script>

<div class="flex min-w-0 flex-col">
	{#snippet header()}
		<ChatStepMark state={item.state} />
		<span class="type-label min-w-0 flex-1 truncate text-left text-ink-secondary md:flex-none">
			{item.headline.label}
		</span>
		{#if canExpand}
			<span class="type-label shrink-0"><NumText text={countText} /></span>
			<ChevronDown
				class={cn(
					'size-4 shrink-0 text-ink-tertiary transition-transform motion-reduce:transition-none',
					!expanded && '-rotate-90'
				)}
				aria-hidden="true"
			/>
		{/if}
		<span class="sr-only">{stateText(item.state)}</span>
	{/snippet}

	{#if canExpand}
		<button
			type="button"
			class="-my-1 flex min-h-11 items-center gap-2 rounded-lg text-ink-secondary"
			aria-expanded={expanded}
			onclick={() => (open = !open)}
		>
			{@render header()}
		</button>
	{:else}
		<div class="flex min-h-11 items-center gap-2">
			{@render header()}
		</div>
	{/if}

	{#if expanded}
		<ul class="flex flex-col gap-1.5 pb-1 pl-6">
			{#each item.lines as line, index (index)}
				<li class="flex flex-col gap-0.5">
					<div class="flex items-center gap-2">
						<ChatStepMark state={line.step.state} />
						<span class="type-label text-ink-secondary">{line.step.label}</span>
						{#if line.count > 1}
							<span class="type-meta text-ink-tertiary">
								<span aria-hidden="true">×{line.count}</span>
								<span class="sr-only">{timesText(line.count)}</span>
							</span>
						{/if}
						<span class="sr-only">{stateText(line.step.state)}</span>
					</div>
					{#if line.step.summary}
						<p class="type-label pl-6 text-ink-secondary">{line.step.summary}</p>
					{/if}
				</li>
			{/each}
		</ul>
	{:else if !item.working && item.state !== 'running' && item.failure}
		<p class="type-label pb-1 pl-6 text-ink-secondary">{item.failure}</p>
	{/if}
</div>
