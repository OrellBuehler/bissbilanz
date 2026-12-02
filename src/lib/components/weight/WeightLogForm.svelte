<script lang="ts">
	import { today } from '$lib/utils/dates';
	import { Button } from '$lib/components/ui/button/index.js';
	import { Input } from '$lib/components/ui/input/index.js';
	import { Textarea } from '$lib/components/ui/textarea/index.js';
	import { ResponsiveModal } from '$lib/components/ui/responsive-modal/index.js';
	import LedgerRow from '$lib/components/ledger/LedgerRow.svelte';
	import { weightService } from '$lib/services/weight-service.svelte';
	import { formatKg, parseDecimalInput } from '$lib/utils/number';
	import { headerDayLabel } from '$lib/utils/ledger-dates';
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

	let weightKg = $state('');
	let entryDate = $state(today());
	let notes = $state('');
	let saving = $state(false);
	let error = $state('');

	$effect(() => {
		if (open) error = '';
	});

	const submit = async () => {
		error = '';
		const kg = parseDecimalInput(weightKg);
		if (isNaN(kg) || kg < 20 || kg > 500) {
			error = m.error_weight_range();
			return;
		}
		if (!entryDate) {
			error = m.error_missing_date();
			return;
		}

		saving = true;
		try {
			await weightService.create({ weightKg: kg, entryDate, notes: notes || undefined });
			weightKg = '';
			entryDate = today();
			notes = '';
			open = false;
			onLogged?.();
		} catch (err) {
			Sentry.captureException(err, { extra: { kg, entryDate } });
			error = m.error_generic();
		} finally {
			saving = false;
		}
	};
</script>

<ResponsiveModal bind:open eyebrow={headerDayLabel(today())} title={m.weight_log()} width="narrow">
	{#snippet children()}
		<form
			id="weight-log-form"
			onsubmit={(e) => {
				e.preventDefault();
				submit();
			}}
			class="flex flex-col"
		>
			<LedgerRow density="picker">
				{#snippet labelContent()}
					<label for="weight-kg" class="type-body text-ink">{m.weight_kg_label()}</label>
				{/snippet}
				{#snippet valueContent()}
					<div class="relative w-36">
						<Input
							id="weight-kg"
							type="text"
							inputmode="decimal"
							placeholder={formatKg(75)}
							bind:value={weightKg}
							required
							class="num pr-10 text-right"
							aria-invalid={error === m.error_weight_range() || undefined}
						/>
						<span
							class="type-label pointer-events-none absolute top-1/2 right-3 -translate-y-1/2 text-ink-secondary"
							>kg</span
						>
					</div>
				{/snippet}
			</LedgerRow>
			<LedgerRow density="picker">
				{#snippet labelContent()}
					<label for="weight-date" class="type-body text-ink">{m.weight_date_label()}</label>
				{/snippet}
				{#snippet valueContent()}
					<Input
						id="weight-date"
						type="date"
						bind:value={entryDate}
						max={today()}
						required
						class="num w-44"
					/>
				{/snippet}
			</LedgerRow>
			<div class="flex flex-col gap-2 pt-4">
				<label for="weight-notes" class="type-label text-ink-secondary"
					>{m.weight_notes_label()}</label
				>
				<Textarea id="weight-notes" rows={2} bind:value={notes} />
			</div>
			{#if error}
				<p class="type-label pt-3 text-destructive" role="alert">{error}</p>
			{/if}
		</form>
	{/snippet}
	{#snippet footer()}
		<Button type="submit" form="weight-log-form" size="lg" class="w-full" disabled={saving}>
			{saving ? '…' : m.weight_log()}
		</Button>
	{/snippet}
</ResponsiveModal>
