<script lang="ts">
	import { page } from '$app/state';
	import ChevronLeft from '@lucide/svelte/icons/chevron-left';
	import Search from '@lucide/svelte/icons/search';
	import { deLocalizeHref } from '$lib/paraglide/runtime';
	import { commandPalette } from '$lib/stores/command-palette.svelte';
	import { getHelpGuide } from '$lib/help/guides';
	import HeaderAction from '$lib/components/ledger/HeaderAction.svelte';
	import * as m from '$lib/paraglide/messages';

	/*
	 * The title row for screens that do not render their own Ledger
	 * ScreenHeader yet. A screen with a page-level ScreenHeader (it carries
	 * data-page-header) hides this bar through the :has() rule on the element,
	 * so converting a screen needs no change here.
	 */

	const labelMap: Record<string, () => string> = {
		home: () => m.ledger_today(),
		foods: () => m.nav_foods(),
		recipes: () => m.nav_recipes(),
		'recipe-suggestions': () => m.nav_recipe_suggestions(),
		goals: () => m.nav_goals(),
		history: () => m.nav_history(),
		settings: () => m.nav_settings(),
		favorites: () => m.nav_favorites(),
		supplements: () => m.nav_supplements(),
		fasting: () => m.nav_fasting(),
		weight: () => m.nav_weight(),
		insights: () => m.nav_insights(),
		sleep: () => m.nav_sleep(),
		new: () => m.foods_new(),
		maintenance: () => m.nav_maintenance(),
		help: () => m.nav_help(),
		mcp: () => 'MCP',
		'ai-tasks': () => m.nav_ai_tasks(),
		chat: () => m.chat_web_nav(),
		reminders: () => m.nav_reminders(),
		'meal-plan': () => m.mealplan_nav(),
		shopping: () => m.shopping_nav(),
		training: () => m.training_title(),
		admin: () => m.nav_admin(),
		users: () => m.admin_users_title()
	};

	const UUID_RE = /^[0-9a-f]{8}-/i;

	const segments = $derived(deLocalizeHref(page.url.pathname).split('/').filter(Boolean));

	const title = $derived.by(() => {
		const last = segments[segments.length - 1];
		if (!last) return m.ledger_today();
		if (segments[0] === 'help' && segments.length === 2) {
			return getHelpGuide(last)?.title() ?? labelMap.help();
		}
		if (UUID_RE.test(last) || /^\d{4}-\d{2}-\d{2}$/.test(last)) {
			return labelMap[segments[0]]?.() ?? '';
		}
		return labelMap[last]?.() ?? last;
	});

	// Nested screens get a back link to their parent.
	const parentHref = $derived(segments.length > 1 ? `/${segments.slice(0, -1).join('/')}` : null);

	const goBack = (event: MouseEvent) => {
		// Prefer the real history entry (keeps scroll position and query); the
		// href is the fallback for a deep link opened in a fresh tab.
		if (history.length > 1) {
			event.preventDefault();
			history.back();
		}
	};
</script>

<header
	class="sticky top-0 z-30 bg-ground/95 backdrop-blur-sm [body:has([data-page-header])_&]:hidden"
>
	<div class="mx-auto flex h-14 w-full max-w-[1120px] items-center gap-1 px-6 md:h-16 md:px-10">
		{#if parentHref}
			<a
				href={parentHref}
				onclick={goBack}
				class="-ml-3 flex size-11 shrink-0 items-center justify-center rounded-lg text-ink hover:bg-raised"
				aria-label={m.common_back()}
			>
				<ChevronLeft class="size-[22px]" strokeWidth={2} />
			</a>
		{/if}
		<h1 class="type-title min-w-0 flex-1 truncate text-ink">{title}</h1>
		<HeaderAction
			label={m.command_open()}
			icon={Search}
			class="-mr-3 md:hidden"
			onclick={() => (commandPalette.open = true)}
		/>
	</div>
</header>
