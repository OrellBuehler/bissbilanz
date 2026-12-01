<script lang="ts">
	import { buttonVariants } from '$lib/components/ui/button/index.js';
	import { cn } from '$lib/utils.js';
	import { Calendar as CalendarPrimitive } from 'bits-ui';

	let {
		ref = $bindable(null),
		class: className,
		...restProps
	}: CalendarPrimitive.DayProps = $props();
</script>

<CalendarPrimitive.Day
	bind:ref
	class={cn(
		buttonVariants({ variant: 'ghost' }),
		'num flex size-(--cell-size) flex-col items-center justify-center gap-1 rounded-md p-0 text-sm leading-none font-normal whitespace-nowrap text-ink select-none',
		// Today: an ink underline, so it reads without colour
		'[&[data-today]:not([data-selected])]:font-semibold [&[data-today]:not([data-selected])]:underline [&[data-today]:not([data-selected])]:decoration-2 [&[data-today]:not([data-selected])]:underline-offset-4',
		'data-[selected]:bg-ink data-[selected]:text-on-ink data-[selected]:hover:bg-ink',
		// Outside months
		'[&[data-outside-month]:not([data-selected])]:text-ink-tertiary',
		// Disabled
		'data-[disabled]:pointer-events-none data-[disabled]:text-ink-tertiary',
		// Unavailable
		'data-[unavailable]:text-ink-tertiary data-[unavailable]:line-through',
		// focus
		'focus:relative',
		// inner spans
		'[&>span]:text-xs [&>span]:opacity-70',
		className
	)}
	{...restProps}
/>
