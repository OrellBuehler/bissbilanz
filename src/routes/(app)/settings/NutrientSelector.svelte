<script lang="ts">
	import { untrack } from 'svelte';
	import { Button } from '$lib/components/ui/button/index.js';
	import { Checkbox } from '$lib/components/ui/checkbox/index.js';
	import { ResponsiveModal } from '$lib/components/ui/responsive-modal/index.js';
	import SettingRow from '$lib/components/settings/SettingRow.svelte';
	import SettingsSubheader from '$lib/components/settings/SettingsSubheader.svelte';
	import { toast } from 'svelte-sonner';
	import * as Sentry from '@sentry/sveltekit';
	import {
		ALL_NUTRIENTS,
		CATEGORY_ORDER,
		NUTRIENTS_BY_CATEGORY,
		DEFAULT_VISIBLE_NUTRIENTS
	} from '$lib/nutrients';
	import { nutrientLabel, categoryLabel } from '$lib/nutrients-i18n';
	import * as m from '$lib/paraglide/messages';

	type Props = {
		initialVisible: string[] | null | undefined;
		onSave: (keys: string[]) => Promise<boolean>;
	};

	let { initialVisible, onSave }: Props = $props();

	let open = $state(false);
	let visibleNutrients = $state<Set<string>>(new Set(DEFAULT_VISIBLE_NUTRIENTS));
	let saving = $state(false);

	const savedCount = $derived(
		(initialVisible ?? DEFAULT_VISIBLE_NUTRIENTS).filter((key) =>
			ALL_NUTRIENTS.some((n) => n.key === key)
		).length
	);

	// Opening starts from what is saved, not from an abandoned edit; a background
	// refresh while the sheet is open does not reset the choices.
	$effect(() => {
		if (!open) return;
		visibleNutrients = new Set(untrack(() => initialVisible) ?? DEFAULT_VISIBLE_NUTRIENTS);
	});

	function toggleNutrient(key: string) {
		const next = new Set(visibleNutrients);
		if (next.has(key)) next.delete(key);
		else next.add(key);
		visibleNutrients = next;
	}

	function selectAll() {
		visibleNutrients = new Set(ALL_NUTRIENTS.map((n) => n.key));
	}

	function deselectAll() {
		visibleNutrients = new Set();
	}

	async function save() {
		saving = true;
		try {
			const ok = await onSave([...visibleNutrients]);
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
	label={m.settings_visible_nutrients()}
	description={m.settings_visible_nutrients_desc()}
	value={m.ledger_settings_count_of({
		count: String(savedCount),
		total: String(ALL_NUTRIENTS.length)
	})}
	chevron
	onclick={() => (open = true)}
/>

<ResponsiveModal
	bind:open
	title={m.settings_visible_nutrients()}
	description={m.settings_visible_nutrients_desc()}
	openFull
>
	<div class="flex flex-wrap gap-x-1 gap-y-0 pb-1">
		<Button variant="link" class="h-9! px-2! first:-ml-2" onclick={selectAll}>
			{m.settings_select_all()}
		</Button>
		<Button variant="link" class="h-9! px-2!" onclick={deselectAll}>
			{m.settings_deselect_all()}
		</Button>
	</div>
	{#each CATEGORY_ORDER as category (category)}
		{@const nutrients = NUTRIENTS_BY_CATEGORY[category]}
		<SettingsSubheader title={categoryLabel(category)} />
		<ul class="grid sm:grid-cols-2 sm:gap-x-8">
			{#each nutrients as nutrient (nutrient.key)}
				<li class="flex min-h-11 items-center gap-3 border-b border-hairline">
					<Checkbox
						id={`nutrient-${nutrient.key}`}
						checked={visibleNutrients.has(nutrient.key)}
						onCheckedChange={() => toggleNutrient(nutrient.key)}
					/>
					<label
						for={`nutrient-${nutrient.key}`}
						class="type-body-dense min-w-0 flex-1 cursor-pointer py-2.5 text-ink"
					>
						{nutrientLabel(nutrient)}
					</label>
				</li>
			{/each}
		</ul>
	{/each}

	{#snippet footer()}
		<span class="type-meta shrink-0 text-ink-secondary">
			{m.ledger_settings_count_of({
				count: String(visibleNutrients.size),
				total: String(ALL_NUTRIENTS.length)
			})}
		</span>
		<Button size="lg" class="flex-1" onclick={save} disabled={saving}>
			{saving ? m.goals_saving() : m.goals_save()}
		</Button>
	{/snippet}
</ResponsiveModal>
