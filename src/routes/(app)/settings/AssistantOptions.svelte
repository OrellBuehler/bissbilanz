<script lang="ts">
	import SettingRow from '$lib/components/settings/SettingRow.svelte';
	import SettingsSubheader from '$lib/components/settings/SettingsSubheader.svelte';
	import { Switch } from '$lib/components/ui/switch/index.js';
	import { toast } from 'svelte-sonner';
	import * as Sentry from '@sentry/sveltekit';
	import * as m from '$lib/paraglide/messages';
	import { claudeOption, effectiveProcessor, type ClaudeCapability } from '$lib/utils/claude-tasks';

	type Options = {
		aiResearchNutrients: boolean;
		aiWebResearch: boolean;
		aiRealServings: boolean;
		aiTaskCreateFoods: boolean;
	};

	type Props = {
		prefs:
			| (Partial<Options> & {
					aiTaskProcessor?: string | null;
					aiTaskProcessorKind?: string | null;
					claude?: ClaudeCapability | null;
			  })
			| null
			| undefined;
		onSave: (patch: Partial<Options>) => Promise<boolean>;
	};

	let { prefs, onSave }: Props = $props();

	const visible = $derived(claudeOption(effectiveProcessor(prefs), prefs?.claude) !== 'hidden');

	const rows = $derived([
		{
			key: 'aiResearchNutrients' as const,
			id: 'ai-research-nutrients',
			label: m.settings_ai_research_nutrients_label(),
			hint: m.settings_ai_research_nutrients_hint(),
			checked: prefs?.aiResearchNutrients ?? true
		},
		{
			key: 'aiWebResearch' as const,
			id: 'ai-web-research',
			label: m.settings_ai_web_research_label(),
			hint: m.settings_ai_web_research_hint(),
			checked: prefs?.aiWebResearch ?? true
		},
		{
			key: 'aiRealServings' as const,
			id: 'ai-real-servings',
			label: m.settings_ai_real_servings_label(),
			hint: m.settings_ai_real_servings_hint(),
			checked: prefs?.aiRealServings ?? true
		},
		{
			key: 'aiTaskCreateFoods' as const,
			id: 'ai-task-create-foods',
			label: m.settings_ai_task_create_foods_label(),
			hint: m.settings_ai_task_create_foods_hint(),
			checked: prefs?.aiTaskCreateFoods ?? true
		}
	]);

	async function toggle(key: keyof Options, checked: boolean) {
		try {
			const ok = await onSave({ [key]: checked });
			if (ok) toast.success(m.settings_saved(), { duration: 1500 });
			else toast.error(m.settings_save_failed());
		} catch (err) {
			Sentry.captureException(err);
			toast.error(m.settings_save_failed());
		}
	}
</script>

{#if visible}
	<SettingsSubheader
		title={m.settings_ai_assistant_title()}
		description={m.settings_ai_assistant_desc()}
	/>
	{#each rows as row (row.key)}
		<SettingRow label={row.label} description={row.hint} labelFor={row.id}>
			{#snippet control()}
				<Switch
					id={row.id}
					checked={row.checked}
					onCheckedChange={(checked) => toggle(row.key, checked)}
				/>
			{/snippet}
		</SettingRow>
	{/each}
{/if}
