<script lang="ts">
	import { Checkbox } from '$lib/components/ui/checkbox/index.js';
	import Pencil from '@lucide/svelte/icons/pencil';
	import { cn } from '$lib/utils';
	import NumText from '$lib/components/ledger/NumText.svelte';
	import { scheduleLabel, timeOfDayLabel, dosageSummary, ingredientList } from './schedule-label';
	import * as m from '$lib/paraglide/messages';

	type Props = {
		supplement: {
			name: string;
			timeOfDay: string | null;
			scheduleRule?: string | null;
			scheduleType?: string;
			scheduleDays?: number[] | null;
			ingredients?: { food: { name: string; ingredientsText?: string | null } }[];
		};
		taken: boolean;
		onToggle: (taken: boolean) => void;
		/** Shows a trailing pencil that opens the supplement's editor. */
		onEdit?: () => void;
	};

	let { supplement, taken, onToggle, onEdit }: Props = $props();

	const inputId = $props.id();
	const dosage = $derived(dosageSummary(supplement.ingredients));
	const caption = $derived(
		[
			supplement.scheduleRule || supplement.scheduleType
				? scheduleLabel({
						scheduleRule: supplement.scheduleRule,
						scheduleType: supplement.scheduleType ?? '',
						scheduleDays: supplement.scheduleDays ?? null
					})
				: null,
			timeOfDayLabel(supplement.timeOfDay)
		]
			.filter(Boolean)
			.join(' · ')
	);
	const contents = $derived(ingredientList(supplement.ingredients));
</script>

<!-- A check-list ledger row: the box, the name with its dosage, schedule and time below. -->
<div class="flex min-h-15 min-w-0 items-center gap-3 border-b border-hairline">
	<label
		for={inputId}
		class="-ml-2 flex min-w-0 flex-1 cursor-pointer items-center gap-4 self-stretch rounded-md py-2.5 pl-2 transition-colors hover:bg-raised"
	>
		<Checkbox
			id={inputId}
			class="size-5"
			checked={taken}
			onCheckedChange={(checked) => onToggle(checked === true)}
		/>
		<span class="flex min-w-0 flex-1 flex-col gap-[3px]">
			<span
				class={cn(
					'type-body min-w-0 break-words',
					taken ? 'text-ink-secondary line-through decoration-ink-tertiary' : 'text-ink'
				)}
			>
				{supplement.name}{#if dosage}<span class="type-label num ml-1.5 text-ink-secondary"
						>{dosage}</span
					>{/if}
			</span>
			{#if caption}
				<span class="type-label text-ink-secondary"><NumText text={caption} /></span>
			{/if}
			{#if contents}
				<span class="type-label num text-ink-secondary">{contents}</span>
			{/if}
		</span>
	</label>
	{#if onEdit}
		<button
			type="button"
			class="-mr-2.5 flex size-11 shrink-0 items-center justify-center rounded-lg text-ink-secondary transition-colors hover:bg-raised hover:text-ink"
			aria-label={m.ledger_day_edit_item({ name: supplement.name })}
			onclick={onEdit}
		>
			<Pencil class="size-[18px]" />
		</button>
	{/if}
</div>
