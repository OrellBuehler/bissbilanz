<script lang="ts">
	import * as Select from '$lib/components/ui/select/index.js';
	import * as m from '$lib/paraglide/messages';
	import type { AdminClaudeModel } from './admin-api';
	import {
		formatPrice,
		groupByProvider,
		modelLabel,
		modelProviderLabel,
		type ModelLabel
	} from './format';

	type Props = {
		value: string;
		fallbackValue: string;
		fallbackText: string;
		fallbackModel?: AdminClaudeModel;
		models: AdminClaudeModel[];
		labels: ModelLabel[];
		label: string;
		disabled?: boolean;
		testid?: string;
		onValueChange: (value: string) => void;
	};

	let {
		value,
		fallbackValue,
		fallbackText,
		fallbackModel,
		models,
		labels,
		label,
		disabled = false,
		testid,
		onValueChange
	}: Props = $props();

	const groups = $derived(groupByProvider(models));

	const detailText = (model: AdminClaudeModel) => {
		const price = m.admin_user_model_price({
			input: formatPrice(model.inputUsdPerMtok),
			output: formatPrice(model.outputUsdPerMtok)
		});
		return model.supportsImages === false ? `${price} · ${m.admin_user_model_no_photos()}` : price;
	};
</script>

<Select.Root type="single" {value} {disabled} {onValueChange}>
	<Select.Trigger size="sm" class="w-full max-w-xs text-sm" aria-label={label} data-testid={testid}>
		<span class="truncate">
			{value === fallbackValue ? fallbackText : modelLabel(labels, value)}
		</span>
	</Select.Trigger>
	<Select.Content>
		<Select.Item value={fallbackValue} label={fallbackText}>
			<div class="flex min-w-0 flex-col">
				<span>{fallbackText}</span>
				{#if fallbackModel}
					<span class="text-muted-foreground text-xs">{detailText(fallbackModel)}</span>
				{/if}
			</div>
		</Select.Item>
		{#each groups as group (group.provider)}
			<Select.Group>
				<Select.GroupHeading>{modelProviderLabel(group.provider)}</Select.GroupHeading>
				{#each group.models as model (model.id)}
					<Select.Item value={model.id} label={model.label}>
						<div class="flex min-w-0 flex-col">
							<span>{model.label}</span>
							<span class="text-muted-foreground text-xs">{detailText(model)}</span>
						</div>
					</Select.Item>
				{/each}
			</Select.Group>
		{/each}
	</Select.Content>
</Select.Root>
