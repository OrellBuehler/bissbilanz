<script lang="ts">
	import { RangeCalendar as RangeCalendarPrimitive } from 'bits-ui';
	import { buttonVariants } from '$lib/components/ui/button/index.js';
	import { cn } from '$lib/utils.js';

	let {
		ref = $bindable(null),
		class: className,
		...restProps
	}: RangeCalendarPrimitive.DayProps = $props();
</script>

<RangeCalendarPrimitive.Day
	bind:ref
	class={cn(
		buttonVariants({ variant: 'ghost' }),
		'num flex size-(--cell-size) flex-col items-center justify-center gap-1 rounded-md p-0 text-sm leading-none font-normal whitespace-nowrap text-ink select-none',
		// Today: an ink underline, so it reads without colour
		'[&[data-today]:not([data-selected])]:font-semibold [&[data-today]:not([data-selected])]:underline [&[data-today]:not([data-selected])]:decoration-2 [&[data-today]:not([data-selected])]:underline-offset-4 data-[range-middle]:rounded-none',
		// range Start
		'data-[range-start]:bg-ink data-[range-start]:text-on-ink data-[range-start]:hover:bg-ink',
		// range End
		'data-[range-end]:bg-ink data-[range-end]:text-on-ink data-[range-end]:hover:bg-ink',
		// Outside months
		'[&[data-outside-month]:not([data-selected])]:text-ink-tertiary',
		// Disabled
		'data-[disabled]:pointer-events-none data-[disabled]:text-ink-tertiary',
		// Unavailable
		'data-[unavailable]:line-through',
		// focus
		'focus:relative',
		// inner spans
		'[&>span]:text-xs [&>span]:opacity-70',
		className
	)}
	{...restProps}
/>
