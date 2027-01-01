<script lang="ts">
	import Photo from '$lib/components/shared/Photo.svelte';
	import { liveQuery } from 'dexie';
	import { fly } from 'svelte/transition';
	import { page } from '$app/state';
	import { goto } from '$lib/i18n';
	import { browser } from '$app/env';
	import { db } from '$lib/db';
	import { useLiveQuery } from '$lib/db/live.svelte';
	import { recipeService } from '$lib/services/recipe-service.svelte';
	import { foodService } from '$lib/services/food-service.svelte';
	import { pendingIdsFor } from '$lib/stores/offline-queue';
	import { openLogFood } from '$lib/stores/log-food.svelte';
	import { Button } from '$lib/components/ui/button/index.js';
	import { Checkbox } from '$lib/components/ui/checkbox/index.js';
	import HeaderTextAction from '$lib/components/ledger/HeaderTextAction.svelte';
	import SectionHeader from '$lib/components/ledger/SectionHeader.svelte';
	import ChevronLeft from '@lucide/svelte/icons/chevron-left';
	import ChevronRight from '@lucide/svelte/icons/chevron-right';
	import * as m from '$lib/paraglide/messages';
	import { cn } from '$lib/utils';
	import { resolveSwipe } from '$lib/utils/swipe';
	import { createScreenWakeLock } from '$lib/utils/wake-lock';
	import { formatIngredientAmount } from '$lib/utils/recipe-steps';
	import { formatNumber } from '$lib/utils/number';

	const id = $derived(page.params.id ?? '');

	const detail = useLiveQuery(() => recipeService.recipeById(id));
	const recipe = $derived(detail.value?.recipe);
	const steps = $derived(detail.value?.steps ?? []);
	const ingredients = $derived(
		[...(detail.value?.ingredients ?? [])].sort((a, b) => a.sortOrder - b.sortOrder)
	);

	const foodsQuery = useLiveQuery(() => {
		const foodIds = ingredients.map((i) => i.foodId);
		return liveQuery(() => db.foods.bulkGet(foodIds));
	});
	const foodName = (foodId: string) => foodsQuery.value?.find((f) => f?.id === foodId)?.name ?? '…';

	// Pages: 0 = ingredients, 1..n = steps, n + 1 = finished.
	const lastPage = $derived(steps.length + 1);
	let pageIndex = $state(0);
	let direction = $state<1 | -1>(1);
	const checked = $state<Record<string, boolean>>({});

	const reduceMotion = browser && matchMedia('(prefers-reduced-motion: reduce)').matches;

	const step = $derived(pageIndex >= 1 && pageIndex <= steps.length ? steps[pageIndex - 1] : null);
	const title = $derived(
		pageIndex === 0
			? m.recipe_cook_ingredients()
			: step
				? m.recipe_cook_step_of({ current: pageIndex, total: steps.length })
				: m.recipe_cook_finished_title()
	);

	const goTo = (target: number) => {
		const clamped = Math.min(Math.max(target, 0), lastPage);
		if (clamped === pageIndex) return;
		direction = clamped > pageIndex ? 1 : -1;
		pageIndex = clamped;
	};
	const next = () => goTo(pageIndex + 1);
	const previous = () => goTo(pageIndex - 1);

	// Back to the recipe; the recipe list when it no longer exists.
	const close = () => goto(recipe ? `/recipes/${id}` : '/recipes');
	const logRecipe = async () => {
		await goto(`/recipes/${id}`);
		openLogFood({ recipeId: id });
	};

	let startX = 0;
	let startY = 0;
	let tracking = false;

	// Touch/pen only: `touch-action: pan-y` on the pane leaves vertical scrolling to
	// the browser, which cancels the pointer once it takes over, so only mostly
	// horizontal drags reach pointerup. Mouse users have the buttons and arrow keys.
	const onPointerDown = (e: PointerEvent) => {
		if (e.pointerType === 'mouse') return;
		tracking = true;
		startX = e.clientX;
		startY = e.clientY;
	};
	const onPointerUp = (e: PointerEvent) => {
		if (!tracking) return;
		tracking = false;
		const swipe = resolveSwipe(e.clientX - startX, e.clientY - startY);
		if (swipe === 'next') next();
		else if (swipe === 'previous') previous();
	};

	const onKeydown = (e: KeyboardEvent) => {
		const target = e.target as HTMLElement | null;
		if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA')) return;
		if (e.key === 'ArrowRight') next();
		else if (e.key === 'ArrowLeft') previous();
		else if (e.key === 'Escape') close();
	};

	// A deep link can open before the recipe was ever cached: wait for the first
	// fetch before claiming it does not exist.
	let fetched = $state(false);
	$effect(() => {
		if (!browser) return;
		fetched = false;
		// Ingredient names come from the foods mirror.
		void foodService.refresh();
		void pendingIdsFor('recipes')
			.then((pending) => (pending.has(id) ? undefined : recipeService.refreshById(id)))
			.finally(() => (fetched = true));
	});

	$effect(() => {
		if (!browser) return;
		const wakeLock = createScreenWakeLock();
		void wakeLock.acquire();
		return () => {
			void wakeLock.release();
		};
	});
</script>

<svelte:window onkeydown={onKeydown} />
<svelte:head>
	<title>{recipe?.name ?? m.recipe_start_cooking()}</title>
</svelte:head>

<!-- Cooking mode: a calm full-screen page per step, one action bar at the bottom. -->
<div class="fixed inset-0 z-[100] flex flex-col bg-ground text-ink pt-[env(safe-area-inset-top)]">
	<div class="mx-auto flex w-full max-w-3xl shrink-0 flex-col gap-4 px-6 pt-3 md:px-10 md:pt-6">
		<header class="flex min-h-11 items-start gap-3">
			<HeaderTextAction
				dismiss
				class="-ml-3 shrink-0"
				aria-label={m.recipe_cook_close()}
				onclick={close}
			>
				{m.ledger_close()}
			</HeaderTextAction>
			<div class="flex min-w-0 flex-1 flex-col gap-0.5 pt-1">
				<p class="type-eyebrow truncate text-ink-secondary">{recipe?.name ?? ''}</p>
				<h1 class="type-title text-ink" aria-live="polite">{title}</h1>
			</div>
		</header>

		{#if recipe && steps.length > 0}
			<div
				class="flex gap-1.5"
				role="progressbar"
				aria-label={m.recipe_cook_page_indicator({ current: pageIndex + 1, total: lastPage + 1 })}
				aria-valuemin={1}
				aria-valuemax={lastPage + 1}
				aria-valuenow={pageIndex + 1}
			>
				{#each { length: lastPage + 1 } as _, i (i)}
					<div
						class={cn(
							'h-1.5 flex-1 rounded-[3px] transition-colors',
							i <= pageIndex ? 'bg-ink' : 'bg-hairline'
						)}
					></div>
				{/each}
			</div>
		{/if}
	</div>

	{#if recipe && steps.length > 0}
		<!-- svelte-ignore a11y_no_static_element_interactions -->
		<main
			class="min-h-0 flex-1 touch-pan-y overflow-y-auto overscroll-contain"
			onpointerdown={onPointerDown}
			onpointerup={onPointerUp}
			onpointercancel={() => (tracking = false)}
		>
			{#key pageIndex}
				<div
					class="mx-auto flex min-h-full w-full max-w-3xl flex-col px-6 pt-6 pb-8 md:px-10"
					in:fly={{ x: reduceMotion ? 0 : direction * 48, duration: reduceMotion ? 0 : 180 }}
				>
					{#if pageIndex === 0}
						<p class="type-label pb-5 text-ink-secondary">{m.recipe_cook_ingredients_hint()}</p>
						<SectionHeader
							title={m.recipe_cook_servings({ count: formatNumber(recipe.totalServings) })}
						/>
						<ul class="flex flex-col">
							{#each ingredients as ingredient (ingredient.id)}
								<li>
									<label
										class="flex min-h-14 cursor-pointer items-center gap-4 border-b border-hairline py-2"
									>
										<Checkbox
											class="size-6"
											checked={checked[ingredient.id] ?? false}
											onCheckedChange={(v) => (checked[ingredient.id] = v === true)}
										/>
										<span
											class={cn(
												'type-body min-w-0 flex-1 break-words',
												checked[ingredient.id] ? 'text-ink-secondary line-through' : 'text-ink'
											)}
										>
											{foodName(ingredient.foodId)}
										</span>
										<span class="type-row-value-large shrink-0 text-ink-secondary">
											{formatIngredientAmount(ingredient.quantity, ingredient.servingUnit)}
										</span>
									</label>
								</li>
							{/each}
						</ul>
					{:else if step}
						<p class="type-eyebrow pb-3 text-ink-secondary">
							{m.recipe_form_step_label({ n: pageIndex })}
						</p>
						<p
							class="text-[1.5rem] leading-[1.45] font-normal tracking-[-0.01em] whitespace-pre-line text-ink sm:text-[1.75rem]"
						>
							{step.text}
						</p>
						{#if step.imageUrl}
							<Photo
								src={step.imageUrl}
								alt={m.recipe_cook_step_image({ n: pageIndex })}
								class="mt-6 max-h-[40dvh] w-full rounded-xl object-contain"
							/>
						{/if}
					{:else}
						<!-- "Done" is the bottom bar's action here; the page offers logging. -->
						<div class="flex flex-col gap-6">
							<p
								class="text-[1.5rem] leading-[1.45] font-normal tracking-[-0.01em] text-ink sm:text-[1.75rem]"
							>
								{m.recipe_cook_finished_body()}
							</p>
							<div>
								<Button size="lg" variant="outline" onclick={logRecipe}>
									{m.recipe_cook_log()}
								</Button>
							</div>
						</div>
					{/if}
				</div>
			{/key}
		</main>

		<footer
			class="shrink-0 border-t border-hairline bg-ground px-6 pt-3.5 pb-[calc(14px+env(safe-area-inset-bottom))] md:pb-6"
		>
			<div class="mx-auto flex w-full max-w-3xl gap-2.5 md:px-4">
				<Button
					variant="outline"
					size="lg"
					class="min-w-0 flex-1"
					disabled={pageIndex === 0}
					onclick={previous}
				>
					<ChevronLeft class="size-5" />
					{m.recipe_cook_back()}
				</Button>
				{#if pageIndex < lastPage}
					<Button size="lg" class="min-w-0 flex-1" onclick={next}>
						{m.recipe_cook_next()}
						<ChevronRight class="size-5" />
					</Button>
				{:else}
					<Button size="lg" class="min-w-0 flex-1" onclick={close}>
						{m.recipe_cook_done()}
					</Button>
				{/if}
			</div>
		</footer>
	{:else if detail.loading || (!recipe && !fetched)}
		<div class="flex-1"></div>
	{:else}
		<div class="mx-auto flex w-full max-w-3xl flex-1 flex-col gap-4 px-6 pt-8 md:px-10">
			<p class="type-body text-ink">
				{recipe ? m.recipe_cook_no_steps() : m.recipe_cook_not_found()}
			</p>
			<div>
				<Button variant="outline" onclick={close}>
					{recipe ? m.common_back() : m.recipe_cook_back_to_recipes()}
				</Button>
			</div>
		</div>
	{/if}
</div>
