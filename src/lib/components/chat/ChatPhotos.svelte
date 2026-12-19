<script lang="ts">
	import AiTaskPhotoViewer from '$lib/components/ai-tasks/AiTaskPhotoViewer.svelte';
	import { cn } from '$lib/utils';
	import * as m from '$lib/paraglide/messages';

	type Props = {
		urls: string[];
		size?: 'small' | 'large';
		class?: string;
	};

	let { urls, size = 'small', class: className }: Props = $props();

	let open = $state(false);
	let index = $state(0);
</script>

{#if urls.length > 0}
	<div class={cn('flex flex-wrap gap-1.5', className)}>
		{#each urls as url, position (position)}
			<button
				type="button"
				class={cn(
					'shrink-0 overflow-hidden rounded-xl bg-raised',
					size === 'large' ? 'size-30' : 'size-22'
				)}
				aria-label={m.chat_web_photo({ number: position + 1 })}
				onclick={() => {
					index = position;
					open = true;
				}}
			>
				<img src={url} alt="" loading="lazy" class="size-full object-cover" />
			</button>
		{/each}
	</div>
	<AiTaskPhotoViewer {urls} bind:open bind:index />
{/if}
