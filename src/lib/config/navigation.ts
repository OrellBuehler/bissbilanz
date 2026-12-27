import Home from '@lucide/svelte/icons/home';
import CalendarRange from '@lucide/svelte/icons/calendar-range';
import ShoppingCart from '@lucide/svelte/icons/shopping-cart';
import Heart from '@lucide/svelte/icons/heart';
import Utensils from '@lucide/svelte/icons/utensils';
import CookingPot from '@lucide/svelte/icons/cooking-pot';
import ChefHat from '@lucide/svelte/icons/chef-hat';
import Pill from '@lucide/svelte/icons/pill';
import Timer from '@lucide/svelte/icons/timer';
import Sparkles from '@lucide/svelte/icons/sparkles';
import MessageSquare from '@lucide/svelte/icons/message-square';
import Weight from '@lucide/svelte/icons/weight';
import Moon from '@lucide/svelte/icons/moon';
import ChartBar from '@lucide/svelte/icons/chart-bar';
import Target from '@lucide/svelte/icons/target';
import Calculator from '@lucide/svelte/icons/calculator';
import Calendar from '@lucide/svelte/icons/calendar';
import Settings from '@lucide/svelte/icons/settings';
import CircleHelp from '@lucide/svelte/icons/circle-help';
import ShieldCheck from '@lucide/svelte/icons/shield-check';
import * as m from '$lib/paraglide/messages';
import type { Component } from 'svelte';

/**
 * Every destination of the app. The Ledger rail (desktop) and the More sheet
 * (phone) list them as text; the icons are only used by the command palette.
 */
export type NavItem = {
	title: () => string;
	href: string;
	icon: Component;
};

export type NavGroup = {
	label?: () => string;
	items: NavItem[];
};

export const breadcrumbLabelKeys = [
	'app',
	'home',
	'foods',
	'recipes',
	'goals',
	'history',
	'settings',
	'favorites',
	'supplements',
	'fasting',
	'weight',
	'insights',
	'sleep',
	'new',
	'maintenance',
	'mcp',
	'ai-tasks',
	'chat',
	'recipe-suggestions',
	'meal-plan',
	'shopping',
	'reminders',
	'admin',
	'users'
] as const;

export type NavOptions = { isAdmin?: boolean };

export function getNavGroups({ isAdmin = false }: NavOptions = {}): NavGroup[] {
	const groups: NavGroup[] = [
		{
			items: [
				{ title: () => m.ledger_today(), href: '/home', icon: Home },
				{ title: () => m.mealplan_nav(), href: '/meal-plan', icon: CalendarRange },
				{ title: () => m.shopping_nav(), href: '/shopping', icon: ShoppingCart },
				{ title: () => m.chat_web_nav(), href: '/chat', icon: MessageSquare },
				{ title: () => m.nav_favorites(), href: '/favorites', icon: Heart },
				{ title: () => m.nav_history(), href: '/history', icon: Calendar }
			]
		},
		{
			label: () => m.nav_group_manage(),
			items: [
				{ title: () => m.nav_foods(), href: '/foods', icon: Utensils },
				{ title: () => m.nav_recipes(), href: '/recipes', icon: CookingPot },
				{ title: () => m.nav_recipe_suggestions(), href: '/recipe-suggestions', icon: ChefHat },
				{ title: () => m.nav_supplements(), href: '/supplements', icon: Pill },
				{ title: () => m.nav_fasting(), href: '/fasting', icon: Timer },
				{ title: () => m.nav_ai_tasks(), href: '/ai-tasks', icon: Sparkles }
			]
		},
		{
			label: () => m.nav_group_analyze(),
			items: [
				{ title: () => m.nav_insights(), href: '/insights', icon: ChartBar },
				{ title: () => m.nav_goals(), href: '/goals', icon: Target },
				{ title: () => m.nav_weight(), href: '/weight', icon: Weight },
				{ title: () => m.nav_sleep(), href: '/sleep', icon: Moon },
				{ title: () => m.nav_maintenance(), href: '/maintenance', icon: Calculator }
			]
		},
		{
			items: [
				{ title: () => m.nav_help(), href: '/help', icon: CircleHelp },
				{ title: () => m.nav_settings(), href: '/settings', icon: Settings }
			]
		}
	];

	if (isAdmin) {
		groups[groups.length - 1].items.push({
			title: () => m.nav_admin(),
			href: '/admin',
			icon: ShieldCheck
		});
	}

	return groups;
}

export function getNavItems(options: NavOptions = {}): NavItem[] {
	return getNavGroups(options).flatMap((g) => g.items);
}

/** A destination in the phone tab bar. */
export type TabBarItem = {
	id: string;
	title: () => string;
	href: string;
};

/**
 * The phone tab bar, as in the Ledger mockups and the mobile apps: two items,
 * the round ink "+" (Log food), then two more; "More" opens every other
 * destination.
 */
export const TAB_BAR_LEADING: TabBarItem[] = [
	{ id: 'today', title: () => m.ledger_today(), href: '/home' },
	{ id: 'foods', title: () => m.nav_foods(), href: '/foods' }
];

export const TAB_BAR_TRAILING: TabBarItem[] = [
	{ id: 'insights', title: () => m.nav_insights(), href: '/insights' }
];

/** Whether `href` is the current destination for `pathname`. */
export function isNavActive(href: string, pathname: string): boolean {
	if (href === '/home') return pathname === '/home' || pathname === '/';
	return pathname === href || pathname.startsWith(`${href}/`);
}
