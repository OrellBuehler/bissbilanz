<script lang="ts">
	import { Menubar as MenubarPrimitive } from 'bits-ui';
	import { cn } from '$lib/utils.js';

	let {
		ref = $bindable(null),
		class: className,
		inset = undefined,
		variant = 'default',
		...restProps
	}: MenubarPrimitive.ItemProps & {
		inset?: boolean;
		variant?: 'default' | 'destructive';
	} = $props();
</script>

<MenubarPrimitive.Item
	bind:ref
	data-slot="menubar-item"
	data-inset={inset}
	data-variant={variant}
	class={cn(
		"focus:bg-raised focus:text-ink data-[variant=destructive]:text-destructive data-[variant=destructive]:focus:bg-raised data-[variant=destructive]:focus:text-destructive data-[variant=destructive]:*:[svg]:!text-destructive [&_svg:not([class*='text-'])]:text-ink-secondary relative flex cursor-default items-center gap-2 rounded-md px-2 min-h-10 py-2 text-sm outline-hidden select-none data-[disabled]:pointer-events-none data-[disabled]:text-ink-tertiary data-[inset]:ps-8 [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4",
		className
	)}
	{...restProps}
/>
