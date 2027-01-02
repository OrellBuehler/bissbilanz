<script lang="ts" module>
	export type WidgetVisibility = {
		chart: boolean;
		favorites: boolean;
		recipeSuggestions: boolean;
		supplements: boolean;
		weight: boolean;
		mealBreakdown: boolean;
		topFoods: boolean;
		sleep: boolean;
		fasting: boolean;
		water: boolean;
		activity: boolean;
		notes: boolean;
		training: boolean;
		ratingPrompt: boolean;
	};
</script>

<script lang="ts">
	import { Switch } from '$lib/components/ui/switch/index.js';
	import { ResponsiveModal } from '$lib/components/ui/responsive-modal/index.js';
	import SettingRow from '$lib/components/ledger/SettingRow.svelte';
	import { SortableList, sortItems } from '@rodrigodagostino/svelte-sortable-list';
	import { autoScroll } from '@rodrigodagostino/svelte-sortable-list/modules';
	import { withTrainingSection } from '$lib/utils/widget-order';
	import GripVertical from '@lucide/svelte/icons/grip-vertical';
	import * as m from '$lib/paraglide/messages';

	type WidgetDef = { name: () => string; desc: () => string };

	const WIDGET_DEFS: Record<string, WidgetDef> = {
		fasting: {
			name: () => m.settings_widget_fasting(),
			desc: () => m.settings_widget_fasting_desc()
		},
		water: {
			name: () => m.settings_widget_water(),
			desc: () => m.settings_widget_water_desc()
		},
		activity: {
			name: () => m.settings_widget_activity(),
			desc: () => m.settings_widget_activity_desc()
		},
		notes: {
			name: () => m.settings_widget_notes(),
			desc: () => m.settings_widget_notes_desc()
		},
		streaks: {
			name: () => m.settings_section_streaks(),
			desc: () => m.settings_section_streaks_desc()
		},
		favorites: {
			name: () => m.settings_widget_favorites(),
			desc: () => m.settings_widget_favorites_desc()
		},
		'recipe-suggestions': {
			name: () => m.settings_widget_recipe_suggestions(),
			desc: () => m.settings_widget_recipe_suggestions_desc()
		},
		supplements: {
			name: () => m.settings_widget_supplements(),
			desc: () => m.settings_widget_supplements_desc()
		},
		weight: {
			name: () => m.settings_widget_weight(),
			desc: () => m.settings_widget_weight_desc()
		},
		'meal-breakdown': {
			name: () => m.settings_widget_meal_breakdown(),
			desc: () => m.settings_widget_meal_breakdown_desc()
		},
		'top-foods': {
			name: () => m.settings_widget_top_foods(),
			desc: () => m.settings_widget_top_foods_desc()
		},
		sleep: {
			name: () => m.settings_widget_sleep(),
			desc: () => m.settings_widget_sleep_desc()
		},
		training: {
			name: () => m.training_title(),
			desc: () => m.training_widget_desc()
		},
		daylog: {
			name: () => m.settings_section_daylog(),
			desc: () => m.settings_section_daylog_desc()
		}
	};

	// Which preference switches each section on and off; sections without one
	// (the day log, streaks) are always shown.
	const TOGGLES: Record<string, { pref: string; key: keyof WidgetVisibility }> = {
		favorites: { pref: 'showFavoritesWidget', key: 'favorites' },
		'recipe-suggestions': { pref: 'showRecipeSuggestionsWidget', key: 'recipeSuggestions' },
		supplements: { pref: 'showSupplementsWidget', key: 'supplements' },
		weight: { pref: 'showWeightWidget', key: 'weight' },
		'meal-breakdown': { pref: 'showMealBreakdownWidget', key: 'mealBreakdown' },
		'top-foods': { pref: 'showTopFoodsWidget', key: 'topFoods' },
		sleep: { pref: 'showSleepWidget', key: 'sleep' },
		fasting: { pref: 'showFastingWidget', key: 'fasting' },
		water: { pref: 'showWaterWidget', key: 'water' },
		activity: { pref: 'showActivityWidget', key: 'activity' },
		notes: { pref: 'showNotesWidget', key: 'notes' },
		training: { pref: 'showTrainingWidget', key: 'training' }
	};

	type Props = {
		order: string[];
		visibility: WidgetVisibility;
		/** Whether workouts are switched on: only then is there a card to place. */
		training: boolean;
		onSavePreference: (key: string, value: unknown) => void;
	};

	let { order: savedOrder, visibility, training, onSavePreference }: Props = $props();

	const order = $derived(training ? withTrainingSection(savedOrder) : savedOrder);

	let open = $state(false);
	let widgetOrder = $state<Array<{ id: string; key: string } & WidgetDef>>([]);

	// Keys that keep their slot in the saved order but have no row here:
	// 'day-properties' is a placeholder for older clients that still render the
	// combined day card; 'chart' and 'summary' are the headline and the macro
	// columns, which Today always shows now. Older apps still read their slots.
	const hiddenKeys = $derived(
		new Set(['day-properties', 'chart', 'summary', ...(training ? [] : ['training'])])
	);

	$effect(() => {
		widgetOrder = order
			.filter((key) => !hiddenKeys.has(key))
			.map((key) => ({
				id: key,
				key,
				name: WIDGET_DEFS[key]?.name ?? (() => key),
				desc: WIDGET_DEFS[key]?.desc ?? (() => '')
			}));
	});

	// "How was it?" has a row and a switch but no place in the order, so it counts
	// beside the sections.
	const shownCount = $derived(
		widgetOrder.filter((w) => !TOGGLES[w.key] || visibility[TOGGLES[w.key].key]).length +
			(visibility.ratingPrompt ? 1 : 0)
	);

	// While a section is dragged the bottom sheet must not follow the pointer.
	let sorting = $state(false);

	const handleSort = (event: SortableList.RootEvents['ondragend']) => {
		sorting = false;
		const { draggedItemIndex, targetItemIndex, isCanceled } = event;
		if (isCanceled || targetItemIndex === null || targetItemIndex === draggedItemIndex) return;
		widgetOrder = sortItems(widgetOrder, draggedItemIndex, targetItemIndex);
		const visible = widgetOrder.map((w) => w.key).values();
		const newOrder = order.map((key) => (hiddenKeys.has(key) ? key : visible.next().value!));
		onSavePreference('widgetOrder', newOrder);
	};
</script>

<SettingRow
	label={m.ledger_settings_dashboard_layout()}
	value={m.ledger_settings_count_of({
		count: String(shownCount),
		total: String(widgetOrder.length + 1)
	})}
	chevron
	onclick={() => (open = true)}
/>

<ResponsiveModal
	bind:open
	title={m.ledger_settings_dashboard_layout()}
	description={m.ledger_settings_dashboard_layout_desc()}
>
	<div data-vaul-no-drag={sorting ? '' : undefined}>
		<div class="flex min-h-15 items-center gap-2 border-b border-hairline">
			<span class="-ml-2 size-9 shrink-0"></span>
			<div class="flex min-w-0 flex-1 flex-col gap-0.5 py-2.5">
				<label for="widget-rating-prompt" class="type-body text-ink">
					{m.ledger_rating_prompt_title()}
				</label>
				<span class="type-label text-ink-secondary">{m.ledger_settings_rating_prompt_desc()}</span>
			</div>
			<Switch
				id="widget-rating-prompt"
				checked={visibility.ratingPrompt}
				onCheckedChange={(v) => onSavePreference('showRatingPromptWidget', v)}
			/>
		</div>
		<SortableList.Root
			gap={0}
			modules={[autoScroll()]}
			ondragstart={() => (sorting = true)}
			ondragend={handleSort}
		>
			{#each widgetOrder as widget, index (widget.id)}
				{@const toggle = TOGGLES[widget.key]}
				<SortableList.Item id={widget.id} {index}>
					<div class="flex min-h-15 items-center gap-2 border-b border-hairline bg-ground">
						<SortableList.Handle>
							<span
								class="-ml-2 flex size-9 cursor-grab items-center justify-center text-ink-tertiary"
							>
								<GripVertical class="size-[18px]" />
							</span>
						</SortableList.Handle>
						<div class="flex min-w-0 flex-1 flex-col gap-0.5 py-2.5">
							{#if toggle}
								<label for="widget-{widget.key}" class="type-body text-ink">{widget.name()}</label>
							{:else}
								<span class="type-body text-ink">{widget.name()}</span>
							{/if}
							<span class="type-label text-ink-secondary">{widget.desc()}</span>
						</div>
						{#if toggle}
							<Switch
								id="widget-{widget.key}"
								checked={visibility[toggle.key]}
								onCheckedChange={(v) => onSavePreference(toggle.pref, v)}
							/>
						{/if}
					</div>
				</SortableList.Item>
			{/each}
		</SortableList.Root>
	</div>
</ResponsiveModal>
