<script lang="ts">
	import { Input } from '$lib/components/ui/input/index.js';
	import LedgerFormField from '$lib/components/foods/LedgerFormField.svelte';
	import Plus from '@lucide/svelte/icons/plus';
	import X from '@lucide/svelte/icons/x';
	import * as m from '$lib/paraglide/messages';

	type Props = {
		labels: string[];
		onChange: (labels: string[]) => void;
		hint?: string;
	};

	let { labels, onChange, hint }: Props = $props();

	let draft = $state('');

	// The server normalizes on write (lowercase, singular, deduped); this only
	// keeps the visible list from showing the same label twice before save.
	function add() {
		const value = draft.trim().toLowerCase();
		draft = '';
		if (!value || labels.includes(value)) return;
		onChange([...labels, value]);
	}

	function remove(label: string) {
		onChange(labels.filter((l) => l !== label));
	}
</script>

<LedgerFormField
	id="food-label-input"
	label={m.food_form_labels()}
	hint={hint ?? m.food_form_labels_hint()}
>
	{#if labels.length > 0}
		<!-- Plain outlined tokens, no tinted pills. -->
		<ul class="flex flex-wrap gap-1.5">
			{#each labels as label (label)}
				<li
					class="type-label inline-flex h-8 items-center gap-0.5 rounded-[8px] border border-hairline pl-2.5 text-ink"
				>
					{label}
					<button
						type="button"
						class="flex size-8 items-center justify-center rounded-[8px] text-ink-secondary hover:bg-raised hover:text-ink"
						aria-label={m.food_form_label_remove({ label })}
						onclick={() => remove(label)}
					>
						<X class="size-3.5" />
					</button>
				</li>
			{/each}
		</ul>
	{/if}
	<div class="relative min-w-0">
		<Input
			id="food-label-input"
			bind:value={draft}
			placeholder={m.food_form_label_placeholder()}
			class="pr-12"
			onkeydown={(e) => {
				if (e.key === 'Enter') {
					e.preventDefault();
					add();
				}
			}}
		/>
		<button
			type="button"
			class="absolute top-1/2 right-0.5 flex size-10 -translate-y-1/2 items-center justify-center rounded-[8px] text-ledger-accent hover:bg-raised disabled:text-ink-tertiary disabled:hover:bg-transparent"
			disabled={!draft.trim()}
			aria-label={m.food_form_label_add()}
			onclick={add}
		>
			<Plus class="size-5" strokeWidth={2.2} />
		</button>
	</div>
</LedgerFormField>
