<script lang="ts">
	import { today } from '$lib/utils/dates';
	import { Button } from '$lib/components/ui/button/index.js';
	import { Input } from '$lib/components/ui/input/index.js';
	import { Slider } from '$lib/components/ui/slider/index.js';
	import { Switch } from '$lib/components/ui/switch/index.js';
	import { Textarea } from '$lib/components/ui/textarea/index.js';
	import { ResponsiveModal } from '$lib/components/ui/responsive-modal/index.js';
	import LedgerRow from '$lib/components/ledger/LedgerRow.svelte';
	import { sleepService } from '$lib/services/sleep-service.svelte';
	import { parseDecimalInput } from '$lib/utils/number';
	import { toast } from 'svelte-sonner';
	import * as Sentry from '@sentry/sveltekit';
	import * as m from '$lib/paraglide/messages';

	let {
		open = $bindable(false),
		onLogged
	}: {
		/** The form lives in the shared modal: a sheet on phones, a dialog on desktop. */
		open?: boolean;
		onLogged?: () => void;
	} = $props();

	let hours = $state(7);
	let minutes = $state(30);
	let quality = $state(7);
	let entryDate = $state(today());
	let bedtime = $state('');
	let wakeTime = $state('');
	let wakeUps = $state('');
	let notes = $state('');
	let showDetails = $state(false);
	let saving = $state(false);

	const submit = async (e: Event) => {
		e.preventDefault();
		const h = parseDecimalInput(String(hours)) || 0;
		const min = parseDecimalInput(String(minutes)) || 0;
		const durationMinutes = h * 60 + min;
		if (durationMinutes <= 0 || durationMinutes > 24 * 60) {
			toast.error(m.sleep_invalid_duration());
			return;
		}
		if (!entryDate) return;

		const toIso = (timeStr: string, dayOffset = 0) => {
			if (!timeStr) return null;
			const d = new Date(`${entryDate}T${timeStr}`);
			if (dayOffset) d.setDate(d.getDate() + dayOffset);
			return d.toISOString();
		};
		// Wake rolls to the next day when it's at/before bedtime (overnight sleep);
		// otherwise the bedtime→wake interval spans backwards and breaks analytics.
		const wakeNextDay = bedtime !== '' && wakeTime !== '' && wakeTime <= bedtime;

		saving = true;
		try {
			await sleepService.create({
				durationMinutes,
				quality: quality,
				entryDate,
				bedtime: toIso(bedtime),
				wakeTime: toIso(wakeTime, wakeNextDay ? 1 : 0),
				wakeUps: wakeUps !== '' ? parseDecimalInput(wakeUps) : null,
				notes: notes || null
			});
			hours = 7;
			minutes = 30;
			quality = 7;
			entryDate = today();
			bedtime = '';
			wakeTime = '';
			wakeUps = '';
			notes = '';
			toast.success(m.sleep_log());
			open = false;
			onLogged?.();
		} catch (err) {
			Sentry.captureException(err, { extra: { entryDate, durationMinutes } });
			toast.error(m.error_generic());
		} finally {
			saving = false;
		}
	};
</script>

<ResponsiveModal bind:open eyebrow={m.nav_sleep()} title={m.sleep_log()} width="narrow" openFull>
	{#snippet children()}
		<form id="sleep-log-form" onsubmit={submit} class="flex flex-col">
			<LedgerRow density="picker">
				{#snippet labelContent()}
					<label for="sleep-date" class="type-body text-ink">{m.sleep_date_label()}</label>
				{/snippet}
				{#snippet valueContent()}
					<Input
						id="sleep-date"
						type="date"
						bind:value={entryDate}
						max={today()}
						required
						class="num w-44"
					/>
				{/snippet}
			</LedgerRow>

			<LedgerRow density="picker">
				{#snippet labelContent()}
					<span class="type-body text-ink" id="sleep-duration-label">{m.sleep_duration()}</span>
				{/snippet}
				{#snippet valueContent()}
					<div class="flex items-center gap-2" role="group" aria-labelledby="sleep-duration-label">
						<div class="relative w-20">
							<Input
								type="number"
								min="0"
								max="23"
								bind:value={hours}
								class="num pr-7 text-right"
								aria-label={m.sleep_duration_hours()}
							/>
							<span
								class="type-label pointer-events-none absolute top-1/2 right-2.5 -translate-y-1/2 text-ink-secondary"
								>h</span
							>
						</div>
						<div class="relative w-24">
							<Input
								type="number"
								min="0"
								max="59"
								bind:value={minutes}
								class="num pr-11 text-right"
								aria-label={m.sleep_duration_minutes()}
							/>
							<span
								class="type-label pointer-events-none absolute top-1/2 right-2.5 -translate-y-1/2 text-ink-secondary"
								>min</span
							>
						</div>
					</div>
				{/snippet}
			</LedgerRow>

			<div class="flex flex-col gap-3 border-b border-hairline py-3">
				<div class="flex items-baseline justify-between gap-3">
					<label for="sleep-quality" class="type-body text-ink">{m.sleep_quality()}</label>
					<span class="type-row-value-large text-ink">{quality}/10</span>
				</div>
				<Slider
					id="sleep-quality"
					type="single"
					value={quality}
					min={1}
					max={10}
					step={1}
					onValueChange={(v: number) => (quality = v)}
				/>
				<div class="type-label flex justify-between text-ink-secondary" aria-hidden="true">
					<span>{m.sleep_quality_poor()}</span>
					<span>{m.sleep_quality_great()}</span>
				</div>
			</div>

			<LedgerRow density="picker">
				{#snippet labelContent()}
					<label for="sleep-details" class="type-body text-ink">{m.sleep_more_details()}</label>
				{/snippet}
				{#snippet valueContent()}
					<Switch
						id="sleep-details"
						checked={showDetails}
						onCheckedChange={(v: boolean) => (showDetails = v)}
					/>
				{/snippet}
			</LedgerRow>

			{#if showDetails}
				<LedgerRow density="picker">
					{#snippet labelContent()}
						<label for="sleep-bedtime" class="type-body text-ink">{m.sleep_bedtime()}</label>
					{/snippet}
					{#snippet valueContent()}
						<Input id="sleep-bedtime" type="time" bind:value={bedtime} class="num w-32" />
					{/snippet}
				</LedgerRow>
				<LedgerRow density="picker">
					{#snippet labelContent()}
						<label for="sleep-wake-time" class="type-body text-ink">{m.sleep_wake_time()}</label>
					{/snippet}
					{#snippet valueContent()}
						<Input id="sleep-wake-time" type="time" bind:value={wakeTime} class="num w-32" />
					{/snippet}
				</LedgerRow>
				<LedgerRow density="picker">
					{#snippet labelContent()}
						<label for="sleep-wake-ups" class="type-body text-ink">{m.sleep_wake_ups()}</label>
					{/snippet}
					{#snippet valueContent()}
						<Input
							id="sleep-wake-ups"
							type="number"
							min="0"
							bind:value={wakeUps}
							placeholder="0"
							class="num w-24 text-right"
						/>
					{/snippet}
				</LedgerRow>
				<div class="flex flex-col gap-2 pt-4">
					<label for="sleep-notes" class="type-label text-ink-secondary"
						>{m.sleep_notes_label()}</label
					>
					<Textarea id="sleep-notes" bind:value={notes} rows={2} />
				</div>
			{/if}
		</form>
	{/snippet}
	{#snippet footer()}
		<Button type="submit" form="sleep-log-form" size="lg" class="w-full" disabled={saving}>
			{saving ? '…' : m.sleep_save()}
		</Button>
	{/snippet}
</ResponsiveModal>
