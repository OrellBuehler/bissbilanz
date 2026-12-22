<script lang="ts">
	import { tick } from 'svelte';
	import { Button } from '$lib/components/ui/button/index.js';
	import * as DropdownMenu from '$lib/components/ui/dropdown-menu/index.js';
	import HeaderAction from '$lib/components/ledger/HeaderAction.svelte';
	import NumText from '$lib/components/ledger/NumText.svelte';
	import ArrowDown from '@lucide/svelte/icons/arrow-down';
	import ArrowUp from '@lucide/svelte/icons/arrow-up';
	import Plus from '@lucide/svelte/icons/plus';
	import X from '@lucide/svelte/icons/x';
	import * as m from '$lib/paraglide/messages';
	import type { AdminClaudeModel } from './admin-api';
	import {
		MAX_LISTED_MODELS,
		formatPrice,
		groupByProvider,
		modelLabel,
		modelProviderLabel,
		moveItem
	} from './format';

	type Props = {
		label: string;
		/** The stored list in order; empty while another list is used. */
		value: string[];
		/** The list used while value is empty, and the button that goes back to it. Without it the list needs a model. */
		inherited?: { text: string; resetLabel: string };
		models: AdminClaudeModel[];
		disabled?: boolean;
		testid?: string;
		onSave: (list: string[]) => void;
	};

	let { label, value, inherited, models, disabled = false, testid, onSave }: Props = $props();

	// Compared as text, so a reload with the same list keeps an edit in progress.
	const stored = $derived(value.join('\n'));
	let draft = $derived(stored ? stored.split('\n') : []);
	const dirty = $derived(draft.join('\n') !== stored);

	const groups = $derived(groupByProvider(models.filter((model) => !draft.includes(model.id))));
	const full = $derived(draft.length >= MAX_LISTED_MODELS);

	let list = $state<HTMLOListElement | null>(null);
	let announcement = $state('');

	const detailText = (model: AdminClaudeModel) => {
		const price = m.admin_user_model_price({
			input: formatPrice(model.inputUsdPerMtok),
			output: formatPrice(model.outputUsdPerMtok)
		});
		return model.supportsImages === false ? `${price} · ${m.admin_user_model_no_photos()}` : price;
	};

	const problemText = (model: AdminClaudeModel | undefined) => {
		if (!model) return m.admin_model_list_gone();
		if (model.available !== false) return null;
		return m.admin_model_list_no_key({
			provider: modelProviderLabel(model.provider ?? 'anthropic')
		});
	};

	// The row keeps the focus: its button, or the opposite one at the end of the list.
	async function move(index: number, by: -1 | 1) {
		const id = draft[index]!;
		draft = moveItem(draft, index, by);
		announcement = m.admin_model_list_moved({
			model: modelLabel(models, id),
			position: index + by + 1,
			total: draft.length
		});
		await tick();
		const [up, down] = list?.children[index + by]?.querySelectorAll('button') ?? [];
		const [same, opposite] = by === -1 ? [up, down] : [down, up];
		(same?.disabled ? opposite : same)?.focus();
	}
</script>

<!-- An ordered model list: the first one answers, the ones below step in. Edited as a draft, saved as a whole. -->
<div class="flex flex-col" role="group" aria-label={label} data-testid={testid}>
	{#if draft.length === 0 && inherited}
		<p class="type-label pt-3 text-ink-secondary">{inherited.text}</p>
	{:else}
		<ol class="flex flex-col" bind:this={list}>
			{#each draft as id, index (id)}
				{@const model = models.find((entry) => entry.id === id)}
				{@const name = modelLabel(models, id)}
				{@const problem = problemText(model)}
				<li class="flex min-h-14 items-center gap-2 border-b border-hairline py-1.5">
					<span class="type-meta w-4 shrink-0 text-ink-secondary">{index + 1}</span>
					<div class="flex min-w-0 flex-1 flex-col gap-0.5">
						<p class="type-body-dense break-words text-ink">{name}</p>
						{#if model}
							<p class="type-label text-ink-secondary"><NumText text={detailText(model)} /></p>
						{/if}
						{#if problem}
							<p class="type-label font-medium text-destructive">{problem}</p>
						{/if}
					</div>
					<div class="-mr-2.5 flex shrink-0">
						<HeaderAction
							label={m.admin_model_list_up({ model: name })}
							icon={ArrowUp}
							tone="secondary"
							disabled={disabled || index === 0}
							onclick={() => move(index, -1)}
						/>
						<HeaderAction
							label={m.admin_model_list_down({ model: name })}
							icon={ArrowDown}
							tone="secondary"
							disabled={disabled || index === draft.length - 1}
							onclick={() => move(index, 1)}
						/>
						<HeaderAction
							label={m.admin_model_list_remove({ model: name })}
							icon={X}
							tone="secondary"
							disabled={disabled || (!inherited && draft.length === 1)}
							onclick={() => (draft = draft.filter((entry) => entry !== id))}
						/>
					</div>
				</li>
			{/each}
		</ol>
	{/if}

	<div class="flex flex-wrap items-center gap-2 pt-3">
		{#if full}
			<p class="type-label text-ink-secondary">
				<NumText text={m.admin_model_list_max({ count: MAX_LISTED_MODELS })} />
			</p>
		{:else}
			<DropdownMenu.Root>
				<DropdownMenu.Trigger {disabled}>
					{#snippet child({ props })}
						<Button {...props} variant="outline" size="sm">
							<Plus />
							{m.admin_model_list_add()}
						</Button>
					{/snippet}
				</DropdownMenu.Trigger>
				<DropdownMenu.Content align="start" class="max-w-[min(24rem,calc(100vw-3rem))]">
					{#each groups as group (group.provider)}
						<DropdownMenu.Group>
							<DropdownMenu.GroupHeading>
								{modelProviderLabel(group.provider)}
							</DropdownMenu.GroupHeading>
							{#each group.models as model (model.id)}
								<DropdownMenu.Item onSelect={() => (draft = [...draft, model.id])}>
									<div class="flex min-w-0 flex-col">
										<span>{model.label}</span>
										<span class="text-xs text-ink-secondary">
											<NumText text={detailText(model)} />
										</span>
									</div>
								</DropdownMenu.Item>
							{/each}
						</DropdownMenu.Group>
					{/each}
				</DropdownMenu.Content>
			</DropdownMenu.Root>
		{/if}
		{#if inherited && draft.length > 0}
			<Button variant="ghost" size="sm" {disabled} onclick={() => (draft = [])}>
				{inherited.resetLabel}
			</Button>
		{/if}
		{#if dirty}
			<div class="ml-auto flex gap-2">
				<Button
					variant="outline"
					size="sm"
					{disabled}
					onclick={() => (draft = stored ? stored.split('\n') : [])}
				>
					{m.cancel()}
				</Button>
				<Button size="sm" {disabled} onclick={() => onSave(draft)}>
					{m.admin_model_list_save()}
				</Button>
			</div>
		{/if}
	</div>
	<p class="sr-only" aria-live="polite">{announcement}</p>
</div>
