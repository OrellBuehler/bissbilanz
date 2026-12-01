<script lang="ts" module>
	import { cn, type WithElementRef } from '$lib/utils.js';
	import type { HTMLAnchorAttributes, HTMLButtonAttributes } from 'svelte/elements';
	import { type VariantProps, tv } from 'tailwind-variants';

	// Ledger buttons: primary is solid ink, secondary (outline/secondary) a 1.5
	// ink outline, tertiary (ghost) plain text, destructive the destructive
	// colour as text and outline (never a filled red slab). No shadows. Sizes:
	// sm 36, default 44 (inline), lg 52 (bottom bars); radius 10, 12 for lg.
	export const buttonVariants = tv({
		base: "aria-invalid:border-destructive inline-flex shrink-0 cursor-pointer items-center justify-center gap-2 rounded-[10px] font-sans font-semibold whitespace-nowrap transition-colors disabled:pointer-events-none aria-disabled:pointer-events-none [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4",
		variants: {
			variant: {
				default:
					'bg-ink text-on-ink hover:bg-ink/88 disabled:bg-raised disabled:text-ink-tertiary aria-disabled:bg-raised aria-disabled:text-ink-tertiary',
				destructive:
					'border-[1.5px] border-destructive bg-transparent text-destructive hover:bg-destructive/8 disabled:border-hairline disabled:text-ink-tertiary aria-disabled:border-hairline aria-disabled:text-ink-tertiary',
				outline:
					'border-[1.5px] border-ink bg-transparent text-ink hover:bg-raised disabled:border-hairline disabled:text-ink-tertiary aria-disabled:border-hairline aria-disabled:text-ink-tertiary',
				secondary:
					'border-[1.5px] border-ink bg-transparent text-ink hover:bg-raised disabled:border-hairline disabled:text-ink-tertiary aria-disabled:border-hairline aria-disabled:text-ink-tertiary',
				ghost:
					'font-medium text-ink hover:bg-raised disabled:text-ink-tertiary aria-disabled:text-ink-tertiary',
				link: 'h-auto! px-0! font-medium text-ledger-accent underline-offset-4 hover:underline disabled:text-ink-tertiary'
			},
			size: {
				default: 'h-11 px-4 text-[0.9375rem] has-[>svg]:px-3.5',
				sm: 'h-9 gap-1.5 px-3 text-sm has-[>svg]:px-2.5',
				lg: 'h-13 rounded-xl px-6 text-base has-[>svg]:px-5',
				icon: 'size-11',
				'icon-sm': 'size-9',
				'icon-lg': 'size-13 rounded-xl'
			}
		},
		defaultVariants: {
			variant: 'default',
			size: 'default'
		}
	});

	export type ButtonVariant = VariantProps<typeof buttonVariants>['variant'];
	export type ButtonSize = VariantProps<typeof buttonVariants>['size'];

	export type ButtonProps = WithElementRef<HTMLButtonAttributes> &
		WithElementRef<HTMLAnchorAttributes> & {
			variant?: ButtonVariant;
			size?: ButtonSize;
		};
</script>

<script lang="ts">
	let {
		class: className,
		variant = 'default',
		size = 'default',
		ref = $bindable(null),
		href = undefined,
		type = 'button',
		disabled,
		children,
		...restProps
	}: ButtonProps = $props();
</script>

{#if href}
	<a
		bind:this={ref}
		data-slot="button"
		class={cn(buttonVariants({ variant, size }), className)}
		href={disabled ? undefined : href}
		aria-disabled={disabled}
		role={disabled ? 'link' : undefined}
		tabindex={disabled ? -1 : undefined}
		{...restProps}
	>
		{@render children?.()}
	</a>
{:else}
	<button
		bind:this={ref}
		data-slot="button"
		class={cn(buttonVariants({ variant, size }), className)}
		{type}
		{disabled}
		{...restProps}
	>
		{@render children?.()}
	</button>
{/if}
