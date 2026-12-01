<script lang="ts">
	import { onMount } from 'svelte';
	import ReminderForm, {
		type ReminderPayload
	} from '$lib/components/reminders/ReminderForm.svelte';
	import { ResponsiveModal } from '$lib/components/ui/responsive-modal/index.js';
	import { Button, buttonVariants } from '$lib/components/ui/button/index.js';
	import { Switch } from '$lib/components/ui/switch/index.js';
	import * as AlertDialog from '$lib/components/ui/alert-dialog/index.js';
	import LedgerSection from '$lib/components/ledger/LedgerSection.svelte';
	import SectionAction from '$lib/components/ledger/SectionAction.svelte';
	import SettingRow from '$lib/components/settings/SettingRow.svelte';
	import Plus from '@lucide/svelte/icons/plus';
	import Trash2 from '@lucide/svelte/icons/trash-2';
	import { reminderService } from '$lib/services/reminder-service.svelte';
	import { supplementService } from '$lib/services/supplement-service.svelte';
	import { mealTypeService } from '$lib/services/meal-type-service.svelte';
	import { useLiveQuery } from '$lib/db/live.svelte';
	import { db } from '$lib/db';
	import { liveQuery } from 'dexie';
	import { mealLabel } from '$lib/utils/meal-label';
	import { cn } from '$lib/utils';
	import type { DexieReminder, DexieSupplement } from '$lib/db/types';
	import PushNotifications from '../PushNotifications.svelte';
	import * as m from '$lib/paraglide/messages';

	// Sorted here: the service's orderBy('time') needs an index the local
	// reminders table does not have, so its query fails and the list stays empty.
	const allReminders = useLiveQuery(
		() =>
			liveQuery(async () =>
				(await db.reminders.toArray()).sort((a, b) => a.time.localeCompare(b.time))
			),
		[] as DexieReminder[]
	);
	const reminders = $derived(allReminders.value);

	const allSupplements = useLiveQuery(
		() => supplementService.supplements(true),
		[] as DexieSupplement[]
	);
	const supplementReminders = $derived(
		allSupplements.value.filter((s) => (s.reminderTimes?.length ?? 0) > 0)
	);

	let showForm = $state(false);
	let editingReminder: DexieReminder | null = $state(null);
	let formValid = $state(true);
	let confirmDelete = $state(false);
	// Remounts the form on every open so it starts from the reminder being edited.
	let formKey = $state(0);

	const kindLabels = {
		weight: () => m.reminders_kind_weight(),
		meal: () => m.reminders_kind_meal(),
		sleep: () => m.reminders_kind_sleep()
	} as const;

	const dayLabels = [
		m.supplements_day_sun,
		m.supplements_day_mon,
		m.supplements_day_tue,
		m.supplements_day_wed,
		m.supplements_day_thu,
		m.supplements_day_fri,
		m.supplements_day_sat
	];

	const formatWeekdays = (weekdays: number[]) =>
		weekdays.length === 7
			? m.reminders_every_day()
			: [...weekdays]
					.sort((a, b) => a - b)
					.map((d) => dayLabels[d]())
					.join(', ');

	const reminderCaption = (reminder: DexieReminder) => {
		const parts = [formatWeekdays(reminder.weekdays)];
		if (reminder.kind === 'meal' && reminder.mealType) parts.push(mealLabel(reminder.mealType));
		return parts.join(' · ');
	};

	const createReminder = async (payload: ReminderPayload) => {
		await reminderService.create(payload);
		showForm = false;
	};

	const updateReminder = async (payload: ReminderPayload) => {
		if (!editingReminder) return;
		await reminderService.update(editingReminder.id, payload);
		showForm = false;
	};

	const deleteReminder = async () => {
		if (!editingReminder) return;
		const id = editingReminder.id;
		confirmDelete = false;
		showForm = false;
		await reminderService.delete(id);
	};

	const toggleEnabled = async (reminder: DexieReminder) => {
		await reminderService.update(reminder.id, { enabled: !reminder.enabled });
	};

	const openAdd = () => {
		editingReminder = null;
		formKey += 1;
		showForm = true;
	};

	const openEdit = (reminder: DexieReminder) => {
		editingReminder = reminder;
		formKey += 1;
		showForm = true;
	};

	onMount(() => {
		reminderService.refresh();
		supplementService.refresh();
		mealTypeService.refresh();
	});
</script>

<div class="flex max-w-2xl flex-col gap-8">
	<LedgerSection title={m.ledger_settings_your_reminders()} id="reminders-list">
		{#snippet trailing()}
			<SectionAction label={m.reminders_add()} icon={Plus} onclick={openAdd} />
		{/snippet}
		{#if reminders.length === 0}
			<p class="type-body-dense border-b border-hairline py-3 text-ink-secondary">
				{m.reminders_empty()}
			</p>
		{:else}
			{#each reminders as reminder (reminder.id)}
				<SettingRow
					label={kindLabels[reminder.kind]()}
					description={reminderCaption(reminder)}
					value={reminder.time}
					mono
					ariaLabel={`${m.reminders_edit()}: ${kindLabels[reminder.kind]()}, ${reminder.time}`}
					onclick={() => openEdit(reminder)}
					class={cn(!reminder.enabled && '[&_.type-body]:text-ink-secondary')}
				>
					{#snippet control()}
						<Switch
							checked={reminder.enabled}
							aria-label={`${m.reminders_enabled()}: ${kindLabels[reminder.kind]()}, ${reminder.time}`}
							onCheckedChange={() => toggleEnabled(reminder)}
						/>
					{/snippet}
				</SettingRow>
			{/each}
		{/if}
	</LedgerSection>

	<LedgerSection title={m.reminders_supplements_title()} id="reminders-supplements">
		<p class="type-body-dense pt-3 pb-1 text-ink-secondary">{m.reminders_supplements_desc()}</p>
		{#if supplementReminders.length === 0}
			<p class="type-body-dense border-b border-hairline py-3 text-ink-secondary">
				{m.reminders_supplements_empty()}
			</p>
		{:else}
			{#each supplementReminders as supplement (supplement.id)}
				<SettingRow
					label={supplement.name}
					value={supplement.reminderTimes?.join(', ')}
					mono
					href={`/supplements?edit=${supplement.id}`}
					chevron
				/>
			{/each}
		{/if}
	</LedgerSection>

	<PushNotifications />
</div>

<ResponsiveModal
	bind:open={showForm}
	eyebrow={m.reminders_title()}
	title={editingReminder ? m.reminders_edit() : m.reminders_add()}
	width="narrow"
	openFull
>
	{#key formKey}
		<ReminderForm
			reminder={editingReminder}
			onSave={editingReminder ? updateReminder : createReminder}
			bind:valid={formValid}
		/>
	{/key}
	{#snippet footer()}
		{#if editingReminder}
			<Button
				variant="destructive"
				size="lg"
				class="shrink-0"
				onclick={() => (confirmDelete = true)}
				aria-label={m.reminders_delete()}
			>
				<Trash2 class="size-[18px]" />
				<span class="hidden sm:inline">{m.reminders_delete()}</span>
			</Button>
		{/if}
		<Button type="submit" form="reminder-form" size="lg" class="flex-1" disabled={!formValid}>
			{m.reminders_save()}
		</Button>
	{/snippet}
</ResponsiveModal>

<AlertDialog.Root bind:open={confirmDelete}>
	<AlertDialog.Content>
		<AlertDialog.Header>
			<AlertDialog.Title class="text-left">{m.reminders_delete()}</AlertDialog.Title>
			<AlertDialog.Description>{m.reminders_delete_confirm()}</AlertDialog.Description>
		</AlertDialog.Header>
		<AlertDialog.Footer>
			<AlertDialog.Cancel>{m.cancel()}</AlertDialog.Cancel>
			<AlertDialog.Action
				class={buttonVariants({ variant: 'destructive' })}
				onclick={(e) => {
					e.preventDefault();
					void deleteReminder();
				}}
			>
				<Trash2 class="size-4" />
				{m.reminders_delete()}
			</AlertDialog.Action>
		</AlertDialog.Footer>
	</AlertDialog.Content>
</AlertDialog.Root>
