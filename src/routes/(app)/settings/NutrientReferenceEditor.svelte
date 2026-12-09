<script lang="ts">
	import { Button } from '$lib/components/ui/button/index.js';
	import { ResponsiveModal } from '$lib/components/ui/responsive-modal/index.js';
	import SettingRow from '$lib/components/ledger/SettingRow.svelte';
	import FieldRow from '$lib/components/ledger/FieldRow.svelte';
	import NumText from '$lib/components/ledger/NumText.svelte';
	import { toast } from 'svelte-sonner';
	import * as Sentry from '@sentry/sveltekit';
	import { RDA_VALUES } from '$lib/analytics/rda';
	import { NIACIN_KEY } from '$lib/analytics/niacin-equivalents';
	import {
		customReferenceMax,
		customReferencesPayload,
		firstInvalidCustomReference,
		referenceValueFor,
		referenceValues,
		storedCustomReferences
	} from '$lib/analytics/nutrient-reference-sets';
	import type { BiologicalSex } from '$lib/analytics/nutrient-reference';
	import { NUTRIENT_BY_KEY } from '$lib/nutrients';
	import { nutrientName } from '$lib/nutrients-i18n';
	import { formatNumber } from '$lib/utils/number';
	import * as m from '$lib/paraglide/messages';

	type Props = {
		saved: Record<string, number> | null | undefined;
		sex: BiologicalSex | null;
		onSave: (values: Record<string, number> | null) => Promise<boolean>;
	};

	let { saved, sex, onSave }: Props = $props();

	let open = $state(false);
	let values = $state<Record<string, number | null>>(storedCustomReferences(null));
	let saving = $state(false);

	const name = (key: string, fallback: string) => {
		if (key === 'fiber') return m.macro_fiber();
		const def = NUTRIENT_BY_KEY.get(key);
		return def ? nutrientName(def) : fallback;
	};

	const unitOf = (entry: { nutrientKey: string; unit: string }) =>
		entry.nutrientKey === NIACIN_KEY ? `${entry.unit} NE` : entry.unit;

	const savedCount = $derived(
		Object.values(storedCustomReferences(saved)).filter((value) => value !== null).length
	);

	function edit() {
		values = storedCustomReferences(saved);
		open = true;
	}

	const invalidKey = $derived(firstInvalidCustomReference(values));
	const invalid = $derived(RDA_VALUES.find((e) => e.nutrientKey === invalidKey));

	const filled = $derived(Object.keys(customReferencesPayload(values, sex) ?? {}).length);

	function copyFrom(set: 'us' | 'ch') {
		values = referenceValues(set, sex);
	}

	function clearAll() {
		values = Object.fromEntries(RDA_VALUES.map((e) => [e.nutrientKey, null]));
	}

	async function save() {
		if (invalid) return;
		saving = true;
		try {
			const ok = await onSave(customReferencesPayload(values, sex));
			if (ok) {
				toast.success(m.settings_saved(), { duration: 1500 });
				open = false;
			} else toast.error(m.settings_save_failed());
		} catch (err) {
			Sentry.captureException(err);
			toast.error(m.settings_save_failed());
		} finally {
			saving = false;
		}
	}
</script>

<SettingRow
	label={m.ledger_settings_custom_references()}
	description={m.ledger_settings_custom_references_desc()}
	value={m.ledger_settings_count_of({
		count: String(savedCount),
		total: String(RDA_VALUES.length)
	})}
	chevron
	onclick={edit}
/>

<ResponsiveModal
	bind:open
	openFull
	title={m.ledger_settings_custom_references()}
	description={m.ledger_settings_custom_references_desc()}
>
	<div class="-ml-2 flex flex-wrap gap-x-1 gap-y-0 pb-1">
		<Button variant="link" class="h-9! px-2!" onclick={() => copyFrom('us')}>
			{m.ledger_settings_custom_references_copy_us()}
		</Button>
		<Button variant="link" class="h-9! px-2!" onclick={() => copyFrom('ch')}>
			{m.ledger_settings_custom_references_copy_ch()}
		</Button>
		<Button variant="link" class="h-9! px-2!" onclick={clearAll}>
			{m.ledger_settings_custom_references_clear()}
		</Button>
	</div>
	<p class="type-label pb-2 text-ink-secondary">{m.ledger_settings_custom_references_fixed()}</p>
	<div class="flex flex-col">
		{#each RDA_VALUES as entry (entry.nutrientKey)}
			<FieldRow
				id={`custom-reference-${entry.nutrientKey}`}
				label={name(entry.nutrientKey, entry.label)}
				unit={unitOf(entry)}
				hint={entry.per1000Kcal === null
					? undefined
					: m.ledger_settings_custom_references_per_energy({
							amount: formatNumber(entry.per1000Kcal),
							unit: entry.unit
						})}
				placeholder={entry.per1000Kcal === null
					? formatNumber(referenceValueFor(entry, sex))
					: undefined}
				invalid={entry.nutrientKey === invalidKey}
				describedBy={entry.nutrientKey === invalidKey ? 'custom-reference-error' : undefined}
				bind:value={values[entry.nutrientKey]}
			/>
		{/each}
	</div>

	{#snippet footer()}
		{#if invalid}
			<span
				id="custom-reference-error"
				class="type-label min-w-0 flex-1 text-destructive"
				role="alert"
			>
				<NumText
					format={(max) =>
						m.ledger_settings_custom_references_invalid({
							name: name(invalid.nutrientKey, invalid.label),
							max,
							unit: unitOf(invalid)
						})}
					value={customReferenceMax(invalid.nutrientKey) ?? 0}
				/>
			</span>
		{:else}
			<span class="type-meta shrink-0 text-ink-secondary">
				{m.ledger_settings_count_of({ count: String(filled), total: String(RDA_VALUES.length) })}
			</span>
		{/if}
		<Button size="lg" class="flex-1" onclick={save} disabled={saving || invalid !== undefined}>
			{saving ? m.goals_saving() : m.goals_save()}
		</Button>
	{/snippet}
</ResponsiveModal>
