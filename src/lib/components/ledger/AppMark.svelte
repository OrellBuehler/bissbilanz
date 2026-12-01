<script lang="ts">
	import { cn } from '$lib/utils';

	type Props = {
		/** Rendered width in px; below 24 the small-size cut is used. */
		width?: number;
		class?: string;
		/** Decorative by default; pass a label when the mark stands alone. */
		label?: string;
	};

	let { width = 22, class: className, label }: Props = $props();

	// "Bissgleich": an equals sign whose upper bar has a bite out of its top edge.
	// Same geometry as static/icon.svg, drawn in currentColor for both themes.
	const path = $derived(
		width < 24
			? 'M0 0H47.875A21 21 0 0 0 88.125 0H100V30H0ZM0 46H100V76H0Z'
			: 'M0 0H50.604A21 21 0 0 0 91.396 0H100V30H0ZM0 46H100V76H0Z'
	);
</script>

<svg
	viewBox="0 0 100 76"
	{width}
	height={(width * 76) / 100}
	class={cn('shrink-0', className)}
	role={label ? 'img' : undefined}
	aria-label={label}
	aria-hidden={label ? undefined : 'true'}><path fill="currentColor" d={path} /></svg
>
