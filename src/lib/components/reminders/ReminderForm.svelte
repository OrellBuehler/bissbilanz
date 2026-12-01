<script lang="ts">
	import { Input } from '$lib/components/ui/input/index.js';
	import { Switch } from '$lib/components/ui/switch/index.js';
	import SettingChoiceRow from '$lib/components/settings/SettingChoiceRow.svelte';
	import SettingRow from '$lib/components/settings/SettingRow.svelte';
	import { useLiveQuery } from '$lib/db/live.svelte';
	import { mealTypeService } from '$lib/services/meal-type-service.svelte';
	import { DEFAULT_MEAL_TYPES } from '$lib/utils/meals';
	import { mealLabel } from '$lib/utils/meal-label';
	import { cn } from '$lib/utils';
	import type { DexieCustomMealType, DexieReminder } from '$lib/db/types';
	import * as m from '$lib/paraglide/messages';

	export type ReminderKind = 'weight' | 'meal' | 'sleep';

	export type ReminderPayload = {
		kind: ReminderKind;
		mealType?: string | null;
		time: string;
		weekdays: number[];
		enabled: boolean;
	};

	let {
		reminder,
		onSave,
		formId = 'reminder-form',
		valid = $bindable(true)
	}: {
		reminder?: DexieReminder | null;
		onSave: (payload: ReminderPayload) => void;
		/** The form's id, for a submit button outside it (the sheet's bottom bar). */
		formId?: string;
		valid?: boolean;
	} = $props();

	const customMealTypes = useLiveQuery(
		() => mealTypeService.mealTypes(),
		[] as DexieCustomMealType[]
	);

	const mealTypeOptions = $derived([
		...DEFAULT_MEAL_TYPES,
		...customMealTypes.value.map((mt) => mt.name)
	]);

	// svelte-ignore state_referenced_locally
	let kind = $state<ReminderKind>(reminder?.kind ?? 'weight');
	// svelte-ignore state_referenced_locally
	let mealType = $state(reminder?.mealType ?? mealTypeOptions[0] ?? 'Breakfast');
	// svelte-ignore state_referenced_locally
	let time = $state(reminder?.time ?? '08:00');
	// svelte-ignore state_referenced_locally
	let weekdays = $state<number[]>(reminder?.weekdays ?? [0, 1, 2, 3, 4, 5, 6]);
	// svelte-ignore state_referenced_locally
	let enabled = $state(reminder?.enabled ?? true);

	const kindOptions: { value: ReminderKind; label: () => string }[] = [
		{ value: 'weight', label: () => m.reminders_kind_weight() },
		{ value: 'meal', label: () => m.reminders_kind_meal() },
		{ value: 'sleep', label: () => m.reminders_kind_sleep() }
	];

	const dayLabels = [
		m.supplements_day_sun,
		m.supplements_day_mon,
		m.supplements_day_tue,
		m.supplements_day_wed,
		m.supplements_day_thu,
		m.supplements_day_fri,
		m.supplements_day_sat
	];

	const toggleDay = (day: number) => {
		if (weekdays.includes(day)) {
			weekdays = weekdays.filter((d) => d !== day);
		} else {
			weekdays = [...weekdays, day].sort((a, b) => a - b);
		}
	};

	const timeRe = /^([01]\d|2[0-3]):[0-5]\d$/;

	const isValid = $derived(
		timeRe.test(time) && weekdays.length > 0 && (kind !== 'meal' || mealType.trim().length > 0)
	);

	$effect(() => {
		valid = isValid;
	});

	const handleSubmit = (event: SubmitEvent) => {
		event.preventDefault();
		if (!isValid) return;
		onSave({
			kind,
			mealType: kind === 'meal' ? mealType : null,
			time,
			// A plain copy: IndexedDB cannot store the reactive proxy.
			weekdays: [...weekdays],
			enabled
		});
	};
</script>

<form id={formId} onsubmit={handleSubmit} class="flex flex-col">
	<SettingChoiceRow
		label={m.reminders_kind()}
		value={kind}
		options={kindOptions.map((k) => ({ value: k.value, label: k.label() }))}
		onChange={(v) => (kind = v as ReminderKind)}
		class="border-t border-hairline"
	/>

	{#if kind === 'meal'}
		<SettingChoiceRow
			label={m.reminders_meal_type()}
			value={mealType}
			options={mealTypeOptions.map((name) => ({ value: name, label: mealLabel(name) }))}
			onChange={(v) => (mealType = v)}
		/>
	{/if}

	<SettingRow label={m.reminders_time()} labelFor="reminder-time">
		{#snippet control()}
			<Input
				id="reminder-time"
				type="time"
				class="h-9 w-[7.5rem] px-2 sm:w-36"
				bind:value={time}
				required
			/>
		{/snippet}
	</SettingRow>

	<div class="flex flex-col gap-2.5 border-b border-hairline pt-4 pb-4">
		<p id="reminder-days-label" class="type-eyebrow text-ink-secondary">{m.reminders_weekdays()}</p>
		<div
			role="group"
			aria-labelledby="reminder-days-label"
			class="grid grid-cols-7 gap-[3px] rounded-[10px] border-[1.5px] border-ink p-[3px]"
		>
			{#each dayLabels as dayLabel, i (i)}
				{@const selected = weekdays.includes(i)}
				<button
					type="button"
					aria-pressed={selected}
					class={cn(
						'flex h-10 min-w-0 items-center justify-center rounded-[7px] text-[0.8125rem] transition-colors',
						selected ? 'bg-ink font-semibold text-on-ink' : 'font-medium text-ink hover:bg-raised'
					)}
					onclick={() => toggleDay(i)}
				>
					{dayLabel()}
				</button>
			{/each}
		</div>
	</div>

	<SettingRow label={m.reminders_enabled()} labelFor="reminder-enabled">
		{#snippet control()}
			<Switch id="reminder-enabled" checked={enabled} onCheckedChange={(v) => (enabled = v)} />
		{/snippet}
	</SettingRow>
</form>
