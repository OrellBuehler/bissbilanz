<script lang="ts">
	import ChatPhotos from '$lib/components/chat/ChatPhotos.svelte';
	import { previewsOf, type StoredPhoto } from '$lib/outbox/photos';

	type Props = { photos: StoredPhoto[]; class?: string };

	let { photos, class: className }: Props = $props();
</script>

{#if photos.length > 0}
	{#await previewsOf(photos) then urls}
		<ChatPhotos {urls} class={className} />
	{/await}
{/if}
