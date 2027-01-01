<script lang="ts">
	import { untrack } from 'svelte';
	import { Button } from '$lib/components/ui/button/index.js';
	import { Checkbox } from '$lib/components/ui/checkbox/index.js';
	import Spinner from '$lib/components/ui/spinner/spinner.svelte';
	import SectionHeader from '$lib/components/ledger/SectionHeader.svelte';
	import MacroLine from '$lib/components/ledger/MacroLine.svelte';
	import NumText from '$lib/components/ledger/NumText.svelte';
	import { formatKcal } from '$lib/utils/number';
	import { toast } from 'svelte-sonner';
	import { aiTaskService, type AiTask } from '$lib/services/ai-task-service.svelte';
	import {
		acceptBody,
		initialSelection,
		proposalKey,
		reconcileSelection,
		toggleSelection
	} from '$lib/utils/claude-tasks';
	import * as m from '$lib/paraglide/messages';

	type Proposal = NonNullable<NonNullable<AiTask['claudeProcessing']>['proposal']>;

	type Props = {
		taskId: string;
		proposal: Proposal;
		onDiscard: (id: string) => void | Promise<void>;
	};

	let { taskId, proposal, onDiscard }: Props = $props();

	const key = $derived(proposalKey(proposal.items));
	let selection = $state(initialSelection(untrack(() => proposal.items)));
	const selected = $derived(selection.selected);
	const selectedKcal = $derived(
		proposal.items.reduce((sum, item) => sum + (selected.has(item.id) ? item.calories : 0), 0)
	);

	$effect.pre(() => {
		void key;
		selection = reconcileSelection(
			untrack(() => selection),
			untrack(() => proposal.items)
		);
	});

	let accepting = $state(false);
	let discarding = $state(false);
	const working = $derived(accepting || discarding);
	let message = $state<string | null>(null);

	const toggle = (id: string) => {
		selection = { ...selection, selected: toggleSelection(selected, id) };
		message = null;
	};

	const accept = async () => {
		const body = acceptBody(proposal.items, selected);
		if (!body) {
			message = m.ai_tasks_proposal_none_selected();
			return;
		}
		message = null;
		accepting = true;
		try {
			const result = await aiTaskService.acceptProposal(taskId, body);
			if (result === 'logged') toast.success(m.ai_tasks_proposal_logged());
			else if (result === 'waiting') toast.success(m.offline_task_change_kept());
			else if (result === 'conflict') toast.error(m.ai_tasks_proposal_accept_conflict());
			else toast.error(m.ai_tasks_proposal_accept_failed());
		} finally {
			accepting = false;
		}
	};

	const discard = async () => {
		message = null;
		discarding = true;
		try {
			await onDiscard(taskId);
		} finally {
			discarding = false;
		}
	};
</script>

<!-- A proposal as a ledger group: what Claude would log, ticked by default; discard or log. -->
<section class="flex flex-col" data-testid="ai-task-proposal" aria-labelledby="proposal-{taskId}">
	<SectionHeader
		title={m.ai_tasks_proposal_title()}
		id="proposal-{taskId}"
		level={3}
		total={`${formatKcal(selectedKcal)} ${m.ledger_kcal()}`}
	/>
	{#if proposal.summary}
		<p class="type-body-dense pt-2.5 pb-1 break-words text-ink">
			<NumText text={proposal.summary} />
		</p>
	{/if}

	<ul class="flex flex-col">
		{#each proposal.items as item (item.id)}
			<li class="border-b border-hairline">
				<label class="flex cursor-pointer items-start gap-3 py-3">
					<Checkbox
						class="mt-0.5"
						aria-label={item.name}
						checked={selected.has(item.id)}
						onCheckedChange={() => toggle(item.id)}
						disabled={working}
					/>
					<span class="flex min-w-0 flex-1 flex-col gap-0.5">
						<span class="type-body font-semibold break-words text-ink">{item.name}</span>
						{#if item.newFood}
							<span
								class="type-label font-medium text-ledger-accent"
								data-testid="ai-task-proposal-new-food"
							>
								{m.ai_tasks_proposal_new_food()}
							</span>
						{/if}
						{#if item.quantityDescription}
							<span class="type-label break-words text-ink-secondary">
								<NumText text={item.quantityDescription} />
							</span>
						{/if}
						<MacroLine
							protein={item.protein}
							carbs={item.carbs}
							fat={item.fat}
							fiber={item.fiber}
							withFiber
						/>
					</span>
					<span class="type-row-value-large shrink-0 text-ledger-accent">
						{formatKcal(item.calories)}
					</span>
				</label>
			</li>
		{/each}
	</ul>

	{#if message}
		<p class="type-label pt-2.5 text-destructive" role="alert">{message}</p>
	{/if}

	<div class="flex gap-2.5 pt-3.5">
		<Button variant="outline" class="flex-1" disabled={working} onclick={discard}>
			{#if discarding}
				<Spinner class="size-4" />
			{/if}
			{m.ai_tasks_proposal_discard()}
		</Button>
		<Button class="flex-1" disabled={working} onclick={accept}>
			{#if accepting}
				<Spinner class="size-4" />
			{/if}
			{m.ai_tasks_proposal_log()}
		</Button>
	</div>
</section>
