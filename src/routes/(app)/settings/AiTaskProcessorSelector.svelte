<script lang="ts">
	import { Switch } from '$lib/components/ui/switch/index.js';
	import SettingChoiceRow from '$lib/components/settings/SettingChoiceRow.svelte';
	import SettingRow from '$lib/components/settings/SettingRow.svelte';
	import SettingsSubheader from '$lib/components/settings/SettingsSubheader.svelte';
	import NumText from '$lib/components/ledger/NumText.svelte';
	import { toast } from 'svelte-sonner';
	import * as Sentry from '@sentry/sveltekit';
	import * as m from '$lib/paraglide/messages';
	import { formatUsd } from '$lib/components/admin/format';
	import {
		claudeOption as resolveClaudeOption,
		type AiProcessor as AiTaskProcessor,
		type ClaudeCapability
	} from '$lib/utils/claude-tasks';

	type Props = {
		initialProcessor: AiTaskProcessor | null | undefined;
		initialAutoLog: boolean | null | undefined;
		claude?: ClaudeCapability | null;
		onSave: (values: {
			aiTaskProcessor: AiTaskProcessor;
			aiTaskAutoLog: boolean;
		}) => Promise<boolean>;
	};

	let { initialProcessor, initialAutoLog, claude = null, onSave }: Props = $props();

	let processor = $state<AiTaskProcessor>('assistant');
	let autoLog = $state(false);

	$effect(() => {
		if (initialProcessor) processor = initialProcessor;
		if (initialAutoLog != null) autoLog = initialAutoLog;
	});

	const claudeOption = $derived(resolveClaudeOption(processor, claude));

	const processorOptions = $derived([
		{ value: 'assistant', label: m.settings_ai_task_processor_assistant() },
		{ value: 'device', label: m.settings_ai_task_processor_device() },
		...(claudeOption !== 'hidden'
			? [
					{
						value: 'claude',
						label:
							claudeOption === 'unavailable'
								? m.settings_ai_task_processor_claude_unavailable()
								: m.settings_ai_task_processor_claude(),
						disabled: claudeOption === 'unavailable'
					}
				]
			: [])
	]);

	async function save(next: { aiTaskProcessor: AiTaskProcessor; aiTaskAutoLog: boolean }) {
		try {
			const ok = await onSave(next);
			if (ok) toast.success(m.settings_saved(), { duration: 1500 });
			else toast.error(m.settings_save_failed());
		} catch (err) {
			Sentry.captureException(err);
			toast.error(m.settings_save_failed());
		}
	}

	function selectProcessor(value: string) {
		if (value === 'claude' && claudeOption !== 'selectable') return;
		const next: AiTaskProcessor =
			value === 'device' ? 'device' : value === 'claude' ? 'claude' : 'assistant';
		processor = next;
		save({ aiTaskProcessor: next, aiTaskAutoLog: autoLog });
	}

	function toggleAutoLog(checked: boolean) {
		autoLog = checked;
		save({ aiTaskProcessor: processor, aiTaskAutoLog: checked });
	}
</script>

<SettingsSubheader
	title={m.settings_ai_task_processor_title()}
	description={m.settings_ai_task_processor_desc()}
/>
<SettingChoiceRow
	id="ai-task-processor"
	label={m.settings_ai_task_processor_label()}
	value={processor}
	options={processorOptions}
	onChange={selectProcessor}
/>

{#if claudeOption !== 'hidden' || processor === 'device'}
	<div class="flex flex-col gap-2 border-b border-hairline py-3">
		{#if claudeOption === 'unavailable'}
			<p class="type-label text-warning" data-testid="claude-unavailable-hint">
				{m.settings_ai_task_processor_claude_unavailable_hint()}
			</p>
		{/if}
		{#if claudeOption === 'selectable' && processor === 'claude' && claude?.remainingBudgetUsd != null}
			<p class="type-label text-ink-secondary" data-testid="claude-remaining-budget">
				<NumText
					format={(amount) => m.settings_ai_task_processor_claude_remaining({ amount })}
					value={formatUsd(claude.remainingBudgetUsd)}
				/>
			</p>
		{/if}
		{#if processor === 'device'}
			<p class="type-label text-ink-secondary">{m.settings_ai_task_processor_device_hint()}</p>
		{/if}
		{#if claudeOption !== 'hidden'}
			<p class="type-label text-ink-secondary" data-testid="claude-privacy-note">
				{m.settings_ai_task_processor_claude_privacy()}
			</p>
		{/if}
	</div>
{/if}

{#if processor === 'device' || processor === 'claude'}
	<SettingRow
		label={m.settings_ai_task_auto_log_label()}
		description={processor === 'claude'
			? claudeOption === 'selectable'
				? m.settings_ai_task_auto_log_hint_claude()
				: undefined
			: m.settings_ai_task_auto_log_hint()}
		labelFor="ai-task-auto-log"
	>
		{#snippet control()}
			<Switch id="ai-task-auto-log" checked={autoLog} onCheckedChange={toggleAutoLog} />
		{/snippet}
	</SettingRow>
{/if}
