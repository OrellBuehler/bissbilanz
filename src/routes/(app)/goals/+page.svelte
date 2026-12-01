<script lang="ts">
	import { Button } from '$lib/components/ui/button/index.js';
	import { Input } from '$lib/components/ui/input/index.js';
	import { Slider } from '$lib/components/ui/slider/index.js';
	import { Switch } from '$lib/components/ui/switch/index.js';
	import MacroSliders from '$lib/components/MacroSliders.svelte';
	import ScreenHeader from '$lib/components/ledger/ScreenHeader.svelte';
	import LedgerSection from '$lib/components/ledger/LedgerSection.svelte';
	import LedgerRow from '$lib/components/ledger/LedgerRow.svelte';
	import { toast } from 'svelte-sonner';
	import * as Sentry from '@sentry/sveltekit';
	import { useLiveQuery } from '$lib/db/live.svelte';
	import { goalsService } from '$lib/services/goals-service.svelte';
	import { preferencesService } from '$lib/services/preferences-service.svelte';
	import { round2, parseDecimalInput, inputText, formatGrams } from '$lib/utils/number';
	import * as m from '$lib/paraglide/messages';

	let form = $state({
		calorieGoal: 2000,
		proteinGoal: 150,
		carbGoal: 220,
		fatGoal: 60,
		fiberGoal: 30
	});
	let targetWeight = $state('');
	let targetDate = $state('');
	let saving = $state(false);
	let macroValid = $state(true);
	let activityGoalAdjustment = $state(false);
	let activityCreditPercent = $state(100);

	// `targetWeight` is a raw text field (comma or dot decimals, parsed with
	// `parseDecimalInput` on save), so never call string methods on the state
	// directly — see `inputText`.
	const targetWeightText = $derived(inputText(targetWeight));

	const cachedGoals = useLiveQuery(() => goalsService.goals(), undefined);
	const cachedPrefs = useLiveQuery(() => preferencesService.preferences(), undefined);

	$effect(() => {
		goalsService.refresh();
		preferencesService.refresh();
	});

	$effect(() => {
		const g = cachedGoals.value;
		if (g) {
			form.calorieGoal = round2(g.calorieGoal ?? 2000);
			form.proteinGoal = round2(g.proteinGoal ?? 150);
			form.carbGoal = round2(g.carbGoal ?? 220);
			form.fatGoal = round2(g.fatGoal ?? 60);
			form.fiberGoal = round2(g.fiberGoal ?? 30);
			targetWeight = g.targetWeightKg != null ? String(round2(g.targetWeightKg)) : '';
			targetDate = g.targetDate ?? '';
		}
	});

	$effect(() => {
		if (form.fiberGoal > form.carbGoal) {
			form.fiberGoal = form.carbGoal;
		}
	});

	$effect(() => {
		const p = cachedPrefs.value;
		if (p) {
			activityGoalAdjustment = p.activityGoalAdjustment ?? false;
			activityCreditPercent = p.activityCreditPercent ?? 100;
		}
	});

	const clearTarget = () => {
		targetWeight = '';
		targetDate = '';
	};

	const toggleActivityAdjustment = async (checked: boolean) => {
		activityGoalAdjustment = checked;
		const ok = await preferencesService.update({ activityGoalAdjustment: checked });
		if (!ok) toast.error(m.goals_save_failed());
	};

	const commitActivityCreditPercent = async (value: number) => {
		activityCreditPercent = value;
		const ok = await preferencesService.update({ activityCreditPercent: value });
		if (!ok) toast.error(m.goals_save_failed());
	};

	const saveGoals = async () => {
		const kg = targetWeightText === '' ? null : parseDecimalInput(targetWeightText);
		if (kg != null && (isNaN(kg) || kg < 20 || kg > 500)) {
			toast.error(m.error_weight_range());
			return;
		}
		saving = true;
		try {
			const ok = await goalsService.save({
				...form,
				targetWeightKg: kg,
				targetDate: kg == null || targetDate === '' ? null : targetDate
			});
			if (ok) {
				toast.success(m.goals_saved());
			} else {
				toast.error(m.goals_save_failed());
			}
		} catch (err) {
			Sentry.captureException(err);
			toast.error(m.goals_save_failed());
		} finally {
			saving = false;
		}
	};
</script>

<svelte:head>
	<title>{m.goals_title()}</title>
</svelte:head>

<div class="mx-auto flex w-full max-w-[40rem] flex-col gap-8">
	<ScreenHeader title={m.goals_title()} />

	<LedgerSection title={m.ledger_insights_daily_goals()} id="daily-goals">
		<LedgerRow density="picker" labelSize="body">
			{#snippet labelContent()}
				<label for="calories" class="type-body text-ink">{m.goals_calories()}</label>
			{/snippet}
			{#snippet valueContent()}
				<div class="relative w-40">
					<Input
						id="calories"
						type="number"
						bind:value={form.calorieGoal}
						class="num pr-12 text-right text-ledger-accent"
					/>
					<span
						class="type-label pointer-events-none absolute top-1/2 right-3 -translate-y-1/2 text-ink-secondary"
						>kcal</span
					>
				</div>
			{/snippet}
		</LedgerRow>

		<MacroSliders
			calorieGoal={form.calorieGoal}
			bind:proteinGoal={form.proteinGoal}
			bind:carbGoal={form.carbGoal}
			bind:fatGoal={form.fatGoal}
			onValidChange={(v) => (macroValid = v)}
		/>

		<div class="flex touch-none flex-col gap-3 border-b border-hairline py-3">
			<div class="flex items-baseline justify-between gap-3">
				<label for="fiber-goal" class="type-body text-ink">{m.macro_fiber()}</label>
				<span class="type-row-value-large text-ink">{formatGrams(form.fiberGoal)} g</span>
			</div>
			<Slider
				id="fiber-goal"
				type="single"
				value={form.fiberGoal}
				min={0}
				max={form.carbGoal}
				step={1}
				class="[&_[data-slot=slider-range]]:bg-fiber"
				onValueChange={(v: number) => (form.fiberGoal = v)}
			/>
		</div>
	</LedgerSection>

	<LedgerSection title={m.goals_weight_target()} id="weight-target">
		<p class="type-label pt-2.5 pb-1 text-ink-secondary">{m.goals_weight_target_desc()}</p>
		<LedgerRow density="picker" labelSize="body">
			{#snippet labelContent()}
				<label for="target-weight" class="type-body text-ink">{m.goals_target_weight_label()}</label
				>
			{/snippet}
			{#snippet valueContent()}
				<Input
					id="target-weight"
					type="text"
					inputmode="decimal"
					placeholder="75.0"
					bind:value={targetWeight}
					class="num w-28 text-right"
				/>
			{/snippet}
		</LedgerRow>
		<LedgerRow density="picker" labelSize="body">
			{#snippet labelContent()}
				<label for="target-date" class="type-body text-ink">{m.goals_target_date_label()}</label>
			{/snippet}
			{#snippet valueContent()}
				<Input
					id="target-date"
					type="date"
					bind:value={targetDate}
					disabled={targetWeightText === ''}
					class="num w-44"
				/>
			{/snippet}
		</LedgerRow>
		{#if targetWeightText !== '' || targetDate !== ''}
			<Button variant="ghost" size="sm" class="-ml-3 self-start" onclick={clearTarget}>
				{m.goals_target_clear()}
			</Button>
		{/if}
	</LedgerSection>

	<LedgerSection title={m.ledger_insights_activity()} id="activity-goals">
		<LedgerRow density="picker" labelSize="body">
			{#snippet labelContent()}
				<span class="flex flex-col gap-0.5">
					<label for="activity-adjust" class="type-body text-ink">{m.goals_activity_adjust()}</label
					>
					<span class="type-label text-ink-secondary">{m.goals_activity_adjust_desc()}</span>
				</span>
			{/snippet}
			{#snippet valueContent()}
				<Switch
					id="activity-adjust"
					checked={activityGoalAdjustment}
					onCheckedChange={toggleActivityAdjustment}
				/>
			{/snippet}
		</LedgerRow>

		{#if activityGoalAdjustment}
			<div class="flex touch-none flex-col gap-3 border-b border-hairline py-3">
				<div class="flex items-baseline justify-between gap-3">
					<label for="activity-credit" class="type-body text-ink"
						>{m.goals_activity_credit_percent()}</label
					>
					<span class="type-row-value-large text-ink">{activityCreditPercent}%</span>
				</div>
				<Slider
					id="activity-credit"
					type="single"
					value={activityCreditPercent}
					min={0}
					max={100}
					step={5}
					onValueChange={commitActivityCreditPercent}
				/>
			</div>
		{/if}
	</LedgerSection>

	<Button
		size="lg"
		class="w-full sm:w-auto sm:min-w-40 sm:self-start"
		onclick={saveGoals}
		disabled={saving || !macroValid}
	>
		{saving ? m.goals_saving() : m.goals_save()}
	</Button>
</div>
