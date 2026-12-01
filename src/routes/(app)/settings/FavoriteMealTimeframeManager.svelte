<script lang="ts" module>
	export type AssignmentMode = 'time_based' | 'ask_meal';

	export type TimeframeDraft = {
		id: string;
		mealType: string;
		customMealTypeId: string | null;
		startTime: string;
		endTime: string;
	};
</script>

<script lang="ts">
	import { Button } from '$lib/components/ui/button/index.js';
	import { Input } from '$lib/components/ui/input/index.js';
	import * as DropdownMenu from '$lib/components/ui/dropdown-menu/index.js';
	import SectionAction from '$lib/components/ledger/SectionAction.svelte';
	import SettingChoiceRow from '$lib/components/settings/SettingChoiceRow.svelte';
	import SettingsSubheader from '$lib/components/settings/SettingsSubheader.svelte';
	import Plus from '@lucide/svelte/icons/plus';
	import Trash2 from '@lucide/svelte/icons/trash-2';
	import ChevronDown from '@lucide/svelte/icons/chevron-down';
	import { toast } from 'svelte-sonner';
	import * as Sentry from '@sentry/sveltekit';
	import { DEFAULT_MEAL_TYPES, validateFavoriteMealTimeframes } from '$lib/utils/meals';
	import { mealLabel } from '$lib/utils/meal-label';
	import { cn } from '$lib/utils';
	import * as m from '$lib/paraglide/messages';

	type Props = {
		mode: AssignmentMode;
		timeframes: TimeframeDraft[];
		mealTypes: Array<{ id: string; name: string; sortOrder: number }>;
		onSave: (config: {
			favoriteMealAssignmentMode: AssignmentMode;
			favoriteMealTimeframes: Array<Omit<TimeframeDraft, 'id'>>;
		}) => Promise<boolean>;
		/** Saves the assignment mode on its own, as soon as it is picked. */
		onModeChange: (mode: AssignmentMode) => void;
	};

	let {
		mode = $bindable(),
		timeframes = $bindable(),
		mealTypes,
		onSave,
		onModeChange
	}: Props = $props();

	let saving = $state(false);
	let dirty = $state(false);

	const mealTypeOptions = $derived([
		...DEFAULT_MEAL_TYPES.map((meal) => ({
			value: `default:${meal}`,
			label: mealLabel(meal),
			mealType: meal,
			customMealTypeId: null as string | null
		})),
		...mealTypes.map((meal) => ({
			value: `custom:${meal.id}`,
			label: meal.name,
			mealType: meal.name,
			customMealTypeId: meal.id
		}))
	]);

	const mealTypeSelectValue = (row: TimeframeDraft) =>
		row.customMealTypeId ? `custom:${row.customMealTypeId}` : `default:${row.mealType}`;

	const setRowMealSelection = (rowId: string, value: string) => {
		const selected = mealTypeOptions.find((opt) => opt.value === value);
		if (!selected) return;
		dirty = true;
		timeframes = timeframes.map((row) =>
			row.id === rowId
				? {
						...row,
						mealType: selected.mealType,
						customMealTypeId: selected.customMealTypeId
					}
				: row
		);
	};

	const validation = $derived.by(() => {
		const result = validateFavoriteMealTimeframes(
			timeframes.map((row) => ({
				mealType: row.mealType,
				startTime: row.startTime,
				endTime: row.endTime
			}))
		);
		if (result.valid) return { valid: true as const, message: '' };
		const messages = {
			'invalid-time': m.ledger_settings_timeframe_invalid_time(),
			'invalid-range': m.ledger_settings_timeframe_invalid_range(),
			overlap: m.ledger_settings_timeframe_overlap(),
			'missing-meal-type': m.ledger_settings_timeframe_missing_meal()
		};
		return { valid: false as const, message: messages[result.error] };
	});

	const overlappingRowIds = $derived.by(() => {
		const parsed = timeframes
			.map((row) => {
				const [sh, sm] = row.startTime.split(':');
				const [eh, em] = row.endTime.split(':');
				if (!/^\d{2}:\d{2}$/.test(row.startTime) || !/^\d{2}:\d{2}$/.test(row.endTime)) {
					return null;
				}
				const start = Number(sh) * 60 + Number(sm);
				const end = Number(eh) * 60 + Number(em);
				if (!Number.isFinite(start) || !Number.isFinite(end) || start >= end) return null;
				return { id: row.id, start, end };
			})
			.filter(Boolean) as Array<{ id: string; start: number; end: number }>;

		const overlaps = new Set<string>();
		for (let i = 0; i < parsed.length; i++) {
			for (let j = i + 1; j < parsed.length; j++) {
				const a = parsed[i];
				const b = parsed[j];
				if (a && b && a.start < b.end && b.start < a.end) {
					overlaps.add(a.id);
					overlaps.add(b.id);
				}
			}
		}
		return overlaps;
	});

	const createRow = (): TimeframeDraft => ({
		id: crypto.randomUUID(),
		mealType: 'Breakfast',
		customMealTypeId: null,
		startTime: '08:00',
		endTime: '10:00'
	});

	const addRow = () => {
		dirty = true;
		timeframes = [...timeframes, createRow()];
	};

	const updateRow = (rowId: string, patch: Partial<TimeframeDraft>) => {
		dirty = true;
		timeframes = timeframes.map((row) => (row.id === rowId ? { ...row, ...patch } : row));
	};

	const removeRow = (rowId: string) => {
		dirty = true;
		timeframes = timeframes.filter((row) => row.id !== rowId);
	};

	const save = async () => {
		if (!validation.valid) return;
		saving = true;
		try {
			const ok = await onSave({
				favoriteMealAssignmentMode: mode,
				favoriteMealTimeframes: timeframes.map((row) => ({
					mealType: row.mealType,
					customMealTypeId: row.customMealTypeId,
					startTime: row.startTime,
					endTime: row.endTime
				}))
			});
			if (ok) {
				dirty = false;
				toast.success(m.settings_saved(), { duration: 1500 });
			} else toast.error(m.settings_save_failed());
		} catch (err) {
			Sentry.captureException(err);
			toast.error(m.settings_save_failed());
		} finally {
			saving = false;
		}
	};

	// The windows only apply when favourites are assigned by time; saved ones
	// stay reachable in the other mode so a meal type can still be freed up.
	const showTimeframes = $derived(mode === 'time_based' || timeframes.length > 0);
</script>

<SettingChoiceRow
	label={m.settings_favorites_logging()}
	value={mode}
	options={[
		{ value: 'time_based', label: m.ledger_settings_favorite_auto() },
		{ value: 'ask_meal', label: m.ledger_settings_favorite_ask() }
	]}
	onChange={(value) => {
		mode = value as AssignmentMode;
		onModeChange(mode);
	}}
/>

{#if showTimeframes}
	<SettingsSubheader
		title={m.settings_auto_assignment_timeframes()}
		description={m.settings_auto_assignment_timeframes_desc()}
	>
		{#snippet trailing()}
			<SectionAction label={m.settings_add_timeframe()} icon={Plus} onclick={addRow} />
		{/snippet}
	</SettingsSubheader>

	{#if timeframes.length === 0}
		<p class="type-label border-b border-hairline py-3 text-ink-secondary">
			{m.settings_no_timeframes()}
		</p>
	{/if}

	{#each timeframes as row (row.id)}
		{@const overlapping = overlappingRowIds.has(row.id)}
		{@const mealName =
			mealTypeOptions.find((opt) => opt.value === mealTypeSelectValue(row))?.label ?? row.mealType}
		<div
			class="flex flex-wrap items-center gap-x-3 gap-y-1 border-b border-hairline py-1.5"
			data-overlapping={overlapping || undefined}
		>
			<DropdownMenu.Root>
				<DropdownMenu.Trigger>
					{#snippet child({ props })}
						<button
							{...props}
							type="button"
							aria-label={`${m.settings_timeframe_meal()}: ${mealName}`}
							class="-ml-2 flex h-11 min-w-0 shrink-0 grow basis-32 items-center gap-1.5 rounded-md px-2 text-left transition-colors hover:bg-raised data-[state=open]:bg-raised"
						>
							<span class="type-body min-w-0 truncate text-ink">{mealName}</span>
							<ChevronDown class="size-4 shrink-0 text-ink-secondary" />
						</button>
					{/snippet}
				</DropdownMenu.Trigger>
				<DropdownMenu.Content align="start" class="min-w-48">
					<DropdownMenu.RadioGroup
						value={mealTypeSelectValue(row)}
						onValueChange={(v) => setRowMealSelection(row.id, v)}
					>
						{#each mealTypeOptions as option (option.value)}
							<DropdownMenu.RadioItem value={option.value} class="text-[0.9375rem]">
								{option.label}
							</DropdownMenu.RadioItem>
						{/each}
					</DropdownMenu.RadioGroup>
				</DropdownMenu.Content>
			</DropdownMenu.Root>
			<div class="ml-auto flex shrink-0 items-center gap-1.5">
				<Input
					type="time"
					aria-label={m.settings_timeframe_from()}
					aria-invalid={overlapping || undefined}
					class={cn('h-9 w-[7.5rem] px-2 text-sm sm:w-36', overlapping && 'text-destructive')}
					value={row.startTime}
					oninput={(e) =>
						updateRow(row.id, {
							startTime: (e.currentTarget as HTMLInputElement).value
						})}
				/>
				<span class="text-ink-secondary" aria-hidden="true">–</span>
				<Input
					type="time"
					aria-label={m.settings_timeframe_to()}
					aria-invalid={overlapping || undefined}
					class={cn('h-9 w-[7.5rem] px-2 text-sm sm:w-36', overlapping && 'text-destructive')}
					value={row.endTime}
					oninput={(e) =>
						updateRow(row.id, {
							endTime: (e.currentTarget as HTMLInputElement).value
						})}
				/>
				<Button
					variant="ghost"
					size="icon"
					class="-mr-2.5 text-ink-secondary hover:text-destructive"
					aria-label={m.settings_timeframe_remove()}
					title={m.settings_timeframe_remove()}
					onclick={() => removeRow(row.id)}
				>
					<Trash2 class="size-[18px]" />
				</Button>
			</div>
		</div>
	{/each}

	{#if !validation.valid}
		<p class="type-label pt-2.5 text-destructive" role="alert">{validation.message}</p>
	{/if}

	{#if dirty}
		<div class="flex justify-end pt-3">
			<Button size="sm" onclick={save} disabled={saving || !validation.valid}>
				{saving ? m.settings_saving() : m.settings_save()}
			</Button>
		</div>
	{/if}
{/if}
