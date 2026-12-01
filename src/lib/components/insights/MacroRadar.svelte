<script lang="ts">
	import LedgerRow from '$lib/components/ledger/LedgerRow.svelte';
	import MacroSourcesModal from './MacroSourcesModal.svelte';
	import { MACRO_COLORS } from '$lib/colors';
	import { MACRO_BAR_CLASS } from '$lib/utils/colors';
	import {
		radarAverages,
		radarPercentages,
		type DayRow,
		type Goals,
		type MacroKey
	} from '$lib/utils/insights';
	import { formatGrams } from '$lib/utils/number';
	import * as m from '$lib/paraglide/messages';

	let {
		rows,
		goals,
		days
	}: {
		rows: DayRow[];
		goals: Goals | null;
		/** Length of the period `rows` covers, for the top-sources query. */
		days: number;
	} = $props();

	type Axis = {
		key: Exclude<MacroKey, 'calories'>;
		label: () => string;
		goalKey: keyof Goals;
		color: string;
	};

	let sourcesAxis = $state<Axis | null>(null);
	let sourcesOpen = $state(false);

	const axes: Axis[] = [
		{
			key: 'protein',
			label: () => m.macro_protein(),
			goalKey: 'proteinGoal',
			color: MACRO_COLORS.protein
		},
		{ key: 'carbs', label: () => m.macro_carbs(), goalKey: 'carbGoal', color: MACRO_COLORS.carbs },
		{ key: 'fat', label: () => m.macro_fat(), goalKey: 'fatGoal', color: MACRO_COLORS.fat },
		{ key: 'fiber', label: () => m.macro_fiber(), goalKey: 'fiberGoal', color: MACRO_COLORS.fiber }
	];

	const averages = $derived(radarAverages(rows));
	const percentages = $derived(radarPercentages(averages, goals));

	// Percentages are capped at 150 by radarPercentages; the goal ring sits at 100.
	const cx = 100;
	const cy = 100;
	const radius = 64;
	const angleStep = 360 / axes.length;

	function polarToCart(angleDeg: number, r: number): { x: number; y: number } {
		const rad = ((angleDeg - 90) * Math.PI) / 180;
		return { x: cx + r * Math.cos(rad), y: cy + r * Math.sin(rad) };
	}

	function polygonPoints(values: number[]): string {
		return values
			.map((v, i) => {
				const { x, y } = polarToCart(i * angleStep, (v / 100) * radius);
				return `${x},${y}`;
			})
			.join(' ');
	}

	const gridLevels = [25, 50, 75];
</script>

{#if !goals}
	<p class="type-body-dense text-ink-secondary">{m.insights_no_goals()}</p>
{:else}
	{#snippet axisLabel(i: number, align: string)}
		<div class="flex min-w-0 flex-col {align}">
			<span class="type-label font-medium text-ink">{axes[i].label()}</span>
			<span class="type-meta text-ink-secondary">{Math.round(percentages[i])}%</span>
		</div>
	{/snippet}
	<!-- An ink outline without fill; the dashed outline is the goal, the dots carry the macro colours. -->
	<div
		class="grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-x-2 gap-y-1"
		role="img"
		aria-label={m.ledger_insights_radar_label({
			values: axes.map((axis, i) => `${axis.label()} ${Math.round(percentages[i])}%`).join(', ')
		})}
	>
		<div></div>
		{@render axisLabel(0, 'items-center text-center')}
		<div></div>
		{@render axisLabel(3, 'items-end text-right')}
		<svg viewBox="0 0 200 200" class="size-36 sm:size-44" aria-hidden="true">
			{#each gridLevels as level (level)}
				<polygon
					points={polygonPoints(axes.map(() => level))}
					class="fill-none stroke-hairline"
					stroke-width="1"
				/>
			{/each}
			{#each axes as axis, i (axis.key)}
				{@const end = polarToCart(i * angleStep, radius)}
				<line x1={cx} y1={cy} x2={end.x} y2={end.y} class="stroke-hairline" stroke-width="1" />
			{/each}
			<polygon
				points={polygonPoints(axes.map(() => 100))}
				class="fill-none stroke-ink-secondary"
				stroke-width="1"
				stroke-dasharray="4 3"
			/>
			<polygon
				points={polygonPoints(percentages)}
				class="fill-none stroke-ink"
				stroke-width="2"
				stroke-linejoin="round"
			/>
			{#each axes as axis, i (axis.key)}
				{@const pt = polarToCart(i * angleStep, (percentages[i] / 100) * radius)}
				<circle cx={pt.x} cy={pt.y} r="4.5" style:fill={axis.color} />
			{/each}
		</svg>
		{@render axisLabel(1, 'items-start text-left')}
		<div></div>
		{@render axisLabel(2, 'items-center text-center')}
		<div></div>
	</div>

	<div class="flex flex-col">
		{#each axes as axis, i (axis.key)}
			<!-- The radar says how far off a macro is, not why: each row opens the foods
			     that contributed the most of it. -->
			<LedgerRow
				label={axis.label()}
				suffix={m.ledger_insights_of_goal()}
				meta="{formatGrams(averages[axis.key])} / {formatGrams(goals[axis.goalKey])} g"
				value="{Math.round(percentages[i])}%"
				valueTone="ink"
				chevron
				ariaLabel={m.insights_macro_sources_open({ macro: axis.label() })}
				onclick={() => {
					sourcesAxis = axis;
					sourcesOpen = true;
				}}
			>
				{#snippet leading()}
					<span
						class="size-2.5 shrink-0 rounded-[2px] {MACRO_BAR_CLASS[axis.key]}"
						aria-hidden="true"
					></span>
				{/snippet}
			</LedgerRow>
		{/each}
	</div>
{/if}

{#if sourcesAxis}
	<MacroSourcesModal
		bind:open={sourcesOpen}
		macro={sourcesAxis.key}
		label={sourcesAxis.label()}
		fillClass={MACRO_BAR_CLASS[sourcesAxis.key]}
		{days}
		{rows}
	/>
{/if}
