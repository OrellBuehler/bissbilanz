import { afterEach, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest';
import { baseLocale, overwriteGetLocale } from '$lib/paraglide/runtime';
import { buildRecap } from '$lib/recap/build';
import { cardRows } from '$lib/recap/card';
import {
	CARD_IMAGE,
	designFor,
	DESIGNS,
	drawCardImage,
	renderCard,
	storedDesign,
	storeDesign,
	type DesignKey
} from '$lib/recap/designs';
import { TONES, type Palette } from '$lib/recap/designs/kit';
import { DEFAULT_SHARE_ITEMS, SHARE_ITEMS, type ShareItem } from '$lib/recap/share';
import type { Recap } from '$lib/recap/types';
import { fullDiary } from '../helpers/recap-diary';

const recap = buildRecap(fullDiary())!;
const ALL = SHARE_ITEMS.map((item) => item.key);
const LEFT = 90 + 64;
const RIGHT = CARD_IMAGE.width - LEFT;
const palette = Object.fromEntries(TONES.map((tone) => [tone, tone])) as Palette;
const fonts = { sans: 'Sans', mono: 'Mono' };

type Text = { text: string; x: number; y: number; width: number; color: string };
type Rect = { x: number; y: number; width: number; height: number; color: string };

function fakeContext() {
	const texts: Text[] = [];
	const rects: Rect[] = [];
	const ctx = {
		font: '',
		fillStyle: '',
		measureText: (text: string) => ({
			width: text.length * Number(/(\d+(?:\.\d+)?)px/.exec(ctx.font)![1]) * 0.55
		}),
		fillText: (text: string, x: number, y: number) =>
			texts.push({ text, x, y, width: ctx.measureText(text).width, color: ctx.fillStyle }),
		fillRect: (x: number, y: number, width: number, height: number) =>
			rects.push({ x, y, width, height, color: ctx.fillStyle }),
		globalAlpha: 1,
		clearRect: vi.fn(),
		setTransform: vi.fn(),
		moveTo: vi.fn(),
		lineTo: vi.fn(),
		closePath: vi.fn(),
		save: vi.fn(),
		restore: vi.fn(),
		beginPath: vi.fn(),
		rect: vi.fn(),
		arc: vi.fn(),
		clip: vi.fn(),
		roundRect: vi.fn(),
		fill: vi.fn(),
		translate: vi.fn(),
		scale: vi.fn()
	};
	return { ctx: ctx as unknown as CanvasRenderingContext2D, texts, rects };
}

function draw(items: ShareItem[], from: Recap = recap, options = {}) {
	const { ctx, texts, rects } = fakeContext();
	const box = drawCardImage(ctx, from, items, {
		design: 'ledger',
		palette,
		fonts,
		open: false,
		background: true,
		...options
	});
	const [top, bottom] = [box.y, box.y + box.height];
	return { box, top, bottom, texts, rects, words: texts.map((t) => t.text) };
}

beforeAll(() => overwriteGetLocale(() => baseLocale));
beforeEach(() => vi.stubGlobal('Path2D', class {}));
afterEach(() => vi.unstubAllGlobals());

describe('the share image', () => {
	test('shows the chosen lines and nothing else', () => {
		const { words } = draw(['days', 'meals']);
		expect(words).toContain('2026');
		expect(words).toContain(recap.meals.toLocaleString('en'));
		const all = draw(ALL).words;
		const [sleep, weight] = [draw(['sleep']).words[2], draw(['weight']).words[2]];
		expect(all).toEqual(expect.arrayContaining([sleep, weight]));
		expect(words).not.toContain(sleep);
		expect(words).not.toContain(weight);
	});

	test('leaves the private figures out by default', () => {
		const { words } = draw(DEFAULT_SHARE_ITEMS);
		for (const item of ['sleep', 'weight', 'supplements', 'fasting'] as const)
			expect(words, item).not.toContain(draw([item]).words[2]);
	});

	test('keeps every text and rule inside the card', () => {
		for (const items of [[], ['days'], DEFAULT_SHARE_ITEMS, ALL] as ShareItem[][]) {
			const { texts, rects, top, bottom } = draw(items);
			expect(top).toBeGreaterThanOrEqual(100);
			expect(bottom).toBeLessThanOrEqual(CARD_IMAGE.height - 100 + 1);
			for (const t of texts) {
				expect(t.x, t.text).toBeGreaterThanOrEqual(LEFT);
				expect(t.x + t.width, t.text).toBeLessThanOrEqual(RIGHT + 0.01);
				expect(t.y, t.text).toBeGreaterThan(top);
				expect(t.y, t.text).toBeLessThan(bottom);
			}
			for (const r of rects.slice(1)) expect(r.y + r.height).toBeLessThan(bottom);
		}
	});

	test('cuts a long food name before it reaches the label', () => {
		const name = 'Vollkornbrot mit Sonnenblumenkernen und Kürbiskernen aus dem Holzofen';
		const long = {
			...recap,
			foods: { ...recap.foods!, items: [{ ...recap.foods!.items[0], name }] }
		};
		const { texts } = draw(['topFood'], long);
		const [label, , cut] = texts.slice(2);
		expect(cut.text).toMatch(/^Vollkornbrot.*…$/);
		expect(cut.x).toBeGreaterThanOrEqual(label.x + label.width + 31.99);
	});

	test('sets the calories apart as the total', () => {
		const { texts, rects } = draw(['calories', 'days']);
		const total = texts.find((t) => t.text === draw(['calories']).words[2])!;
		const days = texts.find((t) => t.text === draw(['days']).words[2])!;
		expect(total.y).toBeGreaterThan(days.y);
		expect([total.color, days.color]).toEqual(['ink', 'secondary']);
		expect(rects.filter((r) => r.color === 'ink' && r.height === 4)).toHaveLength(3);
	});

	test('the ground is optional and an open year says so', () => {
		const full = { x: 0, y: 0, width: 1080, height: 1920, color: 'ink' };
		expect(draw(['days']).rects).toContainEqual(full);
		expect(draw(['days'], recap, { background: false }).rects).not.toContainEqual(full);
		const closing = (open: boolean) => draw(['days'], recap, { open }).words.at(-1);
		expect(closing(true)).not.toBe(closing(false));
	});
});

describe.each(DESIGNS.map(({ key }) => key))('the %s design', (design: DesignKey) => {
	const words = (items: ShareItem[], from = recap) => draw(items, from, { design }).words.join(' ');
	const PRIVATE = {
		sleep: cardRows(recap, 'sleep')[0].figure,
		weight: cardRows(recap, 'weight')[0].figure,
		supplements: 'Supplements',
		fasting: 'Fasting'
	};

	test('shows the chosen lines and nothing else', () => {
		const all = words(ALL);
		for (const item of ALL)
			for (const row of cardRows(recap, item)) expect(all).toContain(row.label);
		const some = words(DEFAULT_SHARE_ITEMS);
		for (const [item, text] of Object.entries(PRIVATE)) {
			expect(all, item).toContain(text);
			expect(some, item).not.toContain(text);
		}
		const only = words(['meals']);
		expect(only.replaceAll(' ', '')).toContain(recap.meals.toLocaleString('en'));
		expect(only).toContain('2026');
		expect(only.replaceAll(' ', '')).not.toContain(recap.energy.calories.toLocaleString('en'));
	});

	test('keeps every text inside the image, with long names too', () => {
		const name = 'Vollkornbrot mit Sonnenblumenkernen und Kürbiskernen aus dem Holzofen';
		const long = {
			...recap,
			foods: { ...recap.foods!, items: [{ ...recap.foods!.items[0], name }] }
		};
		for (const items of [[], ['days'], ['topFood'], ['calories'], ALL] as ShareItem[][]) {
			const { box, texts, rects } = draw(items, long, { design });
			for (const t of texts) {
				expect(t.x, t.text).toBeGreaterThanOrEqual(box.x + 40);
				expect(t.x + t.width, t.text).toBeLessThanOrEqual(box.x + box.width - 40);
				expect(t.y, t.text).toBeGreaterThan(box.y + 40);
				expect(t.y, t.text).toBeLessThanOrEqual(box.y + box.height - 40);
			}
			for (const r of rects) expect(r.height, `${r.y}`).toBeGreaterThan(0);
		}
	});

	test('no two texts of a full card run into each other', () => {
		const { texts } = draw(ALL, recap, { design });
		for (const [i, a] of texts.entries())
			for (const b of texts.slice(i + 1)) {
				if (Math.abs(a.y - b.y) > 0.01 || a.text.length < 2 || b.text.length < 2) continue;
				expect(a.x + a.width <= b.x + 0.01 || b.x + b.width <= a.x + 0.01, a.text + b.text).toBe(
					true
				);
			}
	});

	test('the ground is optional and an open year says so', () => {
		const full = expect.objectContaining({ x: 0, y: 0, width: 1080, height: 1920 });
		expect(draw(['days'], recap, { design }).rects).toContainEqual(full);
		expect(draw(['days'], recap, { design, background: false }).rects).not.toContainEqual(full);
		expect(draw(['days'], recap, { design, open: true }).words).toContain('Still open');
		expect(draw(['days'], recap, { design }).words).toContain('Closed 31 December 2026');
	});
});

describe('the bands design', () => {
	test('gives every macro its own colour, smallest first', () => {
		const from = { ...recap, macros: { protein: 9e3, carbs: 70e3, fat: 25e3, fiber: 12e3 } };
		const { rects, words } = draw(['macros'], from, { design: 'bands' });
		expect(words.filter((w) => /^(Protein|Carbs|Fat|Fiber)$/.test(w))).toEqual([
			'Protein',
			'Fiber',
			'Fat',
			'Carbs'
		]);
		expect(rects.map((r) => r.color).filter((c) => c !== 'ink' && c !== 'paper')).toEqual([
			'red',
			'green',
			'gold',
			'amber'
		]);
	});
});

describe('the poster design', () => {
	test('without the total, the largest macro is the big figure', () => {
		const from = { ...recap, macros: { protein: 9e3, carbs: 70e3, fat: 25e3, fiber: 12e3 } };
		const { words } = draw(['macros'], from, { design: 'poster' });
		expect(words).toContain('Carbs · kg');
		expect(words.filter((w) => /^(Protein|Carbs|Fat|Fiber)$/.test(w))).toEqual([
			'Protein',
			'Fiber',
			'Fat'
		]);
	});
});

describe('the calendar design', () => {
	const cells = (items: ShareItem[]) =>
		draw(items, recap, { design: 'calendar' }).rects.filter((r) => r.width < 40);

	test('marks the logged days and the streak only when they are on the card', () => {
		expect(cells(['days', 'streak'])).toHaveLength(365);
		const yellow = (items: ShareItem[]) => cells(items).filter((r) => r.color === 'yellow').length;
		expect(yellow(['days', 'streak'])).toBe(recap.days.streak.days);
		expect(yellow(['days'])).toBe(0);
		expect(yellow(['streak'])).toBe(0);
	});
});

describe('the chosen design', () => {
	afterEach(() => vi.unstubAllGlobals());

	test('is remembered on the device', () => {
		const kept = new Map<string, string>();
		vi.stubGlobal('localStorage', {
			getItem: (key: string) => kept.get(key) ?? null,
			setItem: (key: string, value: string) => kept.set(key, value)
		});
		expect(storedDesign()).toBe('ledger');
		storeDesign('receipt');
		expect(storedDesign()).toBe('receipt');
	});

	test('falls back to the balance sheet', () => {
		expect(designFor('hologram')).toBe('ledger');
		const refuse = () => {
			throw new Error('denied');
		};
		vi.stubGlobal('localStorage', { getItem: refuse, setItem: refuse });
		expect(() => storeDesign('poster')).not.toThrow();
		expect(storedDesign()).toBe('ledger');
	});
});

describe('rendering onto a canvas', () => {
	const load = vi.fn(async () => []);
	const canvas = (ctx: CanvasRenderingContext2D | null) =>
		({ width: 0, height: 0, getContext: () => ctx }) as unknown as HTMLCanvasElement;

	beforeEach(() => {
		load.mockClear();
		vi.stubGlobal('document', { documentElement: {}, fonts: { load } });
		vi.stubGlobal('getComputedStyle', () => ({
			fontFamily: 'Geist',
			getPropertyValue: (name: string) => ` ${name} `
		}));
	});

	test('waits for the fonts and takes the colours from the tokens', async () => {
		const { ctx, texts, rects } = fakeContext();
		const target = canvas(ctx);
		const place = await renderCard(target, recap, ['days'], {
			design: 'ledger',
			open: false,
			background: true
		});
		expect(place!.height).toBeGreaterThan(0);
		expect([target.width, target.height]).toEqual([1080, 1920]);
		expect(load.mock.calls).toEqual([['600 84px Geist'], ['500 84px --recap-mono']]);
		expect(rects[0].color).toBe('--recap-ink');
		expect(texts[2].color).toBe('--recap-secondary');
	});

	test('draws a thumbnail at a smaller scale', async () => {
		const { ctx } = fakeContext();
		const target = canvas(ctx);
		const options = { design: 'bands', open: false, background: true, scale: 0.15 } as const;
		await renderCard(target, recap, ['days'], options);
		expect([target.width, target.height]).toEqual([162, 288]);
		expect(ctx.setTransform).toHaveBeenCalledWith(0.15, 0, 0, 0.15, 0, 0);
	});

	test('gives up without a drawing context', async () => {
		const options = { design: 'ledger', open: false, background: true } as const;
		expect(await renderCard(canvas(null), recap, ['days'], options)).toBeNull();
	});
});
