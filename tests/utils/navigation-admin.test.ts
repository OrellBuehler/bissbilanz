import { describe, expect, test } from 'vitest';
import {
	getNavGroups,
	getNavItems,
	isNavActive,
	tabBarItems,
	TAB_BAR_LEADING,
	TAB_BAR_TRAILING
} from '$lib/config/navigation';

describe('navigation destinations', () => {
	test('every destination has a title', () => {
		for (const item of getNavItems({ isAdmin: true })) {
			expect(item.title().length).toBeGreaterThan(0);
		}
		for (const group of getNavGroups()) {
			if (group.label) expect(group.label().length).toBeGreaterThan(0);
		}
		for (const tab of [...TAB_BAR_LEADING, ...TAB_BAR_TRAILING]) {
			expect(tab.title().length).toBeGreaterThan(0);
		}
	});

	test('the tab bar shows Today and Foods before the +, Insights after it', () => {
		expect(TAB_BAR_LEADING.map((t) => t.href)).toEqual(['/home', '/foods']);
		expect(TAB_BAR_TRAILING.map((t) => t.href)).toEqual(['/insights']);
	});

	test('a destination is current on its own path and below it', () => {
		expect(isNavActive('/home', '/home')).toBe(true);
		expect(isNavActive('/home', '/')).toBe(true);
		expect(isNavActive('/home', '/history')).toBe(false);
		expect(isNavActive('/foods', '/foods/abc')).toBe(true);
		expect(isNavActive('/foods', '/foodsearch')).toBe(false);
		expect(isNavActive('/settings', '/settings')).toBe(true);
	});
});

describe('admin navigation item', () => {
	test('is hidden by default and for non-admins', () => {
		expect(getNavItems().some((item) => item.href === '/admin')).toBe(false);
		expect(getNavItems({ isAdmin: false }).some((item) => item.href === '/admin')).toBe(false);
	});

	test('is appended to the last group for admins', () => {
		const groups = getNavGroups({ isAdmin: true });
		const last = groups[groups.length - 1].items;
		expect(last.at(-1)?.href).toBe('/admin');
		expect(last.at(-1)?.title()).toBe('Admin');
		expect(getNavItems({ isAdmin: true }).filter((item) => item.href === '/admin')).toHaveLength(1);
	});

	test('does not mutate the groups returned for non-admins', () => {
		getNavGroups({ isAdmin: true });
		expect(getNavItems().some((item) => item.href === '/admin')).toBe(false);
	});
});

describe('training navigation item', () => {
	test('is there only when the user switched training on', () => {
		expect(getNavItems().some((item) => item.href === '/training')).toBe(false);
		const diary = getNavGroups({ training: true })[0].items;
		expect(diary.at(-1)?.href).toBe('/training');
		expect(diary.at(-1)?.title()).toBe('Training');
	});

	test('takes the place of one tab, or of none', () => {
		const hrefs = (replaced: string | null) => {
			const { leading, trailing } = tabBarItems(replaced);
			return [...leading, ...trailing].map((tab) => tab.href);
		};
		expect(hrefs('foods')).toEqual(['/home', '/training', '/insights']);
		expect(hrefs('insights')).toEqual(['/home', '/foods', '/training']);
		expect(hrefs('more')).toEqual(['/home', '/foods', '/insights']);
		expect(hrefs(null)).toEqual(['/home', '/foods', '/insights']);
	});
});
