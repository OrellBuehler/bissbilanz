<script lang="ts">
	import * as Sentry from '@sentry/sveltekit';
	import { toast } from 'svelte-sonner';
	import ChoiceRow from '$lib/components/ledger/ChoiceRow.svelte';
	import LedgerRow from '$lib/components/ledger/LedgerRow.svelte';
	import LedgerSection from '$lib/components/ledger/LedgerSection.svelte';
	import SettingRow from '$lib/components/ledger/SettingRow.svelte';
	import { ResponsiveModal } from '$lib/components/ui/responsive-modal/index.js';
	import { Switch } from '$lib/components/ui/switch/index.js';
	import { TAB_BAR_LEADING, TAB_BAR_TRAILING } from '$lib/config/navigation';
	import {
		getTrainingTab,
		setTrainingTab,
		TRAINING_TAB_CHOICES,
		type TrainingTab
	} from '$lib/stores/training-tab.svelte';
	import { preferencesService } from '$lib/services/preferences-service.svelte';
	import { useTrainingPreferences } from '$lib/training/access.svelte';
	import * as m from '$lib/paraglide/messages';

	type Props = { savePreference: (key: string, value: unknown) => Promise<void> };

	let { savePreference }: Props = $props();

	const training = useTrainingPreferences();
	let tabOpen = $state(false);

	const tabLabel = (choice: TrainingTab) => {
		const replaced = [...TAB_BAR_LEADING, ...TAB_BAR_TRAILING].find((tab) => tab.id === choice);
		return replaced ? m.training_tab_instead({ name: replaced.title() }) : m.training_tab_more();
	};
	const tabOptions = $derived(
		TRAINING_TAB_CHOICES.map((value) => ({ value, label: tabLabel(value) }))
	);

	const enable = async (enabled: boolean) => {
		if (!enabled) return savePreference('trainingEnabled', false);
		try {
			if (await preferencesService.update({ trainingEnabled: true })) tabOpen = true;
			else toast.error(m.settings_save_failed());
		} catch (err) {
			Sentry.captureException(err);
			toast.error(m.settings_save_failed());
		}
	};
</script>

{#if training.available}
	<LedgerSection title={m.training_settings()} id="settings-training">
		<SettingRow
			label={m.training_settings_enable()}
			description={m.training_settings_enable_desc()}
			labelFor="training-enabled"
		>
			{#snippet control()}
				<Switch
					id="training-enabled"
					bind:checked={() => training.enabled, (enabled) => void enable(enabled)}
				/>
			{/snippet}
		</SettingRow>
		{#if training.enabled}
			<ChoiceRow
				label={m.training_settings_tab()}
				description={m.training_settings_tab_desc()}
				value={getTrainingTab()}
				options={tabOptions}
				onChange={(value) => setTrainingTab(value as TrainingTab)}
			/>
			<SettingRow
				label={m.training_settings_widget()}
				description={m.training_settings_widget_desc()}
				labelFor="training-widget"
			>
				{#snippet control()}
					<Switch
						id="training-widget"
						bind:checked={
							() => training.onToday, (shown) => void savePreference('showTrainingWidget', shown)
						}
					/>
				{/snippet}
			</SettingRow>
			<ChoiceRow
				label={m.training_settings_prompt()}
				description={m.training_settings_prompt_desc()}
				value={training.effortPrompt}
				options={[
					{ value: 'last', label: m.training_prompt_last() },
					{ value: 'every', label: m.training_prompt_every() },
					{ value: 'never', label: m.training_prompt_never() }
				]}
				onChange={(value) => void savePreference('effortPrompt', value)}
			/>
			<ChoiceRow
				label={m.training_settings_scale()}
				value={training.effortScale}
				options={[
					{ value: 'left', label: m.training_scale_left() },
					{ value: 'rpe', label: m.training_scale_rpe() }
				]}
				onChange={(value) => void savePreference('effortScale', value)}
			/>
		{/if}
	</LedgerSection>
{/if}

<ResponsiveModal
	bind:open={tabOpen}
	title={m.training_tab_question()}
	description={m.training_tab_question_desc()}
	width="narrow"
>
	{#each tabOptions as option (option.value)}
		<LedgerRow
			label={option.label}
			density="comfortable"
			onclick={() => {
				setTrainingTab(option.value);
				tabOpen = false;
			}}
		/>
	{/each}
</ResponsiveModal>
