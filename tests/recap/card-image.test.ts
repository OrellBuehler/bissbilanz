import { afterEach, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest';
import { baseLocale, overwriteGetLocale } from '$lib/paraglide/runtime';
import { buildRecap } from '$lib/recap/build';
import { CARD_IMAGE, drawCardImage, renderCard } from '$lib/recap/card';
import { DEFAULT_SHARE_ITEMS, SHARE_ITEMS, type ShareItem } from '$lib/recap/share';
import type { Recap } from '$lib/recap/types';
import { fullDiary } from '../helpers/recap-diary';

const recap = buildRecap(fullDiary())!;
const ALL = SHARE_ITEMS.map((item) => item.key);
const LEFT = 90 + 64;
const RIGHT = CARD_IMAGE.width - LEFT;
const palette = { ink: 'ink', paper: 'paper', secondary: 'secondary', hairline: 'hairline' };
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
		clearRect: vi.fn(),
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
	const place = drawCardImage(ctx, from, items, {
		palette,
		fonts,
		open: false,
		background: true,
		...options
	});
	return { ...place, texts, rects, words: texts.map((t) => t.text) };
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
		const place = await renderCard(target, recap, ['days'], { open: false, background: true });
		expect(place!.bottom).toBeGreaterThan(place!.top);
		expect([target.width, target.height]).toEqual([1080, 1920]);
		expect(load.mock.calls).toEqual([['600 84px Geist'], ['500 84px --recap-mono']]);
		expect(rects[0].color).toBe('--recap-ink');
		expect(texts[2].color).toBe('--recap-secondary');
	});

	test('gives up without a drawing context', async () => {
		const options = { open: false, background: true };
		expect(await renderCard(canvas(null), recap, ['days'], options)).toBeNull();
	});
});
