<script lang="ts">
	import { SortableList } from '@rodrigodagostino/svelte-sortable-list';
	import { autoScroll } from '@rodrigodagostino/svelte-sortable-list/modules';
	import Ellipsis from '@lucide/svelte/icons/ellipsis';
	import GripVertical from '@lucide/svelte/icons/grip-vertical';
	import { ResponsiveModal } from '$lib/components/ui/responsive-modal/index.js';
	import { Button } from '$lib/components/ui/button/index.js';
	import * as DropdownMenu from '$lib/components/ui/dropdown-menu/index.js';
	import { setCount } from '$lib/training/format';
	import type { Library } from '$lib/training/library.svelte';
	import type { TrainingItem } from '$lib/training/types';
	import type { WorkoutEvent, WorkoutState } from '$lib/training/workout-session';
	import { cn } from '$lib/utils';
	import * as m from '$lib/paraglide/messages';

	type Props = {
		open: boolean;
		workout: WorkoutState;
		library: Library;
		currentItemId: string | null;
		onEvent: (event: WorkoutEvent) => void;
		onAdd: () => void;
		onSwap: (itemId: string) => void;
	};

	let {
		open = $bindable(false),
		workout,
		library,
		currentItemId,
		onEvent,
		onAdd,
		onSwap
	}: Props = $props();

	const items = $derived(workout.doc.items);

	const progress = (item: TrainingItem) => {
		const closed = item.sets.filter((s) => s.status !== 'open').length;
		return closed === 0 ? setCount(item.sets.length) : `${closed} / ${item.sets.length}`;
	};
	const hasOpen = (item: TrainingItem) => item.sets.some((s) => s.status === 'open');

	const joinNext = (index: number) => {
		const [item, next] = [items[index], items[index + 1]];
		const group = item.group ?? next.group ?? crypto.randomUUID();
		onEvent({ type: 'setGroup', itemId: item.id, group });
		onEvent({ type: 'setGroup', itemId: next.id, group });
	};
	const leaveGroup = (item: TrainingItem) => {
		const others = items.filter((other) => other.group === item.group && other.id !== item.id);
		onEvent({ type: 'setGroup', itemId: item.id, group: null });
		if (others.length === 1) onEvent({ type: 'setGroup', itemId: others[0].id, group: null });
	};
	const onSort = (event: SortableList.RootEvents['ondragend']) => {
		const { draggedItemIndex, targetItemIndex, isCanceled } = event;
		if (isCanceled || targetItemIndex === null || targetItemIndex === draggedItemIndex) return;
		onEvent({ type: 'moveItem', itemId: items[draggedItemIndex].id, toIndex: targetItemIndex });
	};
</script>

{#snippet footer()}
	<Button size="lg" class="w-full" onclick={onAdd}>{m.training_add_exercise()}</Button>
{/snippet}

<ResponsiveModal bind:open title={m.training_all_exercises()} width="narrow" {footer}>
	<SortableList.Root gap={0} modules={[autoScroll()]} ondragend={onSort}>
		{#each items as item, index (item.id)}
			{@const name = library.nameOf(item.exerciseId, item.name)}
			{@const current = item.id === currentItemId}
			<SortableList.Item id={item.id} {index}>
				<div
					class={cn(
						'flex min-h-15 items-center gap-1 border-b border-hairline bg-ground',
						item.group && 'border-l-2 border-l-ink pl-3'
					)}
				>
					<SortableList.Handle>
						<span
							class="-ml-2.5 flex size-11 cursor-grab items-center justify-center text-ink-tertiary"
							aria-label={m.training_reorder({ name })}
						>
							<GripVertical class="size-[18px]" />
						</span>
					</SortableList.Handle>
					<button
						type="button"
						class="flex min-w-0 flex-1 flex-col gap-[3px] self-stretch rounded-md py-2 text-left transition-colors hover:bg-raised disabled:hover:bg-transparent"
						disabled={!hasOpen(item)}
						aria-current={current ? 'true' : undefined}
						onclick={() => {
							onEvent({ type: 'pick', itemId: item.id });
							open = false;
						}}
					>
						<span
							class={cn(
								'type-body break-words',
								hasOpen(item) ? 'text-ink' : 'text-ink-secondary',
								current && 'font-semibold'
							)}>{name}</span
						>
						<span class="type-meta text-ink-secondary"
							>{progress(item)}{item.group ? ` · ${m.training_superset()}` : ''}</span
						>
					</button>
					<DropdownMenu.Root>
						<DropdownMenu.Trigger>
							{#snippet child({ props })}
								<Button
									{...props}
									variant="ghost"
									size="icon"
									class="-mr-2.5 text-ink-secondary"
									aria-label="{m.ledger_more_actions()}: {name}"
								>
									<Ellipsis class="size-5" />
								</Button>
							{/snippet}
						</DropdownMenu.Trigger>
						<DropdownMenu.Content align="end">
							{#if hasOpen(item)}
								<DropdownMenu.Item onSelect={() => onSwap(item.id)}
									>{m.training_swap()}</DropdownMenu.Item
								>
								<DropdownMenu.Item onSelect={() => onEvent({ type: 'skipItem', itemId: item.id })}
									>{m.training_skip_exercise()}</DropdownMenu.Item
								>
							{/if}
							{#if item.group}
								<DropdownMenu.Item onSelect={() => leaveGroup(item)}
									>{m.training_leave_superset()}</DropdownMenu.Item
								>
							{:else if index < items.length - 1 && item.mode !== 'cardio' && items[index + 1].mode !== 'cardio'}
								<DropdownMenu.Item onSelect={() => joinNext(index)}
									>{m.training_superset_with_next()}</DropdownMenu.Item
								>
							{/if}
							<DropdownMenu.Item
								variant="destructive"
								onSelect={() => onEvent({ type: 'removeItem', itemId: item.id })}
								>{m.training_remove_exercise()}</DropdownMenu.Item
							>
						</DropdownMenu.Content>
					</DropdownMenu.Root>
				</div>
			</SortableList.Item>
		{/each}
	</SortableList.Root>
</ResponsiveModal>
