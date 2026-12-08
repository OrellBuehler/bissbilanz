<script lang="ts">
	import { page } from '$app/state';
	import { goto } from '$lib/i18n';
	import DayLog from '$lib/components/entries/DayLog.svelte';
	import DayPropertiesCard from '$lib/components/entries/DayPropertiesCard.svelte';
	import TodayHeadline from '$lib/components/dashboard/TodayHeadline.svelte';
	import ScreenHeader from '$lib/components/ledger/ScreenHeader.svelte';
	import HeaderAction from '$lib/components/ledger/HeaderAction.svelte';
	import * as DropdownMenu from '$lib/components/ui/dropdown-menu/index.js';
	import { ResponsiveModal } from '$lib/components/ui/responsive-modal/index.js';
	import { Calendar } from '$lib/components/ui/calendar/index.js';
	import ChevronLeft from '@lucide/svelte/icons/chevron-left';
	import ChevronRight from '@lucide/svelte/icons/chevron-right';
	import Ellipsis from '@lucide/svelte/icons/ellipsis';
	import * as Sentry from '@sentry/sveltekit';
	import { toast } from 'svelte-sonner';
	import { parseDate, type DateValue } from '@internationalized/date';
	import { shiftDate, today } from '$lib/utils/dates';
	import { headerDayLabel, shortDate } from '$lib/utils/ledger-dates';
	import { adjustGoalsForActivity } from '$lib/utils/activity-goals';
	import type { MacroTotals } from '$lib/utils/nutrition';
	import * as m from '$lib/paraglide/messages';
	import { entryService } from '$lib/services/entry-service.svelte';
	import { mealTypeService } from '$lib/services/meal-type-service.svelte';
	import { goalsService } from '$lib/services/goals-service.svelte';
	import { preferencesService } from '$lib/services/preferences-service.svelte';
	import { dayPropertiesService } from '$lib/services/day-properties-service.svelte';
	import { useLiveQuery } from '$lib/db/live.svelte';

	const date = $derived(page.params.date ?? '');
	let scanModalOpen = $state(false);
	let copyOpen = $state(false);
	let copying = $state(false);
	let totals: MacroTotals = $state({ calories: 0, protein: 0, carbs: 0, fat: 0, fiber: 0 });

	const goalsQuery = useLiveQuery(() => goalsService.goals(), undefined);
	const prefsQuery = useLiveQuery(() => preferencesService.preferences(), undefined);
	const dayPropsQuery = useLiveQuery(() => dayPropertiesService.watch(date), undefined);
	const goals = $derived(
		adjustGoalsForActivity(
			goalsQuery.value ?? null,
			dayPropsQuery.value?.activityCalories ?? null,
			{
				enabled: prefsQuery.value?.activityGoalAdjustment ?? false,
				creditPercent: prefsQuery.value?.activityCreditPercent ?? 100
			}
		)
	);

	// Only days strictly before this one can be copied from — matches the
	// "copy a past day" framing shown to the user.
	const copyMaxValue = $derived(parseDate(shiftDate(date, -1)));

	const title = $derived.by(() => {
		const t = today();
		if (date === t) return m.dashboard_today();
		if (date === shiftDate(t, -1)) return m.dashboard_yesterday();
		if (date === shiftDate(t, 1)) return m.dashboard_tomorrow();
		return shortDate(date);
	});

	$effect(() => {
		if (date) {
			entryService.refresh(date);
			mealTypeService.refresh();
		}
	});

	$effect(() => {
		void goalsService.refresh();
		void preferencesService.refresh();
	});

	const navigate = (iso: string) => goto(`/history/${iso}`, { replace: true });

	const copyFromDay = async (value: DateValue | undefined) => {
		if (!value) return;
		copyOpen = false;
		const fromDate = value.toString();
		copying = true;
		try {
			const copied = await entryService.copyEntries(fromDate, date);
			if (copied.length > 0) {
				toast.success(m.history_copy_day_success({ count: copied.length }));
			} else {
				toast.info(m.history_copy_day_empty());
			}
		} catch (err) {
			Sentry.captureException(err, { extra: { fromDate, toDate: date } });
			toast.error(m.history_copy_day_failed());
		} finally {
			copying = false;
		}
	};
</script>

<svelte:head>
	<title>{headerDayLabel(date)} — {m.app_title()}</title>
</svelte:head>

<div class="flex flex-col gap-[22px]">
	<ScreenHeader
		eyebrow={headerDayLabel(date)}
		{title}
		backHref="/history"
		backLabel={m.history_back()}
	>
		{#snippet actions()}
			<HeaderAction
				label={m.dashboard_previous_day()}
				icon={ChevronLeft}
				onclick={() => navigate(shiftDate(date, -1))}
			/>
			<HeaderAction
				label={m.dashboard_next_day()}
				icon={ChevronRight}
				onclick={() => navigate(shiftDate(date, 1))}
			/>
			<DropdownMenu.Root>
				<DropdownMenu.Trigger>
					{#snippet child({ props })}
						<HeaderAction {...props} label={m.ledger_more_actions()} icon={Ellipsis} />
					{/snippet}
				</DropdownMenu.Trigger>
				<DropdownMenu.Content align="end" class="min-w-56">
					<DropdownMenu.Item disabled={copying} onclick={() => (copyOpen = true)}>
						{m.history_copy_day_button()}
					</DropdownMenu.Item>
					<DropdownMenu.Item onclick={() => (scanModalOpen = true)}>
						{m.dashboard_scan()}
					</DropdownMenu.Item>
				</DropdownMenu.Content>
			</DropdownMenu.Root>
		{/snippet}
	</ScreenHeader>

	<ResponsiveModal
		bind:open={copyOpen}
		title={m.history_copy_day_button()}
		eyebrow={headerDayLabel(date)}
		width="narrow"
	>
		<div class="flex justify-center">
			<Calendar type="single" maxValue={copyMaxValue} onValueChange={copyFromDay} />
		</div>
	</ResponsiveModal>

	<div class="grid gap-x-14 gap-y-[22px] xl:grid-cols-[minmax(0,1fr)_minmax(0,22rem)]">
		<div class="flex min-w-0 flex-col gap-[22px]">
			{#if !goalsQuery.loading && !prefsQuery.loading}
				<TodayHeadline
					{totals}
					{goals}
					activityBonus={goals?.activityBonus ?? 0}
					figure={prefsQuery.value?.todayHeroFigure}
				/>
			{/if}
			<DayLog
				{date}
				bind:scanModalOpen
				showDayProperties={false}
				onTotalsChange={(t) => (totals = t)}
			/>
		</div>
		<div class="flex min-w-0 flex-col gap-[22px]">
			<DayPropertiesCard {date} />
		</div>
	</div>
</div>
