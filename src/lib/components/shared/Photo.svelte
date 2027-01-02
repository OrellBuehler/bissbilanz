<script lang="ts">
	import type { HTMLImgAttributes } from 'svelte/elements';
	import { photoSrc } from '$lib/photos/photo-src.svelte';

	type Props = Omit<HTMLImgAttributes, 'src'> & { src: string };

	let { src, alt = '', ...rest }: Props = $props();

	const photo = photoSrc(() => src);
</script>

{#if photo.current}
	<img src={photo.current} {alt} {...rest} />
{/if}
