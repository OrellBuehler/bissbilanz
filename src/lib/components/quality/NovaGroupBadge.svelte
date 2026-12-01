<script lang="ts">
	import { cn } from '$lib/utils';
	import { NOVA_CLASS } from '$lib/utils/colors';
	import * as m from '$lib/paraglide/messages';

	type Props = {
		group: 1 | 2 | 3 | 4;
	};

	let { group }: Props = $props();

	const labels: Record<number, () => string> = {
		1: () => m.quality_nova_1(),
		2: () => m.quality_nova_2(),
		3: () => m.quality_nova_3(),
		4: () => m.quality_nova_4()
	};

	const label = $derived(labels[group]());
</script>

<!-- The group's description, then its number in the group's official colour. -->
<span class="inline-flex items-center gap-2.5">
	<span class="type-label text-ink-secondary">{label}</span>
	<span
		class={cn(
			'flex size-[22px] shrink-0 items-center justify-center rounded-[4px] font-mono text-xs font-semibold',
			NOVA_CLASS[group]
		)}
		aria-label="{m.quality_nova()} {group}"
		role="img">{group}</span
	>
</span>
