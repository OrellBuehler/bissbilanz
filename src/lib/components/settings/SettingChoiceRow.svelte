<script lang="ts" module>
	export type SettingChoice = {
		value: string;
		label: string;
		disabled?: boolean;
	};
</script>

<script lang="ts">
	import ChevronsUpDown from '@lucide/svelte/icons/chevrons-up-down';
	import * as DropdownMenu from '$lib/components/ui/dropdown-menu/index.js';
	import { cn } from '$lib/utils';

	type Props = {
		label: string;
		description?: string;
		value: string;
		options: SettingChoice[];
		onChange: (value: string) => void;
		/** Shown when the value matches no option. */
		valueLabel?: string;
		mono?: boolean;
		disabled?: boolean;
		divider?: boolean;
		id?: string;
		class?: string;
	};

	let {
		label,
		description,
		value,
		options,
		onChange,
		valueLabel,
		mono = false,
		disabled = false,
		divider = true,
		id,
		class: className
	}: Props = $props();

	const current = $derived(
		valueLabel ?? options.find((option) => option.value === value)?.label ?? value
	);
</script>

<!-- A choice as a value row: the current value sits right, the row opens a menu. -->
<div class={cn('flex min-h-12 min-w-0', divider && 'border-b border-hairline', className)}>
	<DropdownMenu.Root>
		<DropdownMenu.Trigger {disabled}>
			{#snippet child({ props })}
				<button
					{...props}
					{id}
					type="button"
					class="-mx-2 flex min-w-0 flex-1 items-center gap-3 rounded-md px-2 py-3 text-left transition-colors hover:bg-raised disabled:pointer-events-none data-[state=open]:bg-raised"
				>
					<span class="flex min-w-0 flex-1 flex-col gap-0.5">
						<span class={cn('type-body break-words', disabled ? 'text-ink-tertiary' : 'text-ink')}
							>{label}</span
						>
						{#if description}
							<span class="type-label text-ink-secondary">{description}</span>
						{/if}
					</span>
					<span
						class={cn(
							'max-w-[55%] shrink-0 text-right text-ink-secondary',
							mono ? 'type-row-value-large' : 'type-body-dense'
						)}>{current}</span
					>
					<ChevronsUpDown class="size-4 shrink-0 text-ink-secondary" strokeWidth={2} />
				</button>
			{/snippet}
		</DropdownMenu.Trigger>
		<DropdownMenu.Content align="end" class="max-w-[calc(100vw-3rem)] min-w-52">
			<DropdownMenu.RadioGroup {value} onValueChange={(next) => next !== value && onChange(next)}>
				{#each options as option (option.value)}
					<DropdownMenu.RadioItem
						value={option.value}
						disabled={option.disabled}
						class={cn('text-[0.9375rem]', mono && 'font-mono')}
					>
						{option.label}
					</DropdownMenu.RadioItem>
				{/each}
			</DropdownMenu.RadioGroup>
		</DropdownMenu.Content>
	</DropdownMenu.Root>
</div>
