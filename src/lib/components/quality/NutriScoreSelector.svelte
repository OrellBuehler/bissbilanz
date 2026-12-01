<script lang="ts">
	import { cn } from '$lib/utils';
	import { NUTRI_SCORE_CLASS } from '$lib/utils/colors';
	import * as m from '$lib/paraglide/messages';

	type Grade = 'a' | 'b' | 'c' | 'd' | 'e';

	type Props = {
		value: Grade | null;
		onchange: (v: Grade | null) => void;
	};

	let { value, onchange }: Props = $props();

	const grades: Grade[] = ['a', 'b', 'c', 'd', 'e'];

	// Tapping the chosen grade again clears it.
	function select(grade: Grade) {
		onchange(value === grade ? null : grade);
	}
</script>

<!-- A segmented control of the five grades: 1.5 ink outline, the chosen one in its official colour. -->
<div
	role="group"
	aria-label={m.quality_nutriscore()}
	class="inline-flex h-9 shrink-0 overflow-hidden rounded-[10px] border-[1.5px] border-ink font-mono text-[0.8125rem]"
>
	{#each grades as grade (grade)}
		{@const active = grade === value}
		<button
			type="button"
			aria-pressed={active}
			aria-label="{m.quality_nutriscore()} {grade.toUpperCase()}"
			onclick={() => select(grade)}
			class={cn(
				'flex w-11 items-center justify-center uppercase transition-colors focus-visible:-outline-offset-4',
				active ? cn(NUTRI_SCORE_CLASS[grade], 'font-semibold') : 'text-ink hover:bg-raised'
			)}
		>
			{grade}
		</button>
	{/each}
</div>
