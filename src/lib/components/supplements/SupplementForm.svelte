<script lang="ts">
	import { Input } from '$lib/components/ui/input/index.js';
	import { Button } from '$lib/components/ui/button/index.js';
	import { Label } from '$lib/components/ui/label/index.js';
	import * as Select from '$lib/components/ui/select/index.js';
	import NumberInput from '$lib/components/shared/NumberInput.svelte';
	import { dosageUnitValues } from '$lib/supplement-units';
	import { today } from '$lib/utils/dates';
	import Plus from '@lucide/svelte/icons/plus';
	import X from '@lucide/svelte/icons/x';
	import { Switch } from '$lib/components/ui/switch/index.js';
	import LedgerRow from '$lib/components/ledger/LedgerRow.svelte';
	import SectionHeader from '$lib/components/ledger/SectionHeader.svelte';
	import SectionAction from '$lib/components/ledger/SectionAction.svelte';
	import ScheduleEditor from './ScheduleEditor.svelte';
	import {
		draftFromIngredient,
		emptyIngredient,
		ingredientHint,
		ingredientPayload,
		ingredientValid,
		type IngredientDraft,
		type IngredientPayload,
		type StoredIngredient
	} from './ingredient-draft';
	import {
		initialScheduleState,
		scheduleStateValid,
		schedulePayload,
		type SchedulePayload
	} from './schedule-editor';
	import * as m from '$lib/paraglide/messages';

	export type SupplementPayload = SchedulePayload & {
		name: string;
		timeOfDay?: 'morning' | 'noon' | 'evening' | null;
		/** Local wall-clock 'HH:MM' reminder times; only the mobile apps notify. */
		reminderTimes?: string[];
		isActive?: boolean;
		ingredients: IngredientPayload[];
	};

	type SupplementWithIngredients = {
		id: string;
		name: string;
		scheduleRule?: string | null;
		scheduleType: string;
		scheduleDays: number[] | null;
		scheduleStartDate: string | null;
		timeOfDay: string | null;
		reminderTimes?: string[] | null;
		isActive?: boolean;
		ingredients?: StoredIngredient[];
	};

	let {
		id,
		supplement,
		onSave,
		valid = $bindable(false)
	}: {
		/** Form id, so the Save button in the sheet's bottom bar can submit it. */
		id?: string;
		supplement?: SupplementWithIngredients | null;
		onSave: (payload: SupplementPayload) => void;
		/** Whether the form can be saved right now (for the outside Save button). */
		valid?: boolean;
	} = $props();

	const fieldId = $props.id();

	// svelte-ignore state_referenced_locally
	let name = $state(supplement?.name ?? '');
	// svelte-ignore state_referenced_locally
	let schedule = $state(initialScheduleState(supplement, today()));
	// svelte-ignore state_referenced_locally
	let timeOfDay = $state<'morning' | 'noon' | 'evening' | null>(
		(supplement?.timeOfDay as 'morning' | 'noon' | 'evening' | null) ?? null
	);

	// svelte-ignore state_referenced_locally
	let isActive = $state(supplement?.isActive ?? true);

	// svelte-ignore state_referenced_locally
	let reminderTimes = $state<string[]>(supplement?.reminderTimes ?? []);

	// svelte-ignore state_referenced_locally
	let ingredients = $state<IngredientDraft[]>(
		(supplement?.ingredients ?? []).map(draftFromIngredient)
	);

	// Always start with at least one ingredient row; supplements must have one.
	$effect(() => {
		if (ingredients.length === 0) {
			ingredients = [emptyIngredient()];
		}
	});

	const dosageUnits = dosageUnitValues;
	const timeOfDayOptions = [
		{ value: 'morning', label: () => m.supplements_time_morning() },
		{ value: 'noon', label: () => m.supplements_time_noon() },
		{ value: 'evening', label: () => m.supplements_time_evening() },
		{ value: '', label: () => m.supplements_time_anytime() }
	];

	const addIngredient = () => {
		ingredients = [...ingredients, emptyIngredient()];
	};

	const removeIngredient = (index: number) => {
		if (ingredients.length <= 1) return;
		ingredients = ingredients.filter((_, i) => i !== index);
	};

	const MAX_REMINDERS = 6;

	// Browser-side check only ($effect never runs during SSR); the settings page
	// owns the actual push state.
	let webPushOff = $state(false);
	$effect(() => {
		webPushOff = !('Notification' in window) || Notification.permission !== 'granted';
	});
	const timeRe = /^([01]\d|2[0-3]):[0-5]\d$/;
	// The time-of-day label is only a grouping header, but it is the best hint we have
	// for what clock time the user actually means, so it seeds the first row.
	const timeOfDayDefaults: Record<string, string> = {
		morning: '08:00',
		noon: '12:00',
		evening: '20:00'
	};

	const addReminderTime = () => {
		if (reminderTimes.length >= MAX_REMINDERS) return;
		const preferred = timeOfDayDefaults[timeOfDay ?? ''] ?? '08:00';
		const candidates = [preferred, '08:00', '12:00', '20:00'];
		const next = candidates.find((t) => !reminderTimes.includes(t)) ?? '08:00';
		reminderTimes = [...reminderTimes, next];
	};

	const removeReminderTime = (index: number) => {
		reminderTimes = reminderTimes.filter((_, i) => i !== index);
	};

	const isValid = $derived(
		name.trim().length > 0 &&
			ingredients.length > 0 &&
			ingredients.every(ingredientValid) &&
			scheduleStateValid(schedule) &&
			// Native type="time" enforces this, but a browser without support degrades to text.
			reminderTimes.every((t) => timeRe.test(t))
	);

	$effect(() => {
		valid = isValid;
	});

	const handleSubmit = (e: SubmitEvent) => {
		e.preventDefault();
		const scheduleFields = schedulePayload(schedule);
		if (!isValid || !scheduleFields) return;
		const payload: SupplementPayload = {
			name,
			isActive,
			...scheduleFields,
			timeOfDay: timeOfDay || null,
			ingredients: ingredients.map(ingredientPayload)
		};
		// Always sent, so removing the last row clears the stored times.
		payload.reminderTimes = [...new Set(reminderTimes)].sort();

		onSave(payload);
	};
</script>

<form {id} onsubmit={handleSubmit} class="flex flex-col gap-[22px] pb-2">
	<div class="grid gap-2">
		<Label for="{fieldId}-name">{m.supplements_name()}</Label>
		<Input id="{fieldId}-name" bind:value={name} required autocomplete="off" />
	</div>

	<LedgerRow labelSize="body" class="-mt-2 min-h-14">
		{#snippet labelContent()}
			<Label for="{fieldId}-active" class="type-body text-base leading-[1.4] font-normal text-ink">
				{m.supplements_active()}
			</Label>
		{/snippet}
		{#snippet valueContent()}
			<Switch id="{fieldId}-active" bind:checked={isActive} />
		{/snippet}
	</LedgerRow>

	<section class="flex flex-col" aria-labelledby="{fieldId}-schedule">
		<SectionHeader id="{fieldId}-schedule" title={m.supplements_schedule()} level={3} />
		<ScheduleEditor id="{fieldId}-schedule-editor" bind:value={schedule} />

		<LedgerRow labelSize="body" class="min-h-14">
			{#snippet labelContent()}
				<span id="{fieldId}-time" class="type-body text-ink">{m.supplements_time_of_day()}</span>
			{/snippet}
			{#snippet valueContent()}
				<Select.Root
					type="single"
					value={timeOfDay ?? ''}
					onValueChange={(v) => (timeOfDay = (v || null) as typeof timeOfDay)}
				>
					<Select.Trigger class="h-10 min-w-36" aria-labelledby="{fieldId}-time">
						<span
							>{timeOfDayOptions.find((o) => o.value === (timeOfDay ?? ''))?.label() ??
								m.supplements_time_anytime()}</span
						>
					</Select.Trigger>
					<Select.Content align="end">
						{#each timeOfDayOptions as opt}
							<Select.Item value={opt.value}>{opt.label()}</Select.Item>
						{/each}
					</Select.Content>
				</Select.Root>
			{/snippet}
		</LedgerRow>
	</section>

	<section class="flex flex-col" aria-labelledby="{fieldId}-reminders">
		<SectionHeader id="{fieldId}-reminders" title={m.supplements_reminders()} level={3}>
			{#snippet trailing()}
				<SectionAction
					label={m.supplements_add_reminder()}
					icon={Plus}
					disabled={reminderTimes.length >= MAX_REMINDERS}
					onclick={addReminderTime}
				/>
			{/snippet}
		</SectionHeader>
		{#each reminderTimes as _, i}
			<div class="flex min-h-14 items-center gap-2 border-b border-hairline py-2">
				<span class="type-body min-w-0 flex-1 text-ink">
					{m.supplements_reminder_time()}
				</span>
				<Input
					type="time"
					aria-label={m.supplements_reminder_time()}
					bind:value={reminderTimes[i]}
					class="h-10 w-32 font-mono"
				/>
				<Button
					type="button"
					variant="ghost"
					size="icon"
					class="-mr-2.5 text-destructive hover:text-destructive"
					aria-label={m.supplements_remove_reminder()}
					onclick={() => removeReminderTime(i)}
				>
					<X class="size-5" />
				</Button>
			</div>
		{:else}
			<p class="type-body flex min-h-12 items-center border-b border-hairline text-ink-secondary">
				{m.supplements_reminders_none()}
			</p>
		{/each}
		<p class="type-label pt-2.5 text-ink-secondary">{m.supplements_reminders_mobile_only()}</p>
		{#if reminderTimes.length > 0 && webPushOff}
			<p class="type-label pt-1 text-ink-secondary">
				<a class="font-medium text-ledger-accent hover:underline" href="/settings"
					>{m.supplements_reminders_enable_web()}</a
				>
			</p>
		{/if}
	</section>

	<section class="flex flex-col" aria-labelledby="{fieldId}-ingredients">
		<SectionHeader
			id="{fieldId}-ingredients"
			title="{m.supplements_ingredients()} ({ingredients.length})"
			level={3}
		>
			{#snippet trailing()}
				<SectionAction label={m.supplements_add_ingredient()} icon={Plus} onclick={addIngredient} />
			{/snippet}
		</SectionHeader>
		{#each ingredients as ing, i}
			{@const hint = ingredientHint(ing)}
			<div class="flex flex-col gap-2.5 border-b border-hairline pt-2 pb-4">
				<div class="flex min-h-11 items-center justify-between gap-2">
					<span class="type-eyebrow text-ink-secondary">
						{m.ledger_day_ingredient_n({ n: i + 1 })}
					</span>
					<Button
						type="button"
						variant="ghost"
						size="icon"
						class="-mr-2.5 text-ink-secondary"
						aria-label="{m.supplements_remove_ingredient()} · {m.ledger_day_ingredient_n({
							n: i + 1
						})}"
						disabled={ingredients.length <= 1}
						onclick={() => removeIngredient(i)}
					>
						<X class="size-5" />
					</Button>
				</div>
				<Input
					placeholder={m.supplements_ingredient_name()}
					aria-label="{m.supplements_ingredient_name()} {i + 1}"
					bind:value={ing.name}
					required
				/>
				<div class="flex items-center gap-2">
					<span class="type-body min-w-0 flex-1 text-ink">{m.supplements_dosage()}</span>
					<NumberInput
						bind:value={() => ing.dosage, (v) => (ing.dosage = v ?? 0)}
						required
						aria-label="{m.supplements_dosage()} {i + 1}"
						class="h-10 w-24 text-right font-mono"
					/>
					<Select.Root
						type="single"
						value={ing.dosageUnit}
						onValueChange={(v) => (ing.dosageUnit = v)}
					>
						<Select.Trigger
							class="h-10 w-auto min-w-24 font-mono"
							aria-label="{m.supplements_unit()} {i + 1}"
						>
							<span>{ing.dosageUnit}</span>
						</Select.Trigger>
						<Select.Content>
							{#each dosageUnits as unit}
								<Select.Item value={unit}>{unit}</Select.Item>
							{/each}
						</Select.Content>
					</Select.Root>
				</div>
				{#if hint?.kind === 'counts'}
					<p class="type-label text-ink-secondary">
						{m.ledger_day_ingredient_counts_as()}
						{#each hint.nutrients as nutrient, n (nutrient.name)}{n > 0 ? ', ' : ''}{nutrient.name}
							<span class="num whitespace-nowrap">{nutrient.amount}</span>{/each}
					</p>
				{:else if hint}
					<p class="type-label text-ink-secondary">{m.ledger_day_ingredient_not_counted()}</p>
				{/if}
			</div>
		{/each}
	</section>
</form>
