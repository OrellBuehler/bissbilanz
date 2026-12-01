<script lang="ts">
	import { Button } from '$lib/components/ui/button/index.js';
	import { Textarea } from '$lib/components/ui/textarea/index.js';
	import ChevronUp from '@lucide/svelte/icons/chevron-up';
	import ChevronDown from '@lucide/svelte/icons/chevron-down';
	import PhotoField from '$lib/components/ledger/PhotoField.svelte';
	import X from '@lucide/svelte/icons/x';
	import * as m from '$lib/paraglide/messages';
	import { MAX_RECIPE_STEP_TEXT, moveStep, type StepDraft } from '$lib/utils/recipe-steps';

	type Props = {
		steps: StepDraft[];
		// Stores the photo and resolves to its `/uploads/...` URL, or null on failure.
		onUploadImage?: (file: File) => Promise<string | null>;
	};

	let { steps = $bindable(), onUploadImage }: Props = $props();

	let uploadingKey = $state<string | null>(null);

	const removeStep = (index: number) => {
		steps = steps.filter((_, i) => i !== index);
	};

	const move = (index: number, direction: -1 | 1) => {
		steps = moveStep(steps, index, direction);
	};

	const pickImage = async (key: string, file: File | undefined) => {
		if (!file || !onUploadImage || uploadingKey) return;
		uploadingKey = key;
		try {
			const url = await onUploadImage(file);
			const step = steps.find((s) => s.key === key);
			if (url && step) step.imageUrl = url;
		} finally {
			uploadingKey = null;
		}
	};
</script>

<!-- One block per step: "STEP 1" with move/remove, the text, an optional photo. Hairlines between. -->
<ol class="flex flex-col">
	{#each steps as step, i (step.key)}
		<li class="flex flex-col gap-2.5 border-b border-hairline pt-2 pb-4">
			<div class="flex min-h-11 items-center gap-1">
				<span class="type-eyebrow flex-1 text-ink">{m.recipe_form_step_label({ n: i + 1 })}</span>
				<Button
					type="button"
					variant="ghost"
					size="icon"
					disabled={i === 0}
					aria-label={m.recipe_form_step_move_up({ n: i + 1 })}
					onclick={() => move(i, -1)}
				>
					<ChevronUp class="size-5" />
				</Button>
				<Button
					type="button"
					variant="ghost"
					size="icon"
					disabled={i === steps.length - 1}
					aria-label={m.recipe_form_step_move_down({ n: i + 1 })}
					onclick={() => move(i, 1)}
				>
					<ChevronDown class="size-5" />
				</Button>
				<Button
					type="button"
					variant="ghost"
					size="icon"
					class="-mr-2.5 text-destructive hover:text-destructive"
					aria-label={m.recipe_form_step_remove({ n: i + 1 })}
					onclick={() => removeStep(i)}
				>
					<X class="size-5" />
				</Button>
			</div>
			<Textarea
				bind:value={step.text}
				rows={3}
				maxlength={MAX_RECIPE_STEP_TEXT}
				placeholder={m.recipe_form_step_placeholder()}
				aria-label={m.recipe_form_step_label({ n: i + 1 })}
			/>
			{#if onUploadImage}
				<PhotoField
					label={m.recipe_cook_step_image({ n: i + 1 })}
					imageUrl={step.imageUrl}
					uploading={uploadingKey === step.key}
					onUpload={(file) => pickImage(step.key, file)}
					onRemove={() => {
						step.imageUrl = null;
					}}
					addLabel={m.recipe_form_step_add_photo({ n: i + 1 })}
					removeLabel={m.recipe_form_step_remove_photo({ n: i + 1 })}
				/>
			{/if}
		</li>
	{:else}
		<li class="type-label flex min-h-10 items-center border-b border-hairline text-ink-secondary">
			{m.ledger_day_no_steps()}
		</li>
	{/each}
</ol>
