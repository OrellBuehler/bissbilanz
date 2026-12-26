<script lang="ts">
	import { goto } from '$lib/i18n';
	import { page } from '$app/state';
	import { untrack } from 'svelte';
	import FoodList from '$lib/components/foods/FoodList.svelte';
	import RatedFoodList from '$lib/components/foods/RatedFoodList.svelte';
	import FoodsToolbar from '$lib/components/foods/FoodsToolbar.svelte';
	import OffSearchResults from '$lib/components/foods/OffSearchResults.svelte';
	import SwissSearchResults from '$lib/components/foods/SwissSearchResults.svelte';
	import FoodFormModal from '$lib/components/foods/FoodFormModal.svelte';
	import BulkDeleteDialogs from '$lib/components/foods/BulkDeleteDialogs.svelte';
	import MergeFoodDialog from '$lib/components/foods/MergeFoodDialog.svelte';
	import DuplicatesBanner from '$lib/components/foods/DuplicatesBanner.svelte';
	import BulkActionBar from '$lib/components/foods/BulkActionBar.svelte';
	import BulkLabelsDialog from '$lib/components/foods/BulkLabelsDialog.svelte';
	import FoodImportDialog from '$lib/components/foods/FoodImportDialog.svelte';
	import FoodPackageExportDialog from '$lib/components/food-package/FoodPackageExportDialog.svelte';
	import FoodPackageImportDialog from '$lib/components/food-package/FoodPackageImportDialog.svelte';
	import type { BulkLabelMode } from '$lib/components/foods/bulkActions';
	import type { FoodCsvFood } from '$lib/foods/csv';
	import ListPagination from '$lib/components/shared/ListPagination.svelte';
	import { Button } from '$lib/components/ui/button/index.js';
	import ScreenHeader from '$lib/components/ledger/ScreenHeader.svelte';
	import OutlinedField from '$lib/components/ledger/OutlinedField.svelte';
	import UnderlineTabs from '$lib/components/ledger/UnderlineTabs.svelte';
	import EmptyState from '$lib/components/ledger/EmptyState.svelte';
	import Search from '@lucide/svelte/icons/search';
	import type { components } from '$lib/api/generated/schema';
	import { api } from '$lib/api/client';
	import { openLogFood } from '$lib/stores/log-food.svelte';
	import { filterFoods } from '$lib/components/foods/foodFilters';
	import { cn } from '$lib/utils';

	import type { DexieFood } from '$lib/db/types';
	import { toast } from 'svelte-sonner';
	import { browser } from '$app/env';
	import * as Sentry from '@sentry/sveltekit';
	import * as m from '$lib/paraglide/messages';
	import { getLocale } from '$lib/paraglide/runtime';
	import { uploadImageFile } from '$lib/utils/image-upload';
	import { DEFAULT_VISIBLE_NUTRIENTS, pickNutrients } from '$lib/nutrients';
	import { useLiveQuery } from '$lib/db/live.svelte';
	import { foodService, type SwissFoodProduct } from '$lib/services/food-service.svelte';
	import {
		NO_OFF_ANSWER,
		OFF_SEARCH_PAUSE_MS,
		askOff,
		offSearchTerm
	} from '$lib/services/off-search';
	import { preferencesService } from '$lib/services/preferences-service.svelte';
	import { consumeQuickAction, requestQuickAction } from '$lib/stores/command-palette.svelte';
	import HintCard from '$lib/components/help/HintCard.svelte';
	import { isDismissed } from '$lib/stores/hints.svelte';

	let visibleNutrients = $state<string[]>([...DEFAULT_VISIBLE_NUTRIENTS]);
	let query = $state('');
	let showForm = $state(false);
	let formImageUrl: string | null = $state(null);
	// The create form's image can come from a scanned OFF product rather than an
	// upload, so "removed" needs its own flag: clearing `formImageUrl` alone
	// would just fall back to `offData.imageUrl`.
	let formImageCleared = $state(false);
	let uploading = $state(false);

	let offData = $state<components['schemas']['OpenFoodFactsProduct'] | null>(null);
	let offLoading = $state(false);
	let offNotFound = $state(false);
	let activeBarcode = $state('');
	let offAnswer = $state.raw(NO_OFF_ANSWER);
	let offSearchLoading = $state(false);
	let swissResults = $state<SwissFoodProduct[]>([]);
	let swissSearchLoading = $state(false);
	// A picked Swiss Food Composition Database food prefills the create form.
	let swissData = $state<SwissFoodProduct | null>(null);
	// Below this many local matches, offer the Swiss Food Composition Database
	// and Open Food Facts results to fill the gap.
	const OFF_FALLBACK_THRESHOLD = 5;
	let qualityOpen = $state(false);

	let selecting = $state(false);
	let selectedIds = $state<string[]>([]);
	let bulkBusy = $state(false);
	let bulkLabelsOpen = $state(false);
	let bulkDeleteOpen = $state(false);
	let blockedIds = $state<string[]>([]);
	let importOpen = $state(false);
	let importing = $state(false);
	let packageImportOpen = $state(false);
	let packageExportOpen = $state(false);
	let packageExportIds = $state<string[]>([]);

	let mergeOpen = $state(false);
	let mergeCandidates = $state<components['schemas']['Food'][]>([]);
	let duplicateGroups = $state<components['schemas']['FoodDuplicateGroup'][]>([]);

	const refreshDuplicates = async () => {
		try {
			const { data } = await foodService.duplicates();
			if (data) duplicateGroups = data.groups;
		} catch (err) {
			Sentry.captureException(err);
			duplicateGroups = [];
		}
	};

	const openMergeFromGroup = async (group: components['schemas']['FoodDuplicateGroup']) => {
		const found = await foodService.getFoodsByIds(group.foods.map((f) => f.id));
		const byId = new Map(found.map((f) => [f.id, f]));
		mergeCandidates = group.foods
			.map((f) => byId.get(f.id))
			.filter((f) => f !== undefined) as unknown as components['schemas']['Food'][];
		mergeOpen = true;
	};

	const onMergeCompleted = () => {
		foodService.refresh();
		refreshDuplicates();
	};

	let debouncedQuery = $state('');
	let debounceTimer: ReturnType<typeof setTimeout>;

	$effect(() => {
		const q = query;
		debounceTimer = setTimeout(() => {
			debouncedQuery = q;
		}, 300);
		return () => clearTimeout(debounceTimer);
	});

	// The list is one page of the name-ordered mirror, and a search is capped at
	// its best matches: an account can hold 100k foods and neither may load them all.
	const PER_PAGE = 50;
	let listPage = $state(1);
	const pageQuery = useLiveQuery(() => foodService.allFoodsPage(listPage, PER_PAGE), {
		foods: [] as DexieFood[],
		total: 0
	});

	// All / Recent / Favorites / Rated, as on mobile. A search covers everything
	// and replaces the tabs while it is typed; on Rated it only narrows the list.
	type Tab = 'all' | 'recent' | 'favorites' | 'rated';
	let tab = $state<Tab>('all');
	const searchTerm = $derived(tab === 'rated' ? '' : debouncedQuery);
	const searchResults = useLiveQuery(() => foodService.search(searchTerm), [] as DexieFood[]);
	const favoritesQuery = useLiveQuery(() => foodService.favorites(), [] as DexieFood[]);
	const ratedQuery = useLiveQuery(() => foodService.rated(), [] as DexieFood[]);
	let recentFoods = $state<components['schemas']['FoodRecent'][]>([]);
	let recentLoaded = $state(false);

	const loadRecent = async () => {
		try {
			const { data } = await api.GET('/api/foods/recent');
			recentFoods = data?.foods ?? [];
		} catch (err) {
			if (navigator.onLine) Sentry.captureException(err, { extra: { context: 'foods.recent' } });
		} finally {
			recentLoaded = true;
		}
	};

	$effect(() => {
		if (browser && tab === 'recent') untrack(() => void loadRecent());
	});

	const searching = $derived(tab !== 'rated' && query.trim().length > 0);
	let searchField = $state<HTMLInputElement | null>(null);
	const showHint = $derived(!isDismissed('scanning') || !isDismissed('food-database'));
	const foods = $derived(
		tab === 'rated'
			? filterFoods(ratedQuery.value, query)
			: searchTerm
				? searchResults.value
				: tab === 'recent'
					? recentFoods
					: tab === 'favorites'
						? favoritesQuery.value
						: pageQuery.value.foods
	);

	const tabs = $derived([
		{ id: 'all', label: m.ledger_foods_tab_all(), count: pageQuery.value.total || undefined },
		{ id: 'recent', label: m.add_food_tab_recent() },
		{
			id: 'favorites',
			label: m.add_food_tab_favorites(),
			count: favoritesQuery.value.length || undefined
		},
		{ id: 'rated', label: m.ledger_rating_tab(), count: ratedQuery.value.length || undefined }
	]);

	const setTab = (next: string) => {
		tab = next as Tab;
		if (selecting) selectedIds = [];
	};

	// The Recent tab is a server list, not the live mirror: drop deleted foods from it.
	const dropRecent = (ids: string[]) => {
		recentFoods = recentFoods.filter((food) => !ids.includes(food.id));
	};

	const createRecipe = () => {
		requestQuickAction({ type: 'new-recipe' });
		void goto('/recipes');
	};

	const openCreate = () => {
		resetFormState();
		showForm = true;
	};

	const sparse = $derived(foods.length < OFF_FALLBACK_THRESHOLD);

	// Online Open Food Facts fallback when the personal DB has few matches, once
	// typing has rested; until then the group counts as searching.
	let restedQuery = $state('');
	$effect(() => {
		const q = query;
		const timer = setTimeout(() => (restedQuery = q), OFF_SEARCH_PAUSE_MS);
		return () => clearTimeout(timer);
	});
	$effect(() => {
		const term = browser && sparse ? offSearchTerm(searchTerm, navigator.onLine) : null;
		offSearchLoading = term !== null;
		if (term === null) offAnswer = NO_OFF_ANSWER;
		if (term === null || restedQuery !== query || searchTerm !== query) return;
		let cancelled = false;
		void askOff(term, 'foods.offSearch').then((answer) => {
			if (cancelled) return;
			offAnswer = answer;
			offSearchLoading = false;
		});
		return () => {
			cancelled = true;
		};
	});

	// The Swiss Food Composition Database comes before Open Food Facts, for the same gap.
	$effect(() => {
		const q = searchTerm.trim();
		if (!browser || q.length < 2 || !sparse) {
			swissResults = [];
			swissSearchLoading = false;
			return;
		}
		let cancelled = false;
		swissSearchLoading = true;
		foodService
			.searchSwiss(q, getLocale())
			.then(({ data }) => {
				if (!cancelled) swissResults = data?.results ?? [];
			})
			.catch((e) => {
				if (navigator.onLine)
					Sentry.captureException(e, { extra: { context: 'foods.swissSearch' } });
				if (!cancelled) swissResults = [];
			})
			.finally(() => {
				if (!cancelled) swissSearchLoading = false;
			});
		return () => {
			cancelled = true;
		};
	});

	// A Swiss food the user already has under the same name is not offered again.
	const swissOffered = $derived.by(() => {
		const own = new Set(foods.map((food) => food.name.toLowerCase()));
		return swissResults.filter((product) => !own.has(product.name.toLowerCase()));
	});
	const offShown = $derived(
		offSearchLoading || offAnswer.unavailable || offAnswer.results.length > 0
	);
	const externalShown = $derived(swissSearchLoading || swissOffered.length > 0 || offShown);

	$effect(() => {
		if (browser) {
			foodService.refresh();
			refreshDuplicates();
		}
	});

	// eslint-disable-next-line @typescript-eslint/no-explicit-any -- FoodFormData is local to FoodForm.svelte
	const createFood = async (payload: any) => {
		const body = offData
			? {
					...payload,
					novaGroup: offData.novaGroup,
					additives: offData.additives,
					ingredientsText: offData.ingredientsText,
					imageUrl: offData.imageUrl,
					// Raw OFF categories; the server derives the food's labels from them.
					categoriesTags: offData.categoriesTags
				}
			: payload;
		try {
			const { error } = await foodService.createOnline(
				formImageCleared
					? { ...body, imageUrl: null }
					: formImageUrl
						? { ...body, imageUrl: formImageUrl }
						: body
			);
			if (error) {
				if (error.error === 'duplicate_barcode') {
					toast.error(m.detail_duplicate_barcode());
				} else {
					toast.error(m.detail_create_failed());
				}
				return;
			}
		} catch (err) {
			Sentry.captureException(err);
			toast.error(m.detail_create_failed());
			return;
		}
		resetFormState();
		foodService.refresh();
	};

	const toggleSelect = (id: string) => {
		selectedIds = selectedIds.includes(id)
			? selectedIds.filter((selected) => selected !== id)
			: [...selectedIds, id];
	};

	const exitSelection = () => {
		selecting = false;
		selectedIds = [];
	};

	const reportBulk = (result: { succeeded: number; failed: number } | null) => {
		if (!result) {
			toast.error(m.foods_bulk_failed());
			return false;
		}
		if (result.failed > 0) {
			toast.warning(m.foods_bulk_partial({ succeeded: result.succeeded, failed: result.failed }));
		} else {
			toast.success(m.foods_bulk_success({ count: result.succeeded }));
		}
		return true;
	};

	const runBulk = async (
		action: BulkLabelMode | 'favorite' | 'unfavorite' | 'delete',
		payload?: { labels?: string[]; force?: boolean }
	) => {
		if (selectedIds.length === 0) return null;
		bulkBusy = true;
		try {
			return await foodService.batch({ ids: selectedIds, action, payload });
		} finally {
			bulkBusy = false;
		}
	};

	const bulkFavorite = async (favorite: boolean) => {
		const result = await runBulk(favorite ? 'favorite' : 'unfavorite');
		if (reportBulk(result)) exitSelection();
	};

	const bulkLabels = async (mode: BulkLabelMode, labels: string[]) => {
		bulkLabelsOpen = false;
		const result = await runBulk(mode, { labels });
		if (reportBulk(result)) exitSelection();
	};

	const bulkDelete = async (force = false) => {
		bulkDeleteOpen = false;
		const result = await runBulk('delete', force ? { force: true } : undefined);
		if (!result) {
			toast.error(m.foods_bulk_failed());
			return;
		}
		// Foods still referenced by diary entries come back untouched, exactly as
		// a single delete does; deleting their entries stays an explicit choice.
		const blocked = result.results.filter((row) => row.error === 'has_entries');
		dropRecent(result.results.filter((row) => !row.error).map((row) => row.id));
		if (!force && blocked.length > 0) {
			selectedIds = blocked.map((row) => row.id);
			blockedIds = selectedIds;
			toast.success(m.foods_bulk_success({ count: result.succeeded }));
			return;
		}
		blockedIds = [];
		reportBulk(result);
		exitSelection();
		refreshDuplicates();
	};

	const importFoods = async (rows: FoodCsvFood[]) => {
		importing = true;
		try {
			const result = await foodService.importFoods(rows as never[]);
			if (!result) {
				toast.error(m.foods_import_failed());
				return;
			}
			importOpen = false;
			toast.success(m.foods_import_success({ count: result.created }));
			if (result.skipped.length > 0) {
				toast.info(m.foods_import_skipped({ count: result.skipped.length }));
			}
			foodService.refresh();
			refreshDuplicates();
		} finally {
			importing = false;
		}
	};

	const resetFormState = () => {
		showForm = false;
		formImageUrl = null;
		formImageCleared = false;
		offData = null;
		swissData = null;
		offNotFound = false;
		activeBarcode = '';
		qualityOpen = false;
		if (page.url.searchParams.has('barcode')) {
			goto('/foods', { replace: true });
		}
	};

	const handleImageUpload = async (file: File) => {
		if (uploading) return;
		uploading = true;
		try {
			// Creating: there is no row to attach to yet, so the URL rides along in
			// the create body instead of a PATCH.
			const newUrl = await uploadImageFile(file, 'food-create');
			if (newUrl) {
				formImageUrl = newUrl;
				formImageCleared = false;
			}
		} finally {
			uploading = false;
		}
	};

	const handleImageRemove = async () => {
		// Creating: nothing is attached yet, so dropping the pending URL is the
		// whole removal. The flag also suppresses the scanned OFF image, which
		// would otherwise fill straight back in.
		formImageUrl = null;
		formImageCleared = true;
	};

	const handleBarcodeScan = (barcode: string) => {
		activeBarcode = barcode;
		fetchFromOFF(barcode);
	};

	async function fetchFromOFF(code: string) {
		if (!code) return;
		offLoading = true;
		offNotFound = false;
		try {
			const { data, error } = await foodService.fetchOffProduct(code);
			if (error || !data) {
				offNotFound = true;
			} else {
				offData = data.product;
			}
		} catch (err) {
			Sentry.captureException(err, { extra: { code } });
			offNotFound = true;
		} finally {
			offLoading = false;
		}
	}

	const prefillFromOff = (product: components['schemas']['OpenFoodFactsProduct']) => {
		resetFormState();
		offData = product;
		activeBarcode = product.barcode;
		showForm = true;
	};

	// Saved only when the form is: the source stays its brand, which is how an adopted food keeps it.
	const prefillFromSwiss = (product: SwissFoodProduct) => {
		resetFormState();
		swissData = product;
		showForm = true;
	};

	// Load visible nutrients preference (once)
	$effect(() => {
		if (browser) {
			preferencesService
				.fetchRemote()
				.then(({ data }) => {
					if (data?.preferences?.visibleNutrients?.length) {
						visibleNutrients = data.preferences.visibleNutrients;
					}
				})
				.catch((err) => {
					if (!(browser && !navigator.onLine)) Sentry.captureException(err);
				});
		}
	});

	// "New food" from the command palette.
	$effect(() => {
		if (!consumeQuickAction(['new-food'])) return;
		resetFormState();
		showForm = true;
	});

	$effect(() => {
		if (browser) {
			const urlBarcode = page.url.searchParams.get('barcode');
			if (urlBarcode && !untrack(() => showForm)) {
				resetFormState();
				activeBarcode = urlBarcode;
				fetchFromOFF(urlBarcode);
				showForm = true;
			}
		}
	});

	// The create form, prefilled from a scanned Open Food Facts product. A food
	// is edited, merged, enriched and deleted on its own page.
	const formInitial = $derived(
		offData
			? {
					name: offData.name,
					brand: offData.brand ?? '',
					servingSize: offData.servingSize ?? 100,
					servingUnit: (offData.servingUnit ?? 'g') as import('$lib/units').ServingUnit,
					calories: offData.calories,
					protein: offData.protein,
					carbs: offData.carbs,
					fat: offData.fat,
					fiber: offData.fiber,
					nutriScore: offData.nutriScore,
					barcode: activeBarcode,
					isFavorite: false,
					...pickNutrients(offData)
				}
			: swissData
				? {
						name: swissData.name,
						brand: swissData.sourceName,
						servingSize: 100,
						servingUnit: 'g' as const,
						calories: swissData.calories,
						protein: swissData.protein,
						carbs: swissData.carbs,
						fat: swissData.fat,
						fiber: swissData.fiber,
						barcode: '',
						isFavorite: false,
						...pickNutrients(swissData)
					}
				: { barcode: activeBarcode }
	);
</script>

<!--
	Foods: a Ledger screen. Header with the list's tools and the accent "+",
	the outlined search, All / Recent / Favorites / Rated tabs, then picker rows that
	open the food. From lg up the tips and possible duplicates sit in a side
	column so the list keeps a readable width.
-->
<div
	class={cn(
		'flex flex-col gap-[22px]',
		selecting && 'min-h-[calc(100dvh-1.75rem)] md:min-h-[calc(100dvh-4rem)]'
	)}
>
	<ScreenHeader title={m.nav_foods()}>
		{#snippet actions()}
			<FoodsToolbar
				{selecting}
				allSelected={selectedIds.length > 0 && selectedIds.length === foods.length}
				onSelectAll={() => (selectedIds = foods.map((food) => food.id))}
				onClearSelection={() => (selectedIds = [])}
				onImportCsv={() => (importOpen = true)}
				onImportPackage={() => (packageImportOpen = true)}
				onShare={() => {
					packageExportIds = [];
					packageExportOpen = true;
				}}
				onToggleSelecting={() => (selecting ? exitSelection() : (selecting = true))}
				onCreateFood={openCreate}
				onCreateRecipe={createRecipe}
			/>
		{/snippet}
	</ScreenHeader>

	<div
		class="grid grid-cols-1 gap-[22px] lg:grid-cols-[minmax(0,1fr)_19rem] lg:grid-rows-[auto_1fr] lg:items-start lg:gap-x-14"
	>
		<OutlinedField
			class="lg:col-start-1"
			icon={Search}
			type="search"
			placeholder={m.foods_search_placeholder()}
			label={m.foods_search_placeholder()}
			bind:value={query}
			bind:ref={searchField}
		></OutlinedField>

		{#if showHint || (!searching && duplicateGroups.length > 0)}
			<aside
				class="flex flex-col gap-[22px] lg:col-start-2 lg:row-span-2 lg:row-start-1"
				aria-label={m.ledger_foods_side_column()}
			>
				{#if !isDismissed('scanning')}
					<HintCard
						id="scanning"
						title={m.hint_scanning_title()}
						text={m.hint_scanning_body()}
						href="/help/scanning"
					/>
				{:else if !isDismissed('food-database')}
					<HintCard
						id="food-database"
						title={m.hint_food_database_title()}
						text={m.hint_food_database_body()}
						href="/help/food-database"
					/>
				{/if}
				{#if !searching && duplicateGroups.length > 0}
					<DuplicatesBanner groups={duplicateGroups} onResolve={openMergeFromGroup} />
				{/if}
			</aside>
		{/if}

		<div class="flex min-w-0 flex-col lg:col-start-1">
			{#if !searching}
				<UnderlineTabs
					{tabs}
					value={tab}
					onChange={setTab}
					label={m.nav_foods()}
					idPrefix="foods"
				/>
			{/if}

			<div
				class="flex flex-col"
				role={searching ? undefined : 'tabpanel'}
				id={searching ? undefined : `foods-panel-${tab}`}
				aria-labelledby={searching ? undefined : `foods-tab-${tab}`}
			>
				{#if tab === 'rated'}
					{#if foods.length > 0}
						<RatedFoodList
							foods={foods as DexieFood[]}
							onLog={(id) => openLogFood({ foodId: id })}
							{selecting}
							{selectedIds}
							onToggleSelect={toggleSelect}
						/>
					{:else if query.trim()}
						<EmptyState title={m.ledger_rating_no_match({ query: query.trim() })}>
							{#snippet actions()}
								<Button variant="outline" size="sm" onclick={() => setTab('all')}>
									{m.ledger_rating_search_all()}
								</Button>
							{/snippet}
						</EmptyState>
					{:else}
						<EmptyState
							title={m.ledger_rating_empty_title()}
							message={m.ledger_rating_empty_message()}
						/>
					{/if}
				{:else if searchTerm && foods.length === 0}
					<EmptyState
						class={externalShown ? 'pb-2' : undefined}
						title={m.ledger_no_matches({ query: searchTerm.trim() })}
						message={externalShown ? undefined : m.foods_no_results()}
					>
						{#snippet actions()}
							<Button variant="outline" size="sm" onclick={openCreate}>
								{m.ledger_create_food()}
							</Button>
						{/snippet}
					</EmptyState>
				{:else if !searchTerm && tab === 'recent' && !recentLoaded}
					<p class="type-label py-6 text-ink-secondary">{m.add_food_loading()}</p>
				{:else}
					<FoodList
						{foods}
						onLog={(id) => openLogFood({ foodId: id })}
						{selecting}
						{selectedIds}
						onToggleSelect={toggleSelect}
					>
						{#snippet empty()}
							{#if tab === 'recent'}
								<EmptyState title={m.foods_recent_empty()} />
							{:else if tab === 'favorites'}
								<EmptyState title={m.add_food_no_favorites()} />
							{:else}
								<EmptyState title={m.foods_empty()}>
									{#snippet actions()}
										<Button variant="outline" size="sm" onclick={openCreate}>
											{m.ledger_create_food()}
										</Button>
									{/snippet}
								</EmptyState>
							{/if}
						{/snippet}
					</FoodList>
				{/if}

				{#if !searchTerm && tab === 'all'}
					<ListPagination count={pageQuery.value.total} perPage={PER_PAGE} bind:page={listPage} />
				{/if}
			</div>

			{#if searchTerm && (swissSearchLoading || swissOffered.length > 0)}
				<div class="mt-[22px]">
					<SwissSearchResults
						loading={swissSearchLoading}
						results={swissOffered}
						onPick={prefillFromSwiss}
					/>
				</div>
			{/if}
			{#if searchTerm && offShown}
				<div class="mt-[22px]">
					<OffSearchResults loading={offSearchLoading} answer={offAnswer} onPick={prefillFromOff} />
				</div>
			{/if}
		</div>
	</div>

	{#if selecting}
		<BulkActionBar
			class="mt-auto"
			count={selectedIds.length}
			busy={bulkBusy}
			onFavorite={bulkFavorite}
			onLabels={() => (bulkLabelsOpen = true)}
			onExport={() => {
				packageExportIds = [...selectedIds];
				packageExportOpen = true;
			}}
			onDelete={() => (bulkDeleteOpen = true)}
		/>
	{/if}
</div>

<BulkLabelsDialog bind:open={bulkLabelsOpen} count={selectedIds.length} onApply={bulkLabels} />

<FoodImportDialog bind:open={importOpen} {importing} onImport={importFoods} />

<FoodPackageImportDialog bind:open={packageImportOpen} onImported={() => refreshDuplicates()} />

<FoodPackageExportDialog bind:open={packageExportOpen} foodIds={packageExportIds} />

<BulkDeleteDialogs
	bind:open={bulkDeleteOpen}
	selectedCount={selectedIds.length}
	blockedCount={blockedIds.length}
	onDelete={() => bulkDelete(false)}
	onForceDelete={() => bulkDelete(true)}
	onCancelBlocked={() => {
		blockedIds = [];
		exitSelection();
	}}
/>

<FoodFormModal
	bind:open={showForm}
	bind:qualityOpen
	editingFood={null}
	{offData}
	{offLoading}
	{offNotFound}
	{activeBarcode}
	initial={formInitial}
	imageUrl={formImageCleared ? null : (formImageUrl ?? offData?.imageUrl ?? null)}
	{uploading}
	{visibleNutrients}
	onSave={createFood}
	onBarcodeScan={handleBarcodeScan}
	onImageUpload={handleImageUpload}
	onImageRemove={handleImageRemove}
/>

<MergeFoodDialog
	bind:open={mergeOpen}
	candidates={mergeCandidates}
	onClose={() => (mergeOpen = false)}
	onCompleted={onMergeCompleted}
/>
