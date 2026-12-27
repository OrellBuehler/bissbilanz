<script lang="ts">
	import Star from '@lucide/svelte/icons/star';
	import { cn } from '$lib/utils';
	import { MAX_RATING, starsLabel } from '$lib/utils/rating';

	type Props = {
		/** Stars set, 1 to 5; null or absent while unrated. */
		value?: number | null;
		/** The tapped star; null when it was the set one, which clears the rating. */
		onChange: (value: number | null) => void;
		/** Names the group, e.g. "Rating". */
		label: string;
		disabled?: boolean;
		class?: string;
	};

	let { value, onChange, label, disabled = false, class: className }: Props = $props();

	const stars = Array.from({ length: MAX_RATING }, (_, i) => i + 1);
</script>

<!-- Five stars to tap (44x44 each); tapping the set one again clears the rating. -->
<div role="group" aria-label={label} class={cn('-ml-2 flex gap-2', className)}>
	{#each stars as star (star)}
		<button
			type="button"
			class="inline-flex size-11 items-center justify-center rounded-lg text-ink transition-colors hover:bg-raised disabled:pointer-events-none disabled:text-ink-tertiary"
			aria-label={starsLabel(star)}
			aria-pressed={value === star}
			{disabled}
			onclick={() => onChange(value === star ? null : star)}
		>
			<Star
				class="size-7"
				fill={star <= (value ?? 0) ? 'currentColor' : 'none'}
				strokeWidth={1.6}
			/>
		</button>
	{/each}
</div>
