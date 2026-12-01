<script lang="ts">
	import { goto } from '$app/navigation';
	import { page } from '$app/state';
	import { browser } from '$app/env';
	import { toast } from 'svelte-sonner';
	import * as Sentry from '@sentry/sveltekit';
	import Star from '@lucide/svelte/icons/star';
	import Ellipsis from '@lucide/svelte/icons/ellipsis';
	import { Button } from '$lib/components/ui/button/index.js';
	import { Input } from '$lib/components/ui/input/index.js';
	import { Label } from '$lib/components/ui/label/index.js';
	import { Switch } from '$lib/components/ui/switch/index.js';
	import * as DropdownMenu from '$lib/components/ui/dropdown-menu/index.js';
	import NutriScoreSelector from '$lib/components/quality/NutriScoreSelector.svelte';
	import FoodQualityPanel from '$lib/components/quality/FoodQualityPanel.svelte';
	import ImageUploadField from '$lib/components/shared/ImageUploadField.svelte';
	import MergeFoodDialog from '$lib/components/foods/MergeFoodDialog.svelte';
	import ScreenHeader from '$lib/components/ledger/ScreenHeader.svelte';
	import HeaderAction from '$lib/components/ledger/HeaderAction.svelte';
	import HeaderTextAction from '$lib/components/ledger/HeaderTextAction.svelte';
	import HeroNumber from '$lib/components/ledger/HeroNumber.svelte';
	import MacroSplitBar from '$lib/components/ledger/MacroSplitBar.svelte';
	import MacroColumns, { type MacroColumn } from '$lib/components/ledger/MacroColumns.svelte';
	import LedgerSection from '$lib/components/ledger/LedgerSection.svelte';
	import LedgerRow from '$lib/components/ledger/LedgerRow.svelte';
	import BottomActionBar from '$lib/components/ledger/BottomActionBar.svelte';
	import Stepper from '$lib/components/ledger/Stepper.svelte';
	import { api } from '$lib/api/client';
	import { removeImage, uploadImage } from '$lib/utils/image-upload';
	import { round2, formatGrams, formatKcal, parseDecimalInput } from '$lib/utils/number';
	import { getCurrentMealByTime } from '$lib/utils/meals';
	import { mealLabel } from '$lib/utils/meal-label';
	import { today, currentTime24h, timeToIsoString } from '$lib/utils/dates';
	import { CATEGORY_ORDER, NUTRIENTS_BY_CATEGORY } from '$lib/nutrients';
	import { categoryLabel, nutrientName } from '$lib/nutrients-i18n';
	import { useLiveQuery } from '$lib/db/live.svelte';
	import { foodService } from '$lib/services/food-service.svelte';
	import { entryService } from '$lib/services/entry-service.svelte';
	import { openLogFood } from '$lib/stores/log-food.svelte';
	import * as m from '$lib/paraglide/messages';
	import type { components } from '$lib/api/generated/schema';

	const VALID_GRADES = ['a', 'b', 'c', 'd', 'e'] as const;
	type Grade = (typeof VALID_GRADES)[number];

	function toGrade(v: string | null): Grade | null {
		return VALID_GRADES.includes(v as Grade) ? (v as Grade) : null;
	}

	let editing = $state(false);
	let saving = $state(false);
	let uploading = $state(false);
	let enriching = $state(false);
	let logging = $state(false);
	let initialized = $state(false);
	let servings = $state(1);

	let name = $state('');
	let brand = $state('');
	let servingSize = $state(0);
	let calories = $state(0);
	let protein = $state(0);
	let carbs = $state(0);
	let fat = $state(0);
	let fiber = $state(0);
	let isFavorite = $state(false);
	let imageUrl: string | null = $state(null);
	let nutriScore = $state<Grade | null>(null);

	const foodId = $derived(page.params.id!);
	const foodQuery = useLiveQuery(() => foodService.foodById(foodId));
	const food = $derived(foodQuery.value);

	type Food = components['schemas']['Food'];
	let mergeOpen = $state(false);

	const meal = getCurrentMealByTime();

	const onMergeCompleted = () => {
		// This food is the merge source, so it no longer exists — leave the page.
		// Refresh before navigating so the foods list doesn't show a stale row.
		void foodService.refresh();
		void goto('/foods');
	};

	$effect(() => {
		if (browser) {
			void foodService.refreshById(foodId);
		}
	});

	const fillForm = () => {
		if (!food) return;
		name = food.name;
		brand = food.brand ?? '';
		servingSize = round2(food.servingSize);
		calories = round2(food.calories);
		protein = round2(food.protein);
		carbs = round2(food.carbs);
		fat = round2(food.fat);
		fiber = round2(food.fiber);
		isFavorite = food.isFavorite;
		imageUrl = food.imageUrl;
		nutriScore = toGrade(food.nutriScore);
	};

	$effect(() => {
		if (food && !initialized) {
			fillForm();
			initialized = true;
		}
	});

	// ── Figures for the chosen amount ──────────────────────────────────
	const unit = $derived(food?.servingUnit ?? 'g');
	const amount = $derived(food ? Math.round(servings * food.servingSize * 10) / 10 : 0);
	const amountText = $derived(`${formatGrams(amount)} ${unit}`);
	const scaled = (value: number | null | undefined) => (value ?? 0) * servings;

	const split = $derived.by(() => {
		if (!food) return { protein: 0, carbs: 0, fat: 0 };
		const p = food.protein * 4;
		const c = food.carbs * 4;
		const f = food.fat * 9;
		const total = p + c + f;
		if (total <= 0) return { protein: 0, carbs: 0, fat: 0 };
		return {
			protein: Math.round((p / total) * 100),
			carbs: Math.round((c / total) * 100),
			fat: Math.round((f / total) * 100)
		};
	});

	const columns = $derived.by((): MacroColumn[] =>
		food
			? [
					{
						key: 'protein',
						label: m.macro_protein(),
						value: formatGrams(scaled(food.protein)),
						suffix: ' g'
					},
					{
						key: 'carbs',
						label: m.macro_carbs(),
						value: formatGrams(scaled(food.carbs)),
						suffix: ' g'
					},
					{ key: 'fat', label: m.macro_fat(), value: formatGrams(scaled(food.fat)), suffix: ' g' },
					{
						key: 'fiber',
						label: m.macro_fiber(),
						value: formatGrams(scaled(food.fiber)),
						suffix: ' g'
					}
				]
			: []
	);

	const nutrientGroups = $derived.by(() => {
		if (!food) return [];
		const values = food as unknown as Record<string, number | null | undefined>;
		return CATEGORY_ORDER.map((category) => ({
			category,
			rows: NUTRIENTS_BY_CATEGORY[category]
				.filter((def) => typeof values[def.key] === 'number')
				.map((def) => ({
					key: def.key,
					label: nutrientName(def),
					value: `${formatGrams(scaled(values[def.key]))} ${def.unit}`
				}))
		})).filter((group) => group.rows.length > 0);
	});

	const hasQuality = $derived(
		!!food &&
			(!!food.nutriScore ||
				!!food.novaGroup ||
				(food.additives?.length ?? 0) > 0 ||
				!!food.ingredientsText)
	);

	const eyebrow = $derived(
		[food?.brand, m.ledger_per_amount({ amount: amountText })].filter(Boolean).join(' · ')
	);

	// ── Actions ────────────────────────────────────────────────────────
	// Back to wherever the food was opened from; the foods list for a deep link.
	const close = () => {
		if (history.length > 1) history.back();
		else void goto('/foods');
	};

	const logFoodNow = async () => {
		if (!food || logging) return;
		logging = true;
		try {
			const date = today();
			await entryService.create({
				foodId: food.id,
				mealType: meal,
				servings,
				date,
				eatenAt: timeToIsoString(currentTime24h(), date) ?? undefined
			});
			toast.success(m.ledger_logged({ name: food.name, meal: mealLabel(meal) }));
		} catch (err) {
			Sentry.captureException(err, { extra: { foodId: food.id } });
			toast.error(m.ledger_log_failed({ name: food.name }));
		} finally {
			logging = false;
		}
	};

	const handleImageUpload = async (file: File) => {
		if (!food || uploading) return;
		uploading = true;
		try {
			const newUrl = await uploadImage(file, { type: 'food', id: food.id });
			if (newUrl) imageUrl = newUrl;
		} finally {
			uploading = false;
		}
	};

	const handleImageRemove = async () => {
		if (!food || uploading) return;
		uploading = true;
		try {
			if (await removeImage({ type: 'food', id: food.id })) imageUrl = null;
		} finally {
			uploading = false;
		}
	};

	const toggleFavorite = async () => {
		if (!food) return;
		isFavorite = !isFavorite;
		await api.PATCH('/api/foods/{id}', {
			params: { path: { id: food.id } },
			body: { isFavorite }
		});
		void foodService.refreshById(food.id);
	};

	const saveChanges = async () => {
		if (!food) return;
		saving = true;
		try {
			const { error } = await api.PATCH('/api/foods/{id}', {
				params: { path: { id: food.id } },
				body: {
					name,
					brand: brand || null,
					servingSize,
					calories,
					protein,
					carbs,
					fat,
					fiber,
					isFavorite,
					imageUrl,
					nutriScore
				}
			});
			if (!error) {
				toast.success(m.detail_saved());
				void foodService.refreshById(food.id);
				editing = false;
			} else {
				toast.error(m.detail_save_failed());
			}
		} catch (err) {
			Sentry.captureException(err, { extra: { foodId: food?.id } });
			toast.error(m.detail_save_failed());
		} finally {
			saving = false;
		}
	};

	const cancelEdit = () => {
		fillForm();
		editing = false;
	};

	const enrichFood = async () => {
		if (!food?.barcode) return;
		enriching = true;
		try {
			const result = await foodService.enrichFromOff(food.id);
			if (result === 'updated') {
				initialized = false;
				toast.success(m.quality_enrich_success());
			} else if (result === 'unchanged') {
				toast(m.quality_enrich_nothing_new());
			} else if (result === 'not_found') {
				toast(m.quality_off_not_found());
			} else if (result === 'offline') {
				toast.error(m.quality_enrich_offline());
			} else {
				toast.error(m.quality_enrich_failed());
			}
		} catch (err) {
			Sentry.captureException(err, { extra: { foodId: food.id } });
			toast.error(m.quality_enrich_failed());
		} finally {
			enriching = false;
		}
	};
</script>

{#if !food && !initialized}
	<ScreenHeader title={m.nav_foods()} backHref="/foods" backLabel={m.back_to_foods()} />
	<p class="type-label py-6 text-ink-secondary">{m.favorites_loading()}</p>
{:else if food && editing}
	<!-- Edit mode: the same fields as before, as labelled inputs. -->
	<div class="mx-auto flex max-w-[40rem] flex-col gap-6 pb-8">
		<ScreenHeader title={m.ledger_edit()} eyebrow={food.name}>
			{#snippet actions()}
				<HeaderTextAction dismiss onclick={cancelEdit}>{m.cancel()}</HeaderTextAction>
				<HeaderTextAction onclick={saveChanges} disabled={saving || uploading}>
					{saving ? m.detail_saving() : m.save_changes()}
				</HeaderTextAction>
			{/snippet}
		</ScreenHeader>

		<ImageUploadField
			{name}
			{imageUrl}
			{uploading}
			onUpload={handleImageUpload}
			onRemove={handleImageRemove}
		/>

		<LedgerRow labelSize="body" class="min-h-14">
			{#snippet labelContent()}
				<Label for="food-favorite" class="type-body font-normal text-ink"
					>{m.mark_as_favorite()}</Label
				>
			{/snippet}
			{#snippet valueContent()}
				<Switch id="food-favorite" checked={isFavorite} onCheckedChange={toggleFavorite} />
			{/snippet}
		</LedgerRow>

		<div class="grid gap-4">
			<div class="grid gap-2">
				<Label for="food-name">{m.food_form_name()}</Label>
				<Input id="food-name" bind:value={name} />
			</div>
			<div class="grid gap-2">
				<Label for="food-brand">{m.food_form_brand()}</Label>
				<Input id="food-brand" bind:value={brand} />
			</div>
			<div class="grid gap-2">
				<Label for="food-serving">{m.food_form_serving_size()}</Label>
				<Input id="food-serving" type="number" bind:value={servingSize} min="0" step="0.1" />
			</div>
			<div class="grid grid-cols-1 gap-4 sm:grid-cols-2">
				<div class="grid gap-2">
					<Label for="food-calories">{m.food_form_calories()}</Label>
					<Input id="food-calories" type="number" bind:value={calories} min="0" step="0.1" />
				</div>
				<div class="grid gap-2">
					<Label for="food-protein">{m.food_form_protein()}</Label>
					<Input id="food-protein" type="number" bind:value={protein} min="0" step="0.1" />
				</div>
				<div class="grid gap-2">
					<Label for="food-carbs">{m.food_form_carbs()}</Label>
					<Input id="food-carbs" type="number" bind:value={carbs} min="0" step="0.1" />
				</div>
				<div class="grid gap-2">
					<Label for="food-fat">{m.food_form_fat()}</Label>
					<Input id="food-fat" type="number" bind:value={fat} min="0" step="0.1" />
				</div>
				<div class="grid gap-2">
					<Label for="food-fiber">{m.food_form_fiber()}</Label>
					<Input id="food-fiber" type="number" bind:value={fiber} min="0" step="0.1" />
				</div>
			</div>
			<div class="grid gap-2">
				<Label>{m.quality_nutriscore()}</Label>
				<NutriScoreSelector value={nutriScore} onchange={(v) => (nutriScore = v)} />
			</div>
		</div>

		<Button size="lg" class="w-full" onclick={saveChanges} disabled={saving || uploading}>
			{saving ? m.detail_saving() : m.save_changes()}
		</Button>
	</div>
{:else if food}
	<!-- Fills the screen so the action bar sits at the bottom even for a short food. -->
	<div class="mx-auto flex min-h-[calc(100dvh-1.75rem)] max-w-[40rem] flex-col gap-5 md:max-w-none">
		<ScreenHeader size="large" {eyebrow} title={food.name}>
			{#snippet leading()}
				<HeaderTextAction dismiss class="-ml-3" onclick={close}>{m.ledger_close()}</HeaderTextAction
				>
			{/snippet}
			{#snippet actions()}
				<HeaderAction
					label={isFavorite ? m.ledger_favorite_remove() : m.ledger_favorite_add()}
					icon={Star}
					filled={isFavorite}
					aria-pressed={isFavorite}
					onclick={toggleFavorite}
				/>
				<DropdownMenu.Root>
					<DropdownMenu.Trigger>
						{#snippet child({ props })}
							<HeaderAction {...props} label={m.ledger_more_actions()} icon={Ellipsis} />
						{/snippet}
					</DropdownMenu.Trigger>
					<DropdownMenu.Content align="end" class="min-w-56">
						<DropdownMenu.Item onclick={() => openLogFood({ foodId: food.id })}>
							{m.ledger_log_with_details()}
						</DropdownMenu.Item>
						{#if food.barcode}
							<DropdownMenu.Item disabled={enriching} onclick={enrichFood}>
								{enriching ? m.quality_enriching() : m.quality_enrich()}
							</DropdownMenu.Item>
						{/if}
						<DropdownMenu.Item onclick={() => (mergeOpen = true)}>
							{m.foods_merge()}
						</DropdownMenu.Item>
					</DropdownMenu.Content>
				</DropdownMenu.Root>
				<HeaderTextAction onclick={() => (editing = true)}>{m.ledger_edit()}</HeaderTextAction>
			{/snippet}
		</ScreenHeader>

		<div class="grid gap-x-14 gap-y-5 md:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
			<div class="flex min-w-0 flex-col gap-5">
				<div class="flex items-end justify-between gap-4">
					<HeroNumber
						value={formatKcal(scaled(food.calories))}
						unit={m.ledger_kcal()}
						size="display"
					/>
					{#if food.imageUrl}
						<img
							src={food.imageUrl}
							alt=""
							class="size-16 shrink-0 rounded-[10px] object-cover"
							loading="lazy"
						/>
					{/if}
				</div>
				<div class="flex flex-col gap-2.5">
					<MacroSplitBar
						label={m.ledger_split_description(split)}
						segments={[
							{ share: food.protein * 4, fillClass: 'bg-protein' },
							{ share: food.carbs * 4, fillClass: 'bg-carbs' },
							{ share: food.fat * 9, fillClass: 'bg-fat' }
						]}
					/>
					<MacroColumns {columns} />
				</div>
			</div>

			<div class="flex min-w-0 flex-col gap-5 md:gap-6">
				{#each nutrientGroups as group (group.category)}
					<LedgerSection title={categoryLabel(group.category)}>
						{#each group.rows as row (row.key)}
							<LedgerRow label={row.label} value={row.value} density="dense" />
						{/each}
					</LedgerSection>
				{:else}
					<p class="type-label text-ink-secondary">{m.ledger_nutrients_none()}</p>
				{/each}
				{#if hasQuality}
					<LedgerSection title={m.ledger_quality()}>
						<FoodQualityPanel
							nutriScore={toGrade(food.nutriScore)}
							novaGroup={food.novaGroup as 1 | 2 | 3 | 4 | null}
							additives={food.additives}
							ingredientsText={food.ingredientsText}
						/>
					</LedgerSection>
				{/if}
				{#if food.barcode}
					<LedgerSection title={m.ledger_barcode()}>
						<LedgerRow label={m.ledger_barcode()} value={food.barcode} density="dense" />
					</LedgerSection>
				{/if}
			</div>
		</div>

		<BottomActionBar class="mt-auto">
			<Stepper
				value={servings}
				onChange={(v) => (servings = v)}
				step={0.25}
				min={0.25}
				max={100}
				size={52}
				format={(v) => formatGrams(Math.round(v * food.servingSize * 10) / 10)}
				parse={(text) => parseDecimalInput(text) / food.servingSize}
				suffix=" {unit}"
				label={m.ledger_servings()}
				decrementLabel={m.ledger_less()}
				incrementLabel={m.ledger_more()}
				valueText={amountText}
			/>
			<!-- Long meal names (German) wrap to a second line rather than being cut. -->
			<Button
				size="lg"
				class="min-w-0 flex-1 px-4 leading-tight whitespace-normal"
				disabled={logging}
				onclick={logFoodNow}
			>
				{m.ledger_log_to_meal({ meal: mealLabel(meal) })}
			</Button>
		</BottomActionBar>
	</div>
{/if}

{#if food}
	<MergeFoodDialog
		bind:open={mergeOpen}
		candidates={[food as unknown as Food]}
		onClose={() => (mergeOpen = false)}
		onCompleted={onMergeCompleted}
	/>
{/if}
