<script lang="ts" module>
	import { type VariantProps, tv } from 'tailwind-variants';

	export const badgeVariants = tv({
		base: 'type-label aria-invalid:text-destructive inline-flex w-fit shrink-0 items-center justify-center gap-1 overflow-hidden font-medium whitespace-nowrap [&>svg]:pointer-events-none [&>svg]:size-3',
		variants: {
			variant: {
				default: 'text-ink [a&]:hover:underline',
				secondary: 'text-ink-secondary [a&]:hover:text-ink',
				destructive: 'text-destructive [a&]:hover:underline',
				outline: 'rounded-[6px] border border-hairline px-1.5 py-0.5 text-ink [a&]:hover:bg-raised'
			}
		},
		defaultVariants: {
			variant: 'default'
		}
	});

	export type BadgeVariant = VariantProps<typeof badgeVariants>['variant'];
</script>

<script lang="ts">
	import type { HTMLAnchorAttributes } from 'svelte/elements';
	import { cn, type WithElementRef } from '$lib/utils.js';

	let {
		ref = $bindable(null),
		href,
		class: className,
		variant = 'default',
		children,
		...restProps
	}: WithElementRef<HTMLAnchorAttributes> & {
		variant?: BadgeVariant;
	} = $props();
</script>

<svelte:element
	this={href ? 'a' : 'span'}
	bind:this={ref}
	data-slot="badge"
	{href}
	class={cn(badgeVariants({ variant }), className)}
	{...restProps}
>
	{@render children?.()}
</svelte:element>
