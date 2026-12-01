<script lang="ts">
	import { NavigationMenu as NavigationMenuPrimitive } from 'bits-ui';
	import { cn } from '$lib/utils.js';

	let {
		ref = $bindable(null),
		class: className,
		...restProps
	}: NavigationMenuPrimitive.LinkProps = $props();
</script>

<NavigationMenuPrimitive.Link
	bind:ref
	data-slot="navigation-menu-link"
	class={cn(
		"data-[active=true]:bg-raised data-[active=true]:font-semibold hover:bg-raised focus:bg-raised [&_svg:not([class*='text-'])]:text-ink-secondary flex flex-col gap-1 rounded-md p-2 text-sm text-ink transition-colors [&_svg:not([class*='size-'])]:size-4",
		className
	)}
	{...restProps}
/>
