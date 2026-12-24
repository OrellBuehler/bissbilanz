import type { Recap } from './types';

export const SHARE_ITEMS = [
	{ key: 'days', private: false },
	{ key: 'streak', private: false },
	{ key: 'meals', private: false },
	{ key: 'newFoods', private: false },
	{ key: 'topFood', private: false },
	{ key: 'macros', private: false },
	{ key: 'type', private: false },
	{ key: 'water', private: false },
	{ key: 'fasting', private: true },
	{ key: 'supplements', private: true },
	{ key: 'sleep', private: true },
	{ key: 'weight', private: true },
	{ key: 'calories', private: false }
] as const;

export type ShareItem = (typeof SHARE_ITEMS)[number]['key'];

export const DEFAULT_SHARE_ITEMS: ShareItem[] = SHARE_ITEMS.filter((i) => !i.private).map(
	(i) => i.key
);

const hasData: Partial<Record<ShareItem, (recap: Recap) => boolean>> = {
	newFoods: (r) => r.newFoods !== null,
	topFood: (r) => r.foods !== null,
	water: (r) => r.water !== null,
	fasting: (r) => r.fasting !== null,
	supplements: (r) => r.supplements !== null,
	sleep: (r) => r.sleep !== null,
	weight: (r) => r.weight !== null
};

export const availableShareItems = (recap: Recap): ShareItem[] =>
	SHARE_ITEMS.map((i) => i.key).filter((key) => hasData[key]?.(recap) ?? true);

export const activeShareItems = (recap: Recap, stored: readonly string[] | null): ShareItem[] =>
	availableShareItems(recap).filter((key) =>
		(stored ?? (DEFAULT_SHARE_ITEMS as readonly string[])).includes(key)
	);
