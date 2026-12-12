<script lang="ts">
	import { onMount, untrack } from 'svelte';
	import { page } from '$app/state';
	import { goto } from '$lib/i18n';
	import { browser } from '$app/env';
	import SupplementForm from '$lib/components/supplements/SupplementForm.svelte';
	import SupplementCheckRow from '$lib/components/supplements/SupplementCheckRow.svelte';
	import { scheduleLabel, timeOfDayLabel } from '$lib/components/supplements/schedule-label';
	import { isSupplementDueOnDay } from '$lib/utils/supplements';
	import { ResponsiveModal } from '$lib/components/ui/responsive-modal/index.js';
	import { Button } from '$lib/components/ui/button/index.js';
	import { Switch } from '$lib/components/ui/switch/index.js';
	import DeleteButton from '$lib/components/ui/delete-button.svelte';
	import ScreenHeader from '$lib/components/ledger/ScreenHeader.svelte';
	import HeaderAction from '$lib/components/ledger/HeaderAction.svelte';
	import LedgerSection from '$lib/components/ledger/LedgerSection.svelte';
	import SectionAction from '$lib/components/ledger/SectionAction.svelte';
	import HeroNumber from '$lib/components/ledger/HeroNumber.svelte';
	import LedgerRow from '$lib/components/ledger/LedgerRow.svelte';
	import EmptyState from '$lib/components/ledger/EmptyState.svelte';
	import Plus from '@lucide/svelte/icons/plus';
	import Pencil from '@lucide/svelte/icons/pencil';
	import History from '@lucide/svelte/icons/history';
	import type { SupplementPayload } from '$lib/components/supplements/SupplementForm.svelte';
	import { supplementService } from '$lib/services/supplement-service.svelte';
	import { useLiveQuery } from '$lib/db/live.svelte';
	import type { DexieSupplement } from '$lib/db/types';
	import { today } from '$lib/utils/dates';
	import * as m from '$lib/paraglide/messages';

	const date = today();
	const formId = 'supplement-form';

	const allSupplements = useLiveQuery(
		() => supplementService.supplements(true),
		[] as DexieSupplement[]
	);
	const checklistQuery = useLiveQuery(() => supplementService.checklist(date), []);

	const supplements = $derived(allSupplements.value);
	const checklist = $derived(checklistQuery.value);
	const inactive = $derived(supplements.filter((s) => !s.isActive));
	const notDue = $derived(supplements.filter((s) => s.isActive && !isSupplementDueOnDay(s, date)));
	const takenCount = $derived(checklist.filter((c) => c.taken).length);

	let showForm = $state(false);
	let editingSupplement: DexieSupplement | null = $state(null);
	let formValid = $state(false);

	const createSupplement = async (payload: SupplementPayload) => {
		await supplementService.create(payload);
		showForm = false;
		supplementService.refreshChecklist(date);
	};

	const updateSupplement = async (payload: SupplementPayload) => {
		if (!editingSupplement) return;
		await supplementService.update(editingSupplement.id, payload);
		editingSupplement = null;
		showForm = false;
		supplementService.refreshChecklist(date);
	};

	const deleteSupplement = async (id: string) => {
		await supplementService.delete(id);
		showForm = false;
		editingSupplement = null;
	};

	const toggleActive = async (supplement: DexieSupplement) => {
		await supplementService.update(supplement.id, { isActive: !supplement.isActive });
		supplementService.refreshChecklist(date);
	};

	const toggleTaken = async (supplementId: string, taken: boolean) => {
		if (taken) await supplementService.log(supplementId, date);
		else await supplementService.unlog(supplementId, date);
	};

	const openCreate = () => {
		editingSupplement = null;
		showForm = true;
	};

	const openEdit = (supplement: DexieSupplement) => {
		editingSupplement = supplement;
		showForm = true;
	};

	const openEditById = (id: string) => {
		const target = supplements.find((s) => s.id === id);
		if (target) openEdit(target);
	};

	onMount(() => {
		supplementService.refresh();
		supplementService.refreshChecklist(date);
	});

	// Opened from the reminders view via /supplements?edit=<id>.
	$effect(() => {
		if (!browser) return;
		const editId = page.url.searchParams.get('edit');
		if (!editId || untrack(() => showForm)) return;
		const target = supplements.find((s) => s.id === editId);
		if (!target) return;
		openEdit(target);
		goto('/supplements', { replace: true });
	});

	// Morning first, anytime last.
	const timeOrder = ['morning', 'noon', 'evening'];
	const orderedChecklist = $derived(
		[...checklist].sort((a, b) => {
			const ai = timeOrder.indexOf(a.supplement.timeOfDay ?? '');
			const bi = timeOrder.indexOf(b.supplement.timeOfDay ?? '');
			return (ai < 0 ? timeOrder.length : ai) - (bi < 0 ? timeOrder.length : bi);
		})
	);
</script>

<svelte:head>
	<title>{m.supplements_title()} — {m.app_title()}</title>
</svelte:head>

{#snippet formFooter()}
	<Button type="submit" form={formId} size="lg" class="w-full" disabled={!formValid}>
		{m.supplements_save()}
	</Button>
{/snippet}

{#snippet formActions()}
	{#if editingSupplement}
		{@const target = editingSupplement}
		<DeleteButton
			onDelete={() => deleteSupplement(target.id)}
			title={m.supplements_delete()}
			description={m.supplements_delete_confirm()}
		/>
	{/if}
{/snippet}

<div class="flex flex-col gap-[22px]">
	<ScreenHeader title={m.supplements_title()}>
		{#snippet actions()}
			<HeaderAction
				label={m.supplements_history_title()}
				icon={History}
				href="/supplements/history"
			/>
			<HeaderAction label={m.supplements_add()} icon={Plus} tone="accent" onclick={openCreate} />
		{/snippet}
	</ScreenHeader>

	{#if supplements.length === 0}
		<EmptyState title={m.supplements_empty()} message={m.ledger_day_supplements_hint()}>
			{#snippet actions()}
				<Button onclick={openCreate}>{m.supplements_add()}</Button>
			{/snippet}
		</EmptyState>
	{:else}
		<div class="grid gap-x-14 gap-y-[22px] lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
			<div class="flex min-w-0 flex-col gap-[22px]">
				{#if checklist.length > 0}
					<HeroNumber
						value="{takenCount}/{checklist.length}"
						unit={m.ledger_day_taken_today()}
						size="figure"
						tone="ink"
						progress={takenCount / checklist.length}
						barClass="bg-positive"
						progressLabel={m.ledger_day_taken_today()}
						progressText={m.dashboard_supplements_progress({
							taken: String(takenCount),
							total: String(checklist.length)
						})}
					/>
				{/if}

				<LedgerSection title={m.ledger_day_todays_checklist()} id="supplements-checklist">
					{#snippet trailing()}
						<SectionAction label={m.supplements_add()} icon={Plus} onclick={openCreate} />
					{/snippet}
					{#each orderedChecklist as item (item.supplement.id)}
						<SupplementCheckRow
							supplement={item.supplement}
							taken={item.taken}
							onToggle={(taken) => toggleTaken(item.supplement.id, taken)}
							onEdit={() => openEditById(item.supplement.id)}
						/>
					{:else}
						<p
							class="type-label flex min-h-10 items-center border-b border-hairline text-ink-secondary"
						>
							{m.ledger_day_nothing_due()}
						</p>
					{/each}
				</LedgerSection>

				{#if notDue.length > 0}
					<LedgerSection title={m.ledger_day_not_due_today()} id="supplements-not-due">
						{#each notDue as supplement (supplement.id)}
							<LedgerRow
								label={supplement.name}
								caption={[
									scheduleLabel(supplement.scheduleType, supplement.scheduleDays),
									timeOfDayLabel(supplement.timeOfDay)
								]
									.filter(Boolean)
									.join(' · ')}
								labelSize="body"
								class="min-h-15"
							>
								{#snippet trailing()}
									<button
										type="button"
										class="flex size-11 items-center justify-center rounded-lg text-ink-secondary transition-colors hover:bg-raised hover:text-ink"
										aria-label={m.ledger_day_edit_item({ name: supplement.name })}
										onclick={() => openEdit(supplement)}
									>
										<Pencil class="size-[18px]" />
									</button>
								{/snippet}
							</LedgerRow>
						{/each}
					</LedgerSection>
				{/if}
			</div>

			{#if inactive.length > 0}
				<div class="flex min-w-0 flex-col gap-[22px]">
					<LedgerSection title={m.supplements_inactive()} id="supplements-inactive">
						{#each inactive as supplement (supplement.id)}
							<LedgerRow
								label={supplement.name}
								caption={[
									scheduleLabel(supplement.scheduleType, supplement.scheduleDays),
									timeOfDayLabel(supplement.timeOfDay)
								]
									.filter(Boolean)
									.join(' · ')}
								labelSize="body"
								class="min-h-15"
							>
								{#snippet trailing()}
									<div class="flex items-center gap-1">
										<Switch
											checked={supplement.isActive}
											onCheckedChange={() => toggleActive(supplement)}
											aria-label={m.ledger_day_activate({ name: supplement.name })}
										/>
										<button
											type="button"
											class="flex size-11 items-center justify-center rounded-lg text-ink-secondary transition-colors hover:bg-raised hover:text-ink"
											aria-label={m.ledger_day_edit_item({ name: supplement.name })}
											onclick={() => openEdit(supplement)}
										>
											<Pencil class="size-[18px]" />
										</button>
									</div>
								{/snippet}
							</LedgerRow>
						{/each}
					</LedgerSection>
				</div>
			{/if}
		</div>
	{/if}
</div>

<ResponsiveModal
	bind:open={showForm}
	title={editingSupplement ? m.supplements_edit() : m.supplements_add()}
	eyebrow={editingSupplement?.name}
	footer={formFooter}
	actions={formActions}
>
	{#key editingSupplement?.id ?? 'new'}
		<SupplementForm
			id={formId}
			supplement={editingSupplement}
			bind:valid={formValid}
			onSave={editingSupplement ? updateSupplement : createSupplement}
		/>
	{/key}
</ResponsiveModal>
