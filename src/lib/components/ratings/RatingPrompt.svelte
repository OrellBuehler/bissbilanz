<script lang="ts">
	import { onMount } from 'svelte';
	import { toast } from 'svelte-sonner';
	import * as Sentry from '@sentry/sveltekit';
	import X from '@lucide/svelte/icons/x';
	import SectionHeader from '$lib/components/ledger/SectionHeader.svelte';
	import StarRating from '$lib/components/ledger/StarRating.svelte';
	import { useLiveQuery } from '$lib/db/live.svelte';
	import type { DexieFood, DexieFoodEntry, DexieRecipe } from '$lib/db/types';
	import { goto } from '$lib/i18n';
	import { entryService } from '$lib/services/entry-service.svelte';
	import { foodService } from '$lib/services/food-service.svelte';
	import { recipeService } from '$lib/services/recipe-service.svelte';
	import { ratingPromptState, settleRatingPrompt } from '$lib/stores/rating-prompt.svelte';
	import { shiftDate } from '$lib/utils/dates';
	import { mealLabel } from '$lib/utils/meal-label';
	import { ratingPrompt } from '$lib/utils/rating-prompt';
	import * as m from '$lib/paraglide/messages';

	let { today }: { today: string } = $props();

	const yesterday = $derived(shiftDate(today, -1));
	const entriesQuery = useLiveQuery(
		() => entryService.entriesByDate(yesterday),
		[] as DexieFoodEntry[]
	);
	const foodsQuery = useLiveQuery(
		() => foodService.foodsByIds(entriesQuery.value.flatMap((e) => (e.foodId ? [e.foodId] : []))),
		[] as DexieFood[]
	);
	const ratedQuery = useLiveQuery(() => foodService.rated(), [] as DexieFood[]);
	const recipesQuery = useLiveQuery(() => recipeService.allRecipes(), [] as DexieRecipe[]);

	const items = $derived(
		new Map([...foodsQuery.value, ...recipesQuery.value].map((item) => [item.id, item]))
	);
	const entryId = $derived(
		ratingPrompt({
			today,
			answeredOn: ratingPromptState.answeredOn,
			asked: ratingPromptState.asked,
			hasRatings: ratedQuery.value.length > 0 || recipesQuery.value.some((r) => r.rating),
			unrated: [...items.values()].filter((item) => !item.rating).map((item) => item.id),
			yesterday: entriesQuery.value.map((e) => ({
				id: e.id,
				itemId: e.foodId ?? e.recipeId,
				kcal: (e.calories ?? 0) * e.servings
			}))
		})
	);
	const entry = $derived(entriesQuery.value.find((e) => e.id === entryId));
	const item = $derived(items.get(entry?.foodId ?? entry?.recipeId ?? ''));
	const href = $derived(entry?.recipeId ? `/recipes/${item?.id}` : `/foods/${item?.id}`);
	const detail = $derived(
		[
			item && 'brand' in item ? item.brand : null,
			m.dashboard_yesterday(),
			entry ? mealLabel(entry.mealType) : null
		]
			.filter(Boolean)
			.join(' · ')
	);

	onMount(() => {
		if (ratingPromptState.answeredOn !== today) void entryService.refresh(yesterday);
	});

	const rate = async (rating: number | null) => {
		if (!item || !entry || rating === null) return;
		const { id, name } = item;
		const target = href;
		const isRecipe = !!entry.recipeId;
		settleRatingPrompt(id, today);
		try {
			if (isRecipe) {
				const result = await recipeService.update(id, { rating });
				if (result.status === 'failed') {
					toast.error(m.detail_save_failed());
					return;
				}
			} else {
				await foodService.update(id, { rating });
			}
			toast.success(m.ledger_rating_saved({ name, count: rating }), {
				action: { label: m.ledger_rating_add_note(), onClick: () => void goto(target) }
			});
		} catch (err) {
			Sentry.captureException(err, { extra: { context: 'RatingPrompt.rate', id } });
			toast.error(m.detail_save_failed());
		}
	};
</script>

{#if item}
	<!-- Yesterday's biggest unrated meal; a star or the x ends the questions for today. -->
	<section class="flex flex-col" aria-labelledby="rating-prompt-heading">
		<SectionHeader id="rating-prompt-heading" title={m.ledger_rating_prompt_title()}>
			{#snippet trailing()}
				<button
					type="button"
					class="-mr-2.5 inline-flex h-9 w-11 items-center justify-center rounded-md text-ink-secondary hover:bg-raised hover:text-ink"
					aria-label={m.ledger_rating_prompt_dismiss({ name: item.name })}
					title={m.ledger_rating_prompt_dismiss({ name: item.name })}
					onclick={() => settleRatingPrompt(item.id, today)}
				>
					<X class="size-[18px]" />
				</button>
			{/snippet}
		</SectionHeader>
		<div class="flex flex-col gap-2 pt-3">
			<div class="flex min-w-0 flex-col gap-[3px]">
				<a {href} class="type-body truncate text-ink hover:underline">{item.name}</a>
				<p class="type-label truncate text-ink-secondary">{detail}</p>
			</div>
			<StarRating label={m.ledger_rating_prompt_title()} onChange={rate} />
		</div>
	</section>
{/if}
