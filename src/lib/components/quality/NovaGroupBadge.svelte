<script lang="ts">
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

<!-- A typographic mark: the group's description, then its number in a 1.5 ink box. -->
<span class="inline-flex items-center gap-2.5">
	<span class="type-label text-ink-secondary">{label}</span>
	<span
		class="flex size-[22px] shrink-0 items-center justify-center rounded-[4px] border-[1.5px] border-ink font-mono text-xs font-semibold text-ink"
		aria-label="{m.quality_nova()} {group}"
		role="img">{group}</span
	>
</span>
