<script lang="ts">
	import { today, daysAgo } from '$lib/utils/dates';
	import { Input } from '$lib/components/ui/input/index.js';
	import SegmentedRange from '$lib/components/ledger/SegmentedRange.svelte';
	import * as m from '$lib/paraglide/messages';

	type RangeOption = { key: string; label: () => string; from?: string };

	let {
		onRangeChange,
		ranges: customRanges,
		activeRange: initialRange
	}: {
		onRangeChange: (start: string, end: string) => void;
		ranges?: RangeOption[];
		activeRange?: string;
	} = $props();

	const defaultRanges: RangeOption[] = [
		{ key: '7d', label: () => m.charts_7d() },
		{ key: '30d', label: () => m.charts_30d() },
		{ key: 'custom', label: () => m.charts_custom() }
	];

	const ranges = $derived(customRanges ?? defaultRanges);
	// svelte-ignore state_referenced_locally
	let activeRange = $state(initialRange ?? ranges[0]?.key ?? '7d');

	let customStart = $state('');
	let customEnd = $state('');

	const maxDate = today();

	const selectRange = (key: string) => {
		activeRange = key;
		if (key === 'custom') return;
		const range = ranges.find((r) => r.key === key);
		if (range?.from) {
			onRangeChange(range.from, today());
			return;
		}
		if (key === '7d') {
			onRangeChange(daysAgo(7), today());
		} else if (key === '30d') {
			onRangeChange(daysAgo(30), today());
		} else if (key === '90d') {
			onRangeChange(daysAgo(90), today());
		} else if (key === 'all') {
			onRangeChange('2000-01-01', today());
		}
	};

	const applyCustomRange = () => {
		if (customStart && customEnd && customStart <= customEnd) {
			onRangeChange(customStart, customEnd);
		}
	};
</script>

<!-- The Ledger segmented range; "custom" reveals two outlined date fields. -->
<div class="flex flex-wrap items-center gap-3">
	<SegmentedRange
		options={ranges.map((r) => ({ value: r.key, label: r.label() }))}
		value={activeRange}
		onChange={selectRange}
		label={m.ledger_insights_chart_range()}
		mono={ranges.every((r) => r.key !== 'custom')}
	/>

	{#if activeRange === 'custom'}
		<div class="flex min-w-0 items-center gap-2">
			<Input
				type="date"
				class="num min-w-0 flex-1"
				max={customEnd || maxDate}
				aria-label={m.maintenance_start()}
				bind:value={customStart}
				onchange={applyCustomRange}
			/>
			<span class="type-label text-ink-secondary" aria-hidden="true">–</span>
			<Input
				type="date"
				class="num min-w-0 flex-1"
				min={customStart}
				max={maxDate}
				aria-label={m.maintenance_end()}
				bind:value={customEnd}
				onchange={applyCustomRange}
			/>
		</div>
	{/if}
</div>
