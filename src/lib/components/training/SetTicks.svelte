<script lang="ts">
	import { cn } from '$lib/utils';
	import type { TrainingSet } from '$lib/training/types';

	type Props = { sets: TrainingSet[]; currentId: string | null };

	let { sets, currentId }: Props = $props();
</script>

<!-- One thin tick per set: done ink, the current one accent, open hairline. -->
<div class="flex h-1 w-full gap-1" aria-hidden="true">
	{#each sets as set (set.id)}
		<span
			class={cn(
				'h-1 flex-1 rounded-[2px]',
				set.status === 'done'
					? 'bg-ink'
					: set.id === currentId
						? 'bg-ledger-accent'
						: 'bg-hairline',
				set.kind === 'warmup' && 'max-w-6'
			)}
		></span>
	{/each}
</div>
