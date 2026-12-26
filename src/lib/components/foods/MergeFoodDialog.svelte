<script lang="ts">
	import { ResponsiveModal } from '$lib/components/ui/responsive-modal/index.js';
	import { liveQuery } from 'dexie';
	import { useLiveQuery } from '$lib/db/live.svelte';
	import type { DexieFood } from '$lib/db/types';
	import { Button } from '$lib/components/ui/button/index.js';
	import { Input } from '$lib/components/ui/input/index.js';
	import * as RadioGroup from '$lib/components/ui/radio-group/index.js';
	import OutlinedField from '$lib/components/ledger/OutlinedField.svelte';
	import SectionHeader from '$lib/components/ledger/SectionHeader.svelte';
	import { macroLine } from '$lib/components/ledger/MacroLine.svelte';
	import Search from '@lucide/svelte/icons/search';
	import Check from '@lucide/svelte/icons/check';
	import X from '@lucide/svelte/icons/x';
	import { cn } from '$lib/utils';
	import * as m from '$lib/paraglide/messages';
	import { api } from '$lib/api/client';
	import { toast } from 'svelte-sonner';
	import type { components } from '$lib/api/generated/schema';
	import { ALL_NUTRIENT_KEYS, NUTRIENT_BY_KEY } from '$lib/nutrients';
	import { nutrientLabel } from '$lib/nutrients-i18n';
	import { foodService } from '$lib/services/food-service.svelte';
	import { formatKcal, formatNumber, parseDecimalInput } from '$lib/utils/number';
	import * as Sentry from '@sentry/sveltekit';

	type Food = components['schemas']['Food'];

	const KEEPER_PICKER_LIMIT = 50;

	type Props = {
		open: boolean;
		candidates: Food[];
		onClose: () => void;
		onCompleted?: () => void;
	};

	let { open = $bindable(false), candidates, onClose, onCompleted }: Props = $props();

	let keeperId = $state<string | null>(null);
	let keeperSearch = $state('');
	let overrides = $state<Record<string, unknown>>({});
	let merging = $state(false);

	const CORE_FIELDS = [
		'name',
		'brand',
		'servingSize',
		'servingUnit',
		'calories',
		'protein',
		'carbs',
		'fat',
		'fiber',
		'barcode',
		'isFavorite',
		'rating',
		'ratingNote',
		'nutriScore',
		'novaGroup',
		'additives',
		'ingredientsText',
		'imageUrl'
	] as const;

	const FIELD_LABELS = {
		name: () => m.food_field_name(),
		brand: () => m.food_field_brand(),
		servingSize: () => m.food_field_serving_size(),
		servingUnit: () => m.food_field_serving_unit(),
		calories: () => m.food_field_calories(),
		protein: () => m.food_field_protein(),
		carbs: () => m.food_field_carbs(),
		fat: () => m.food_field_fat(),
		fiber: () => m.food_field_fiber(),
		barcode: () => m.food_field_barcode(),
		isFavorite: () => m.food_field_is_favorite(),
		rating: () => m.ledger_rating(),
		ratingNote: () => m.ledger_rating_note(),
		nutriScore: () => m.food_field_nutri_score(),
		novaGroup: () => m.food_field_nova_group(),
		additives: () => m.food_field_additives(),
		ingredientsText: () => m.food_field_ingredients_text(),
		imageUrl: () => m.food_field_image_url()
	} as const;

	function fieldLabel(field: string): string {
		const fn = (FIELD_LABELS as Record<string, () => string>)[field];
		if (fn) return fn();
		const def = NUTRIENT_BY_KEY.get(field);
		if (def) return nutrientLabel(def);
		return field;
	}

	$effect(() => {
		if (open) {
			overrides = {};
			if (candidates.length >= 2) {
				keeperId = candidates[0]?.id ?? null;
			} else {
				keeperId = null;
			}
			keeperSearch = '';
		}
	});

	// The keeper candidates come from the local mirror's bounded search, which
	// also matches barcodes; the mirror can hold 100k foods and is never loaded whole.
	const pickerPool = useLiveQuery(
		() =>
			candidates.length === 1
				? foodService.search(keeperSearch, { limit: KEEPER_PICKER_LIMIT, barcode: true })
				: liveQuery(async (): Promise<DexieFood[]> => []),
		[] as DexieFood[]
	);
	const keeperPickerResults = $derived.by(() => {
		const sourceIds = new Set(candidates.map((c) => c.id));
		return (pickerPool.value as unknown as Food[]).filter((f) => !sourceIds.has(f.id));
	});

	// Virtualization for the keeper picker — handles arbitrary food counts
	// without rendering thousands of DOM nodes.
	const ROW_HEIGHT = 60;
	const VIEWPORT_HEIGHT = 320; // matches max-h-80 below
	const OVERSCAN = 4;

	let pickerScrollEl = $state<HTMLDivElement | null>(null);
	let scrollTop = $state(0);

	function onPickerScroll(e: Event) {
		scrollTop = (e.currentTarget as HTMLDivElement).scrollTop;
	}

	$effect(() => {
		// Reset scroll when the result set changes (e.g. user types in search).
		void keeperSearch;
		if (pickerScrollEl) {
			pickerScrollEl.scrollTop = 0;
			scrollTop = 0;
		}
	});

	const pickerWindow = $derived.by(() => {
		const total = keeperPickerResults.length;
		const startIndex = Math.max(0, Math.floor(scrollTop / ROW_HEIGHT) - OVERSCAN);
		const visibleCount = Math.ceil(VIEWPORT_HEIGHT / ROW_HEIGHT) + OVERSCAN * 2;
		const endIndex = Math.min(total, startIndex + visibleCount);
		return {
			startIndex,
			endIndex,
			items: keeperPickerResults.slice(startIndex, endIndex),
			totalHeight: total * ROW_HEIGHT,
			offsetY: startIndex * ROW_HEIGHT
		};
	});

	let pickedKeeper = $state<Food | null>(null);
	const keeper = $derived<Food | null>(
		keeperId
			? (candidates.find((f) => f.id === keeperId) ??
					(pickedKeeper?.id === keeperId ? pickedKeeper : null))
			: null
	);

	const sources = $derived<Food[]>(keeper ? candidates.filter((c) => c.id !== keeper.id) : []);

	const allMergeFields = $derived([...CORE_FIELDS, ...ALL_NUTRIENT_KEYS]);

	function isEmpty(value: unknown): boolean {
		if (value === null || value === undefined) return true;
		if (typeof value === 'string' && value.trim() === '') return true;
		if (Array.isArray(value) && value.length === 0) return true;
		return false;
	}

	const isNumber = (value: unknown) => typeof value === 'number';

	function fmt(value: unknown): string {
		if (value === null || value === undefined) return '—';
		if (value === '') return '—';
		if (typeof value === 'boolean') return value ? '✓' : '✗';
		if (Array.isArray(value)) return value.length === 0 ? '—' : value.join(', ');
		if (typeof value === 'number') return formatNumber(value);
		return String(value);
	}

	type ChoiceRow = {
		field: string;
		label: string;
		auto: unknown;
		choices: Array<{ key: string; label: string; value: unknown; foodIds: string[] }>;
	};

	const diffRows = $derived.by<ChoiceRow[]>(() => {
		if (!keeper || sources.length === 0) return [];
		const rows: ChoiceRow[] = [];
		// Stars and note belong together: both come from the first food that has either.
		const verdict = [keeper, ...sources].find((f) => f.rating || !isEmpty(f.ratingNote));
		for (const field of allMergeFields) {
			const k = (keeper as Record<string, unknown>)[field];
			const sourceValues = sources.map((s) => ({
				foodId: s.id,
				value: (s as Record<string, unknown>)[field]
			}));

			const allEqual = sourceValues.every((sv) => valuesEqual(sv.value, k));
			if (allEqual) continue;

			let auto: unknown;
			if (field === 'isFavorite') {
				auto = Boolean(k) || sourceValues.some((sv) => Boolean(sv.value));
			} else if (field === 'rating' || field === 'ratingNote') {
				auto = verdict?.[field];
			} else if (isEmpty(k)) {
				const firstNonEmpty = sourceValues.find((sv) => !isEmpty(sv.value));
				auto = firstNonEmpty ? firstNonEmpty.value : k;
			} else {
				auto = k;
			}

			const seen = new Map<string, { label: string; value: unknown; foodIds: string[] }>();
			const keeperKey = JSON.stringify(k ?? null);
			seen.set(keeperKey, {
				label: m.foods_merge_field_keeper(),
				value: k,
				foodIds: [keeper.id]
			});
			for (const sv of sourceValues) {
				const sk = JSON.stringify(sv.value ?? null);
				if (seen.has(sk)) {
					seen.get(sk)!.foodIds.push(sv.foodId);
				} else {
					seen.set(sk, {
						label: m.foods_merge_field_source(),
						value: sv.value,
						foodIds: [sv.foodId]
					});
				}
			}

			const choices = Array.from(seen.entries()).map(([key, v]) => ({
				key,
				label: v.label,
				value: v.value,
				foodIds: v.foodIds
			}));
			rows.push({ field, label: fieldLabel(field), auto, choices });
		}
		return rows;
	});

	function valuesEqual(a: unknown, b: unknown): boolean {
		if (a === b) return true;
		if (a == null && b == null) return true;
		if (Array.isArray(a) && Array.isArray(b)) {
			if (a.length !== b.length) return false;
			return a.every((v, i) => v === b[i]);
		}
		return false;
	}

	function getCurrentValue(row: ChoiceRow): unknown {
		if (row.field in overrides) return overrides[row.field];
		return row.auto;
	}

	function selectionKey(row: ChoiceRow): string {
		const current = getCurrentValue(row);
		const matched = row.choices.find((c) => valuesEqual(c.value, current));
		return matched ? matched.key : '__custom__';
	}

	function chooseValue(row: ChoiceRow, key: string) {
		if (key === '__custom__') {
			if (!(row.field in overrides)) {
				overrides = { ...overrides, [row.field]: row.auto };
			}
			return;
		}
		const choice = row.choices.find((c) => c.key === key);
		if (!choice) return;
		const next = { ...overrides };
		delete next[row.field];
		if (!valuesEqual(choice.value, row.auto)) {
			next[row.field] = choice.value;
		}
		overrides = next;
	}

	function setCustomValue(row: ChoiceRow, raw: string) {
		const def = NUTRIENT_BY_KEY.get(row.field);
		const isNumeric =
			def !== undefined ||
			[
				'servingSize',
				'calories',
				'protein',
				'carbs',
				'fat',
				'fiber',
				'novaGroup',
				'rating'
			].includes(row.field);
		const isArray = row.field === 'additives';
		let parsed: unknown;
		if (raw === '') {
			parsed = isArray ? [] : null;
		} else if (isArray) {
			parsed = raw
				.split(',')
				.map((s) => s.trim())
				.filter((s) => s.length > 0);
		} else if (isNumeric) {
			const n = parseDecimalInput(raw);
			parsed = Number.isNaN(n) ? raw : n;
		} else {
			parsed = raw;
		}
		overrides = { ...overrides, [row.field]: parsed };
	}

	function customDisplayValue(row: ChoiceRow): string {
		const v = getCurrentValue(row);
		if (v === null || v === undefined) return '';
		if (Array.isArray(v)) return v.join(', ');
		if (typeof v === 'number') return formatNumber(v);
		return String(v);
	}

	async function performMerge() {
		if (!keeper || sources.length === 0) return;
		merging = true;

		try {
			const { error } = await api.POST('/api/foods/merge', {
				body: {
					keeperId: keeper.id,
					sourceIds: sources.map((s) => s.id),
					overrides: Object.keys(overrides).length > 0 ? overrides : undefined
				}
			});
			if (error) {
				toast.error(m.foods_merge_failed());
				return;
			}
			toast.success(m.foods_merge_success());
			await foodService.removeLocal(sources.map((s) => s.id));
			await foodService.refresh();
			onCompleted?.();
			onClose();
		} catch (err) {
			Sentry.captureException(err, {
				extra: { keeperId: keeper.id, sourceIds: sources.map((s) => s.id) }
			});
			toast.error(m.foods_merge_failed());
		} finally {
			merging = false;
		}
	}

	const sourceLabel = $derived(candidates[0]?.name ?? '');
</script>

<ResponsiveModal
	bind:open
	openFull
	title={m.foods_merge_title()}
	description={m.foods_merge_description({ source: sourceLabel })}
	onAnimationEnd={(isOpen) => {
		if (!isOpen) onClose();
	}}
>
	<div class="flex flex-col gap-7 pt-2">
		{#if candidates.length === 1}
			<!-- Keeper picker: search the food database, pick the food to keep. -->
			<section class="flex flex-col gap-3" aria-labelledby="merge-keeper-heading">
				<SectionHeader id="merge-keeper-heading" title={m.foods_merge_pick_keeper()} />
				<OutlinedField
					icon={Search}
					type="search"
					placeholder={m.foods_merge_search_placeholder()}
					label={m.foods_merge_search_placeholder()}
					bind:value={keeperSearch}
				/>
				{#if keeperPickerResults.length === 0}
					<p class="type-label py-6 text-ink-secondary">{m.foods_merge_no_keeper_results()}</p>
				{:else}
					<div
						bind:this={pickerScrollEl}
						onscroll={onPickerScroll}
						class="max-h-80 overflow-y-auto"
						role="listbox"
						aria-label={m.foods_merge_pick_keeper()}
					>
						<div style="height: {pickerWindow.totalHeight}px; position: relative;">
							<div
								style="position: absolute; top: 0; left: 0; right: 0; transform: translateY({pickerWindow.offsetY}px);"
							>
								{#each pickerWindow.items as food, i (food.id)}
									{@const picked = keeperId === food.id}
									<button
										type="button"
										role="option"
										aria-selected={picked}
										style="height: {ROW_HEIGHT}px;"
										class="flex w-full items-center gap-3 border-b border-hairline px-1 text-left transition-colors hover:bg-raised"
										onclick={() => {
											keeperId = food.id;
											pickedKeeper = food;
										}}
										data-index={pickerWindow.startIndex + i}
									>
										<span
											aria-hidden="true"
											class="flex size-5 shrink-0 items-center justify-center rounded-full border-[1.5px] border-ink"
										>
											{#if picked}<span class="size-2.5 rounded-full bg-ink"></span>{/if}
										</span>
										<span class="flex min-w-0 flex-1 flex-col gap-[3px]">
											<span class={cn('type-body truncate text-ink', picked && 'font-semibold')}
												>{food.name}</span
											>
											<span class="truncate text-ink-secondary">
												{#if food.brand}<span class="type-label">{food.brand}</span>{/if}<span
													class="type-meta">{food.brand ? ' · ' : ''}{macroLine(food)}</span
												>
											</span>
										</span>
										<span class="type-row-value-large shrink-0 text-ink"
											>{formatKcal(food.calories)}</span
										>
									</button>
								{/each}
							</div>
						</div>
					</div>
				{/if}
			</section>
		{:else}
			<!-- Group mode: pick the keeper among the duplicates. -->
			<section class="flex flex-col" aria-labelledby="merge-keeper-heading">
				<SectionHeader id="merge-keeper-heading" title={m.foods_merge_pick_keeper()} />
				<RadioGroup.Root
					bind:value={keeperId as string}
					class="gap-0"
					aria-labelledby="merge-keeper-heading"
				>
					{#each candidates as food (food.id)}
						<label
							class="flex min-h-15 cursor-pointer items-center gap-3 border-b border-hairline py-2 transition-colors hover:bg-raised"
						>
							<RadioGroup.Item value={food.id} />
							<span class="flex min-w-0 flex-1 flex-col gap-[3px]">
								<span class="type-body truncate text-ink">{food.name}</span>
								<span class="truncate text-ink-secondary">
									{#if food.brand}<span class="type-label">{food.brand}</span>{/if}<span
										class="type-meta">{food.brand ? ' · ' : ''}{macroLine(food)}</span
									>
								</span>
								{#if food.barcode}
									<span class="type-meta truncate text-ink-secondary">{food.barcode}</span>
								{/if}
							</span>
							<span class="type-row-value-large shrink-0 text-ink">{formatKcal(food.calories)}</span
							>
						</label>
					{/each}
				</RadioGroup.Root>
			</section>
		{/if}

		{#if keeper && sources.length > 0}
			<section class="flex flex-col" aria-labelledby="merge-preview-heading">
				<SectionHeader id="merge-preview-heading" title={m.foods_merge_preview_title()} />
				{#if diffRows.length === 0}
					<p class="type-label py-3 text-ink-secondary">{m.foods_merge_no_differences()}</p>
				{:else}
					<p class="type-label pt-3 pb-1 text-ink-secondary">{m.foods_merge_preview_hint()}</p>
					{#each diffRows as row (row.field)}
						<div class="flex flex-col gap-1 border-b border-hairline py-3">
							<p class="type-body-dense font-semibold text-ink" id="merge-field-{row.field}">
								{row.label}
							</p>
							<RadioGroup.Root
								value={selectionKey(row)}
								onValueChange={(v) => chooseValue(row, v)}
								class="gap-0"
								aria-labelledby="merge-field-{row.field}"
							>
								{#each row.choices as choice (choice.key)}
									<label class="flex min-h-10 cursor-pointer items-center gap-3">
										<RadioGroup.Item value={choice.key} />
										<span class="type-label w-16 shrink-0 text-ink-secondary">{choice.label}</span>
										<span
											class={cn(
												'min-w-0 flex-1 break-words text-ink',
												isNumber(choice.value) ? 'type-row-value' : 'type-body-dense'
											)}
										>
											{#if typeof choice.value === 'boolean'}
												{#if choice.value}
													<Check class="size-4 text-ink" aria-label="✓" />
												{:else}
													<X class="size-4 text-ink-secondary" aria-label="✗" />
												{/if}
											{:else}
												{fmt(choice.value)}
											{/if}
										</span>
									</label>
								{/each}
								<label class="flex min-h-12 cursor-pointer items-center gap-3">
									<RadioGroup.Item value="__custom__" />
									<span class="type-label w-16 shrink-0 text-ink-secondary"
										>{m.foods_merge_field_custom()}</span
									>
									<Input
										class="h-10 min-w-0 flex-1 text-[0.9375rem]"
										aria-label="{row.label}: {m.foods_merge_field_custom()}"
										value={selectionKey(row) === '__custom__' ? customDisplayValue(row) : ''}
										oninput={(e) =>
											setCustomValue(row, (e.currentTarget as HTMLInputElement).value)}
										onfocus={() => chooseValue(row, '__custom__')}
									/>
								</label>
							</RadioGroup.Root>
						</div>
					{/each}
				{/if}
			</section>
		{/if}
	</div>

	{#snippet footer()}
		<Button variant="outline" size="lg" onclick={() => onClose()} disabled={merging}>
			{m.foods_merge_cancel()}
		</Button>
		<Button
			size="lg"
			class="min-w-0 flex-1"
			onclick={performMerge}
			disabled={merging || !keeper || sources.length === 0}
		>
			{m.foods_merge_confirm()}
		</Button>
	{/snippet}
</ResponsiveModal>
