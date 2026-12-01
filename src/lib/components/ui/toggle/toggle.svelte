<script lang="ts" module>
	import { type VariantProps, tv } from 'tailwind-variants';

	export const toggleVariants = tv({
		base: "inline-flex items-center justify-center gap-2 rounded-[10px] text-sm font-medium whitespace-nowrap text-ink-secondary transition-colors hover:bg-raised hover:text-ink data-[state=on]:bg-ink data-[state=on]:text-on-ink data-[state=on]:hover:bg-ink aria-invalid:border-destructive disabled:pointer-events-none disabled:text-ink-tertiary [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4",
		variants: {
			variant: {
				default: 'bg-transparent',
				outline: 'border-[1.5px] border-ink bg-transparent'
			},
			size: {
				default: 'h-11 min-w-11 px-3',
				sm: 'h-9 min-w-9 px-2.5',
				lg: 'h-12 min-w-12 px-4'
			}
		},
		defaultVariants: {
			variant: 'default',
			size: 'default'
		}
	});

	export type ToggleVariant = VariantProps<typeof toggleVariants>['variant'];
	export type ToggleSize = VariantProps<typeof toggleVariants>['size'];
	export type ToggleVariants = VariantProps<typeof toggleVariants>;
</script>

<script lang="ts">
	import { Toggle as TogglePrimitive } from 'bits-ui';
	import { cn } from '$lib/utils.js';

	let {
		ref = $bindable(null),
		pressed = $bindable(false),
		class: className,
		size = 'default',
		variant = 'default',
		...restProps
	}: TogglePrimitive.RootProps & {
		variant?: ToggleVariant;
		size?: ToggleSize;
	} = $props();
</script>

<TogglePrimitive.Root
	bind:ref
	bind:pressed
	data-slot="toggle"
	class={cn(toggleVariants({ variant, size }), className)}
	{...restProps}
/>
