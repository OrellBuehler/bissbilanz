<script lang="ts">
	import { PinInput as InputOTPPrimitive } from 'bits-ui';
	import { cn } from '$lib/utils.js';

	let {
		ref = $bindable(null),
		cell,
		class: className,
		...restProps
	}: InputOTPPrimitive.CellProps = $props();
</script>

<InputOTPPrimitive.Cell
	{cell}
	bind:ref
	data-slot="input-otp-slot"
	class={cn(
		'num relative flex size-11 items-center justify-center border-y-[1.5px] border-e-[1.5px] border-ink bg-ground text-base text-ink transition-colors first:rounded-s-[10px] first:border-s-[1.5px] last:rounded-e-[10px] aria-invalid:border-destructive',
		cell.isActive && 'z-10 outline-2 outline-offset-2 outline-ring',
		className
	)}
	{...restProps}
>
	{cell.char}
	{#if cell.hasFakeCaret}
		<div class="pointer-events-none absolute inset-0 flex items-center justify-center">
			<div class="animate-caret-blink h-4 w-px bg-ink duration-1000"></div>
		</div>
	{/if}
</InputOTPPrimitive.Cell>
