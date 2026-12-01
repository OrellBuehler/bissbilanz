<script lang="ts">
	import SectionCount from '$lib/components/shared/SectionCount.svelte';
	import { ResponsiveModal } from '$lib/components/ui/responsive-modal/index.js';
	import { Button } from '$lib/components/ui/button/index.js';
	import SectionHeader from '$lib/components/ledger/SectionHeader.svelte';
	import LedgerRow from '$lib/components/ledger/LedgerRow.svelte';
	import UnderlineTabs from '$lib/components/ledger/UnderlineTabs.svelte';
	import MonoText from '$lib/components/shared/MonoText.svelte';
	import LoaderCircle from '@lucide/svelte/icons/loader-circle';
	import FileArchive from '@lucide/svelte/icons/file-archive';
	import { toast } from 'svelte-sonner';
	import * as Sentry from '@sentry/sveltekit';
	import * as m from '$lib/paraglide/messages';
	import { foodService } from '$lib/services/food-service.svelte';
	import { recipeService } from '$lib/services/recipe-service.svelte';
	import FoodConflictCard from './FoodConflictCard.svelte';
	import RecipeConflictCard from './RecipeConflictCard.svelte';
	import NewFoodsList from './NewFoodsList.svelte';
	import ResolutionToggle from './ResolutionToggle.svelte';
	import {
		applyToAll,
		buildResolutions,
		clearMapping,
		commonAction,
		foodsToCreate,
		groupNewFoods,
		initialResolutions,
		isPackageTooLarge,
		MAX_PACKAGE_LABEL,
		responseError,
		responseErrorInfo,
		setMapping,
		setResolution,
		type FoodPackageImportResult,
		type FoodPackagePreview,
		type MappingState,
		type PackageAction,
		type ResolutionState
	} from './foodPackage';

	type Props = {
		open: boolean;
		onImported?: (result: FoodPackageImportResult) => void;
	};

	let { open = $bindable(false), onImported }: Props = $props();

	const PAGE = 20;

	let file = $state<File | null>(null);
	let preview = $state<FoodPackagePreview | null>(null);
	let result = $state<FoodPackageImportResult | null>(null);
	let analyzing = $state(false);
	let importing = $state(false);
	let foodState = $state<ResolutionState>({});
	let recipeState = $state<ResolutionState>({});
	let mappings = $state<MappingState>({});
	let foodLimit = $state(PAGE);
	let recipeLimit = $state(PAGE);
	let tab = $state<'foods' | 'recipes'>('foods');
	let fileInput = $state<HTMLInputElement | null>(null);

	$effect(() => {
		if (!open) {
			file = null;
			preview = null;
			result = null;
			analyzing = false;
			importing = false;
		}
	});

	const foodConflicts = $derived(preview?.conflicts.foods ?? []);
	const recipeConflicts = $derived(preview?.conflicts.recipes ?? []);
	const conflictCount = $derived(foodConflicts.length + recipeConflicts.length);
	const newItems = $derived(preview?.newFoods.items ?? []);
	const createdItems = $derived(foodsToCreate(newItems, mappings, recipeState));
	// Mapped foods stay listed so the choice can be undone; foods no imported recipe needs drop out.
	const listedItems = $derived.by(() => {
		const created = new Set(createdItems.map((item) => item.ref));
		const groups = groupNewFoods(
			newItems.filter((item) => created.has(item.ref) || mappings[item.ref])
		);
		return [...groups.selected, ...groups.ingredients];
	});
	async function analyze(selected: File) {
		analyzing = true;
		try {
			const body = new FormData();
			body.append('file', selected);
			const response = await fetch('/api/foods/package/preview', { method: 'POST', body });
			if (!response.ok) {
				const info = await responseErrorInfo(response);
				toast.error(
					info.tooLarge
						? m.food_package_import_too_large({ size: MAX_PACKAGE_LABEL })
						: (info.message ?? m.food_package_import_failed())
				);
				file = null;
				return;
			}
			const data = (await response.json()) as FoodPackagePreview;
			preview = data;
			foodState = initialResolutions(data.conflicts.foods);
			recipeState = initialResolutions(data.conflicts.recipes);
			mappings = {};
			foodLimit = PAGE;
			recipeLimit = PAGE;
			tab =
				data.conflicts.foods.length > 0 || data.conflicts.recipes.length === 0
					? 'foods'
					: 'recipes';
		} catch (err) {
			Sentry.captureException(err);
			toast.error(m.food_package_import_failed());
			file = null;
		} finally {
			analyzing = false;
		}
	}

	async function onFileChange(event: Event) {
		const input = event.currentTarget as HTMLInputElement;
		const selected = input.files?.[0] ?? null;
		input.value = '';
		if (!selected) return;
		if (isPackageTooLarge(selected)) {
			toast.error(m.food_package_import_too_large({ size: MAX_PACKAGE_LABEL }));
			return;
		}
		file = selected;
		preview = null;
		await analyze(selected);
	}

	async function commit() {
		if (!file || !preview || importing) return;
		importing = true;
		try {
			const body = new FormData();
			body.append('file', file);
			body.append(
				'resolutions',
				new Blob([JSON.stringify(buildResolutions(preview, foodState, recipeState, mappings))], {
					type: 'application/json'
				})
			);
			const response = await fetch('/api/foods/package/import', { method: 'POST', body });
			if (response.status === 409) {
				toast.warning(m.food_package_stale());
				await analyze(file);
				return;
			}
			if (!response.ok) {
				toast.error((await responseError(response)) ?? m.food_package_import_failed());
				return;
			}
			result = (await response.json()) as FoodPackageImportResult;
			toast.success(
				m.food_package_import_success({
					foods: result.created.foods + result.replaced.foods + result.keptBoth.foods,
					recipes: result.created.recipes + result.replaced.recipes + result.keptBoth.recipes
				})
			);
			await Promise.all([foodService.refresh(), recipeService.refresh()]);
			onImported?.(result);
		} catch (err) {
			Sentry.captureException(err);
			toast.error(m.food_package_import_failed());
		} finally {
			importing = false;
		}
	}

	const conflictTabs = $derived([
		{
			id: 'foods',
			label: m.food_package_foods(),
			count: foodConflicts.length
		},
		{
			id: 'recipes',
			label: m.food_package_recipes(),
			count: recipeConflicts.length
		}
	]);

	const resultLine = (kind: 'foods' | 'recipes') =>
		result
			? m.food_package_result_line({
					created: result.created[kind],
					replaced: result.replaced[kind],
					keptBoth: result.keptBoth[kind],
					skipped: result.skipped[kind]
				})
			: '';
</script>

{#snippet applyAll(value: PackageAction | null, onChange: (action: PackageAction) => void)}
	<div class="flex flex-col gap-2 border-b border-hairline py-4">
		<p class="type-label font-medium text-ink">
			{m.food_package_apply_all()}{#if !value}<span class="font-normal text-ink-secondary">
					· {m.food_package_mixed()}</span
				>{/if}
		</p>
		<ResolutionToggle {value} {onChange} />
	</div>
{/snippet}

{#snippet footerActions()}
	{#if result}
		<Button size="lg" class="w-full" onclick={() => (open = false)}>{m.food_package_done()}</Button>
	{:else if preview && !analyzing}
		<Button size="lg" class="w-full" disabled={importing} onclick={commit}>
			{#if importing}<LoaderCircle class="animate-spin" />{/if}
			{m.food_package_import_button()}
		</Button>
	{:else}
		<Button
			size="lg"
			class="w-full"
			disabled={analyzing || importing}
			onclick={() => fileInput?.click()}
		>
			{#if analyzing}<LoaderCircle class="animate-spin" />{:else}<FileArchive />{/if}
			{m.food_package_choose_file()}
		</Button>
	{/if}
{/snippet}

<ResponsiveModal
	bind:open
	openFull
	title={m.food_package_import_title()}
	description={m.food_package_import_description()}
	footer={footerActions}
>
	<input
		bind:this={fileInput}
		type="file"
		class="sr-only"
		tabindex="-1"
		accept=".bissbilanz,.zip,application/zip,application/x-zip-compressed,.json,application/json"
		aria-label={m.food_package_choose_file()}
		disabled={analyzing || importing}
		onchange={onFileChange}
	/>
	<div class="flex flex-col gap-7 pt-2">
		{#if result}
			<section class="flex flex-col" aria-labelledby="food-package-result">
				<SectionHeader id="food-package-result" title={m.food_package_result_title()} />
				<LedgerRow label={m.food_package_foods()} density="default">
					{#snippet valueContent()}
						<span class="type-label text-right text-ink-secondary"
							><MonoText text={resultLine('foods')} /></span
						>
					{/snippet}
				</LedgerRow>
				{#if result.created.recipes + result.replaced.recipes + result.keptBoth.recipes + result.skipped.recipes > 0}
					<LedgerRow label={m.food_package_recipes()} density="default">
						{#snippet valueContent()}
							<span class="type-label text-right text-ink-secondary"
								><MonoText text={resultLine('recipes')} /></span
							>
						{/snippet}
					</LedgerRow>
				{/if}
				{#if result.issues.length > 0}
					<ul class="max-h-40 overflow-y-auto pt-3">
						{#each result.issues as issue, index (index)}
							<li class="type-label py-1 text-ink-secondary">{issue.message}</li>
						{/each}
					</ul>
				{/if}
			</section>
		{:else if analyzing}
			<p class="type-label flex items-center gap-2 text-ink-secondary" role="status">
				<LoaderCircle class="size-4 animate-spin" />
				{m.food_package_analyzing()}
			</p>
		{:else if preview}
			<section class="flex flex-col" aria-labelledby="food-package-summary">
				<SectionHeader id="food-package-summary" title={file?.name ?? m.food_package_import()} />
				<p class="type-body-dense border-b border-hairline py-2.5 text-ink">
					<MonoText
						text={m.food_package_new_counts({
							foods: preview.newFoods.count,
							recipes: preview.newRecipes.count
						})}
					/>
				</p>
				{#if preview.newFoods.ingredientOnly > 0}
					<p class="type-label border-b border-hairline py-2.5 text-ink-secondary">
						<MonoText
							text={m.food_package_ingredient_only({ count: preview.newFoods.ingredientOnly })}
						/>
					</p>
				{/if}
				<p class="type-label border-b border-hairline py-2.5 text-ink-secondary">
					{#if conflictCount > 0}
						<MonoText text={m.food_package_conflict_count({ count: conflictCount })} />
					{:else}
						{m.food_package_no_conflicts()}
					{/if}
				</p>
				{#if preview.issues.length > 0}
					<details class="type-label border-b border-hairline py-2.5 text-ink-secondary">
						<summary class="cursor-pointer font-medium text-ink">
							<MonoText text={m.food_package_issues({ count: preview.issues.length })} />
						</summary>
						<ul class="mt-1.5 flex max-h-32 flex-col gap-1 overflow-y-auto">
							{#each preview.issues as issue, index (index)}
								<li>{issue.message}</li>
							{/each}
						</ul>
					</details>
				{/if}
			</section>

			{#if listedItems.length > 0}
				<NewFoodsList
					items={listedItems}
					count={createdItems.length}
					truncated={preview.newFoods.itemsTruncated === true}
					{mappings}
					onMap={(ref, food) => (mappings = setMapping(mappings, ref, food))}
					onUnmap={(ref) => (mappings = clearMapping(mappings, ref))}
				/>
			{/if}

			{#if conflictCount > 0}
				<section class="flex flex-col" aria-labelledby="food-package-conflicts">
					<SectionHeader
						id="food-package-conflicts"
						title={m.ledger_foods_already_yours()}
						level={3}
					>
						{#snippet trailing()}
							<SectionCount value={conflictCount} />
						{/snippet}
					</SectionHeader>
					{#if foodConflicts.length > 0 && recipeConflicts.length > 0}
						<UnderlineTabs
							tabs={conflictTabs}
							value={tab}
							onChange={(value) => (tab = value as 'foods' | 'recipes')}
							label={m.ledger_foods_already_yours()}
							idPrefix="food-package"
							class="mt-2"
						/>
					{/if}
					{#if tab === 'foods' || recipeConflicts.length === 0}
						<div
							id="food-package-panel-foods"
							role={recipeConflicts.length > 0 ? 'tabpanel' : undefined}
							aria-labelledby={recipeConflicts.length > 0 ? 'food-package-tab-foods' : undefined}
						>
							{#if foodConflicts.length > 1}
								{@render applyAll(commonAction(foodConflicts, foodState), (action) => {
									foodState = applyToAll(foodConflicts, action);
								})}
							{/if}
							{#each foodConflicts.slice(0, foodLimit) as conflict (conflict.ref)}
								<FoodConflictCard
									{conflict}
									value={foodState[conflict.ref] ?? 'skip'}
									onChange={(action) => {
										foodState = setResolution(foodState, foodConflicts, conflict.ref, action);
									}}
								/>
							{/each}
							{#if foodConflicts.length > foodLimit}
								<Button variant="outline" class="mt-4 w-full" onclick={() => (foodLimit += PAGE)}>
									{m.food_package_show_more()}
								</Button>
							{/if}
						</div>
					{:else}
						<div
							id="food-package-panel-recipes"
							role={foodConflicts.length > 0 ? 'tabpanel' : undefined}
							aria-labelledby={foodConflicts.length > 0 ? 'food-package-tab-recipes' : undefined}
						>
							{#if recipeConflicts.length > 1}
								{@render applyAll(commonAction(recipeConflicts, recipeState), (action) => {
									recipeState = applyToAll(recipeConflicts, action);
								})}
							{/if}
							{#each recipeConflicts.slice(0, recipeLimit) as conflict (conflict.ref)}
								<RecipeConflictCard
									{conflict}
									value={recipeState[conflict.ref] ?? 'skip'}
									onChange={(action) => {
										recipeState = setResolution(recipeState, recipeConflicts, conflict.ref, action);
									}}
								/>
							{/each}
							{#if recipeConflicts.length > recipeLimit}
								<Button variant="outline" class="mt-4 w-full" onclick={() => (recipeLimit += PAGE)}>
									{m.food_package_show_more()}
								</Button>
							{/if}
						</div>
					{/if}
				</section>
			{/if}
		{/if}
	</div>
</ResponsiveModal>
