<script lang="ts">
	import * as Sentry from '@sentry/sveltekit';
	import { toast } from 'svelte-sonner';
	import Check from '@lucide/svelte/icons/check';
	import Ellipsis from '@lucide/svelte/icons/ellipsis';
	import Plus from '@lucide/svelte/icons/plus';
	import Share from '@lucide/svelte/icons/share';
	import * as DropdownMenu from '$lib/components/ui/dropdown-menu/index.js';
	import * as AlertDialog from '$lib/components/ui/alert-dialog/index.js';
	import { Button } from '$lib/components/ui/button/index.js';
	import ScreenHeader from '$lib/components/ledger/ScreenHeader.svelte';
	import HeaderAction from '$lib/components/ledger/HeaderAction.svelte';
	import OutlinedField from '$lib/components/ledger/OutlinedField.svelte';
	import SectionHeader from '$lib/components/ledger/SectionHeader.svelte';
	import SectionAction from '$lib/components/ledger/SectionAction.svelte';
	import EmptyState from '$lib/components/ledger/EmptyState.svelte';
	import NumText from '$lib/components/ledger/NumText.svelte';
	import ShoppingCreateSheet from '$lib/components/meal-plan/ShoppingCreateSheet.svelte';
	import ShoppingItemDialog from '$lib/components/meal-plan/ShoppingItemDialog.svelte';
	import { useLiveQuery } from '$lib/db/live.svelte';
	import { nameKey } from '$lib/meal-plan/food-match';
	import { groupShoppingItems } from '$lib/meal-plan/shopping';
	import { shoppingService } from '$lib/services/shopping-service.svelte';
	import {
		amountText,
		categoryTitle,
		openUseRange,
		shareText,
		usesCaption
	} from '$lib/utils/meal-plan-view';
	import { rangeText } from '$lib/utils/ledger-dates';
	import { cn } from '$lib/utils';
	import type { DexieShoppingItem } from '$lib/db/types';
	import * as m from '$lib/paraglide/messages';

	const itemsQuery = useLiveQuery(() => shoppingService.items(), [] as DexieShoppingItem[]);
	const items = $derived(itemsQuery.value);
	const groups = $derived(
		groupShoppingItems(items).map((group) => ({
			...group,
			items: (group.items as DexieShoppingItem[]).toSorted((a, b) =>
				a.name.localeCompare(b.name, 'de')
			)
		}))
	);
	const open = $derived(items.filter((item) => !item.checked).length);
	const range = $derived(openUseRange(items));
	const eyebrow = $derived.by(() => {
		if (!range) return undefined;
		const { from, to } = rangeText(range.from, range.to);
		return m.shopping_period_range({ from, to });
	});

	let text = $state('');
	let field = $state<HTMLInputElement | null>(null);
	let createOpen = $state(false);
	let editOpen = $state(false);
	let editId = $state<string | null>(null);
	let clearOpen = $state(false);
	const editing = $derived(items.find((item) => item.id === editId) ?? null);

	$effect(() => {
		void shoppingService.refresh();
	});

	async function write(task: () => unknown) {
		try {
			await task();
		} catch (err) {
			Sentry.captureException(err, { extra: { context: 'shopping.write' } });
			toast.error(m.sync_error_item({ reason: String(err) }));
		}
	}

	function add(event: SubmitEvent) {
		event.preventDefault();
		const typed = text;
		text = '';
		field?.focus();
		void write(() => shoppingService.add(typed));
	}

	const toggle = (item: DexieShoppingItem) =>
		write(() => shoppingService.update(item.id, { checked: !item.checked }));

	const tickAll = (group: DexieShoppingItem[]) =>
		write(async () => {
			for (const item of group.filter((entry) => !entry.checked)) {
				await shoppingService.update(item.id, { checked: true });
			}
		});

	const have = (item: DexieShoppingItem) =>
		write(async () => {
			await shoppingService.setPref(nameKey(item.key), { pantry: true });
			await shoppingService.delete(item.id);
		});

	const removeAll = (rows: DexieShoppingItem[]) =>
		write(async () => {
			for (const item of rows) await shoppingService.delete(item.id);
		});

	function edit(item: DexieShoppingItem) {
		editId = item.id;
		editOpen = true;
	}

	async function share() {
		const body = shareText(groups);
		try {
			if (navigator.share) await navigator.share({ text: body });
			else {
				await navigator.clipboard.writeText(body);
				toast.success(m.shopping_copied());
			}
		} catch (err) {
			// Closing the share sheet is not a failure.
			if (err instanceof DOMException && err.name === 'AbortError') return;
			Sentry.captureException(err, { extra: { context: 'shopping.share' } });
			toast.error(m.shopping_share_failed());
		}
	}
</script>

<svelte:head>
	<title>{m.shopping_nav()} — {m.app_title()}</title>
</svelte:head>

<div class="mx-auto flex w-full max-w-2xl flex-col gap-[22px]">
	<ScreenHeader {eyebrow} title={m.shopping_nav()}>
		{#snippet actions()}
			<HeaderAction label={m.shopping_share()} icon={Share} disabled={open === 0} onclick={share} />
			<DropdownMenu.Root>
				<DropdownMenu.Trigger>
					{#snippet child({ props })}
						<HeaderAction {...props} label={m.shopping_menu()} icon={Ellipsis} />
					{/snippet}
				</DropdownMenu.Trigger>
				<DropdownMenu.Content align="end" class="min-w-60">
					<DropdownMenu.Item onclick={() => (createOpen = true)}>
						{m.shopping_create_from_plan()}
					</DropdownMenu.Item>
					<DropdownMenu.Item
						disabled={open === items.length}
						onclick={() => removeAll(items.filter((item) => item.checked))}
					>
						{m.shopping_remove_done()}
					</DropdownMenu.Item>
					<DropdownMenu.Item disabled={items.length === 0} onclick={() => (clearOpen = true)}>
						{m.shopping_clear()}
					</DropdownMenu.Item>
				</DropdownMenu.Content>
			</DropdownMenu.Root>
		{/snippet}
	</ScreenHeader>

	<form class="-mb-2.5 flex flex-col gap-2.5" onsubmit={add}>
		<OutlinedField
			icon={Plus}
			placeholder={m.shopping_add_placeholder()}
			label={m.shopping_add_placeholder()}
			maxlength={200}
			enterkeyhint="done"
			bind:value={text}
			bind:ref={field}
		/>
		{#if items.length > 0}
			<p class="type-label flex justify-between gap-3 text-ink-secondary">
				<span><NumText format={(v) => m.shopping_open_count({ value: v })} value={open} /></span>
				<span
					><NumText
						format={(v) => m.shopping_done_count({ value: v })}
						value={items.length - open}
					/></span
				>
			</p>
		{/if}
	</form>

	{#if items.length === 0 && !itemsQuery.loading}
		<EmptyState title={m.shopping_empty_title()}>
			{#snippet actions()}
				<Button variant="outline" onclick={() => (createOpen = true)}>
					{m.shopping_create_from_plan()}
				</Button>
			{/snippet}
		</EmptyState>
	{/if}

	{#each groups as group (group.category)}
		{@const title = categoryTitle(group.category)}
		<section class="flex flex-col" aria-label={title}>
			<SectionHeader {title}>
				{#snippet trailing()}
					{#if group.category.startsWith('order:') && group.items.some((item) => !item.checked)}
						<SectionAction label={m.shopping_ordered()} onclick={() => tickAll(group.items)}>
							{m.shopping_ordered()}
						</SectionAction>
					{/if}
				{/snippet}
			</SectionHeader>
			<ul class="flex flex-col">
				{#each group.items as item (item.id)}
					<li
						class="flex min-h-12 items-center gap-1 border-b border-hairline"
						oncontextmenu={(event) => {
							event.preventDefault();
							edit(item);
						}}
					>
						<button
							type="button"
							role="checkbox"
							aria-checked={item.checked}
							class="-ml-2 flex min-w-0 flex-1 items-center gap-3 self-stretch rounded-md py-2 pl-2 text-left hover:bg-raised"
							onclick={() => toggle(item)}
						>
							<span
								aria-hidden="true"
								class={cn(
									'flex size-5 shrink-0 items-center justify-center rounded-[5px] border-[1.5px]',
									item.checked
										? 'border-ink-secondary bg-ink-secondary text-on-ink'
										: 'border-ink-secondary bg-ground'
								)}
							>
								{#if item.checked}<Check class="size-3.5" strokeWidth={3} />{/if}
							</span>
							<span class="flex min-w-0 flex-1 flex-col gap-[3px]">
								<span
									class={cn(
										'type-body break-words',
										item.checked ? 'text-ink-tertiary line-through' : 'text-ink'
									)}>{item.name}</span
								>
								<span
									class={cn(
										'type-label break-words',
										item.checked ? 'text-ink-tertiary' : 'text-ink-secondary'
									)}><NumText text={usesCaption(item)} /></span
								>
							</span>
							<span
								class={cn(
									'type-row-value shrink-0 text-right',
									item.checked ? 'text-ink-tertiary' : 'text-ink-secondary'
								)}>{amountText(item)}</span
							>
						</button>
						<DropdownMenu.Root>
							<DropdownMenu.Trigger>
								{#snippet child({ props })}
									<HeaderAction
										{...props}
										class="-mr-3"
										tone="secondary"
										label={m.shopping_item_menu({ name: item.name })}
										icon={Ellipsis}
									/>
								{/snippet}
							</DropdownMenu.Trigger>
							<DropdownMenu.Content align="end" class="min-w-52">
								<DropdownMenu.Item onclick={() => edit(item)}>
									{m.shopping_edit()}
								</DropdownMenu.Item>
								{#if item.fromPlan}
									<DropdownMenu.Item onclick={() => have(item)}>
										{m.shopping_have()}
									</DropdownMenu.Item>
								{/if}
								<DropdownMenu.Item onclick={() => removeAll([item])}>
									{m.shopping_delete()}
								</DropdownMenu.Item>
							</DropdownMenu.Content>
						</DropdownMenu.Root>
					</li>
				{/each}
			</ul>
		</section>
	{/each}
</div>

<ShoppingCreateSheet bind:open={createOpen} />
<ShoppingItemDialog bind:open={editOpen} item={editing} />

<AlertDialog.Root bind:open={clearOpen}>
	<AlertDialog.Content>
		<AlertDialog.Header>
			<AlertDialog.Title>{m.shopping_clear_title()}</AlertDialog.Title>
			<AlertDialog.Description>{m.shopping_clear_text()}</AlertDialog.Description>
		</AlertDialog.Header>
		<AlertDialog.Footer>
			<AlertDialog.Cancel>{m.cancel()}</AlertDialog.Cancel>
			<AlertDialog.Action onclick={() => removeAll(items)}>{m.shopping_clear()}</AlertDialog.Action>
		</AlertDialog.Footer>
	</AlertDialog.Content>
</AlertDialog.Root>
