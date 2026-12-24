import * as m from '$lib/paraglide/messages';
import { bigNumber, hoursMinutes, typeName } from './format';
import { macrosAscending, type MacroKey } from './macros';
import type { ShareItem } from './share';
import type { Recap } from './types';

export type CardRow = { label: string; figure: string; before?: string; after?: string };

const kilos = (grams: number) => bigNumber(grams / 1000, grams < 20_000 ? 1 : 0);

const MACRO_LABELS: Record<MacroKey, () => string> = {
	protein: m.recap_protein,
	carbs: m.recap_carbs,
	fat: m.recap_fat,
	fiber: m.recap_fiber
};

const signed = (value: number) =>
	value === 0 ? bigNumber(0, 1) : `${value > 0 ? '+' : '−'}${bigNumber(Math.abs(value), 1)}`;

export function cardRows(recap: Recap, item: ShareItem): CardRow[] {
	switch (item) {
		case 'days':
			return [
				{
					label: m.recap_row_days(),
					figure: m.recap_row_days_value({ logged: recap.days.logged, total: recap.days.total })
				}
			];
		case 'streak':
			return [
				{
					label: m.recap_row_streak(),
					figure: m.recap_row_streak_value({ days: recap.days.streak.days })
				}
			];
		case 'meals':
			return [{ label: m.recap_row_meals(), figure: bigNumber(recap.meals) }];
		case 'newFoods':
			return recap.newFoods
				? [
						{
							label: recap.newFoods.kind === 'new' ? m.recap_row_new() : m.recap_row_different(),
							figure: bigNumber(recap.newFoods.total)
						}
					]
				: [];
		case 'topFood': {
			const top = recap.foods?.items[0];
			return top
				? [{ label: m.recap_row_top_food(), before: `${top.name},`, figure: `${top.count}×` }]
				: [];
		}
		case 'macros':
			return macrosAscending(recap.macros).map((key) => ({
				label: MACRO_LABELS[key](),
				figure: kilos(recap.macros[key]),
				after: 'kg'
			}));
		case 'type':
			return [{ label: m.recap_row_type(), before: typeName(recap.type.key), figure: '' }];
		case 'water':
			return recap.water
				? [
						{
							label: m.recap_row_water(),
							figure: bigNumber(recap.water.totalMl / 1000),
							after: 'l'
						}
					]
				: [];
		case 'fasting':
			return recap.fasting
				? [
						{
							label: m.recap_row_fasting(),
							figure: m.recap_row_fasting_value({
								hours: bigNumber(recap.fasting.hours),
								count: recap.fasting.count
							})
						}
					]
				: [];
		case 'supplements':
			return recap.supplements
				? [
						{
							label: m.recap_row_supplements(),
							figure: m.recap_row_supplements_value({ days: recap.supplements.days })
						}
					]
				: [];
		case 'sleep':
			return recap.sleep
				? [{ label: m.recap_row_sleep(), figure: hoursMinutes(recap.sleep.averageMinutes) }]
				: [];
		case 'weight':
			return recap.weight
				? [{ label: m.recap_row_weight(), figure: signed(recap.weight.changeKg), after: 'kg' }]
				: [];
		case 'calories':
			return [
				{ label: m.recap_row_calories(), figure: bigNumber(recap.energy.calories), after: 'kcal' }
			];
	}
}

export const rowText = (row: CardRow): string =>
	[row.before, row.figure, row.after].filter(Boolean).join(' ');

export function cardItemSummary(recap: Recap, item: ShareItem): { label: string; value: string } {
	const rows = cardRows(recap, item);
	if (item === 'macros')
		return {
			label: m.recap_row_macros(),
			value: rows.map((row) => row.figure).join(' · ') + ' kg'
		};
	return { label: rows[0]?.label ?? '', value: rows[0] ? rowText(rows[0]) : '' };
}

const WIDTH = 1080;
const HEIGHT = 1920;
const CARD_X = 90;
const CARD_WIDTH = WIDTH - 2 * CARD_X;
const PAD = 64;
const HEADER = 330;
const FOOTER = 130;
const MARK = 'M0 0H50.604A21 21 0 0 0 91.396 0H100V30H0ZM0 46H100V76H0Z';

type Palette = { ink: string; paper: string; secondary: string; hairline: string };
type Fonts = { sans: string; mono: string };
type Piece = { text: string; font: string };

function fit(ctx: CanvasRenderingContext2D, text: string, width: number): string {
	if (ctx.measureText(text).width <= width) return text;
	let cut = text;
	while (cut.length > 1 && ctx.measureText(`${cut.trimEnd()}…`).width > width)
		cut = cut.slice(0, -1);
	return `${cut.trimEnd()}…`;
}

export const CARD_IMAGE = { width: WIDTH, height: HEIGHT };

export function drawCardImage(
	ctx: CanvasRenderingContext2D,
	recap: Recap,
	items: ShareItem[],
	options: { palette: Palette; fonts: Fonts; open: boolean; background: boolean }
): { top: number; bottom: number } {
	const { palette, fonts } = options;
	const total = items.includes('calories') ? cardRows(recap, 'calories')[0] : null;
	const rows = items.filter((item) => item !== 'calories').flatMap((item) => cardRows(recap, item));
	const totalHeight = total ? 124 : 0;
	const room = HEIGHT - 200 - HEADER - FOOTER - totalHeight;
	const rowHeight = Math.min(80, room / Math.max(1, rows.length));
	const height = HEADER + rows.length * rowHeight + totalHeight + FOOTER;
	const top = Math.round((HEIGHT - height) / 2);
	const left = CARD_X + PAD;
	const right = CARD_X + CARD_WIDTH - PAD;

	ctx.clearRect(0, 0, WIDTH, HEIGHT);
	if (options.background) {
		ctx.fillStyle = palette.ink;
		ctx.fillRect(0, 0, WIDTH, HEIGHT);
	}

	const bite = { x: CARD_X + CARD_WIDTH * 0.74, y: top - 26, r: 116 };
	ctx.save();
	ctx.beginPath();
	ctx.rect(0, 0, WIDTH, HEIGHT);
	ctx.arc(bite.x, bite.y, bite.r, 0, Math.PI * 2);
	ctx.clip('evenodd');
	ctx.fillStyle = palette.paper;
	ctx.beginPath();
	ctx.roundRect(CARD_X, top, CARD_WIDTH, height, 16);
	ctx.fill();
	ctx.restore();

	ctx.textBaseline = 'alphabetic';
	ctx.textAlign = 'left';
	ctx.fillStyle = palette.ink;
	ctx.font = `600 84px ${fonts.sans}`;
	ctx.fillText(m.recap_name(), left, top + 144);
	ctx.font = `500 84px ${fonts.mono}`;
	ctx.fillText(String(recap.year), left, top + 238);

	const line = (y: number, color: string, thickness: number) => {
		ctx.fillStyle = color;
		ctx.fillRect(left, y - thickness / 2, right - left, thickness);
	};
	const pieces = (row: CardRow, size: number, weight: number): Piece[] => [
		...(row.before ? [{ text: row.before, font: `${weight} ${size}px ${fonts.sans}` }] : []),
		...(row.figure ? [{ text: row.figure, font: `500 ${size}px ${fonts.mono}` }] : []),
		...(row.after ? [{ text: row.after, font: `${weight} ${size}px ${fonts.sans}` }] : [])
	];
	const drawRow = (row: CardRow, baseline: number, size: number, bold: boolean) => {
		ctx.font = `${bold ? 600 : 400} ${size}px ${fonts.sans}`;
		ctx.fillStyle = bold ? palette.ink : palette.secondary;
		ctx.fillText(row.label, left, baseline);
		const labelEnd = left + ctx.measureText(row.label).width + 32;
		ctx.fillStyle = palette.ink;
		let x = right;
		const parts = pieces(row, size, 500).reverse();
		for (const [i, part] of parts.entries()) {
			ctx.font = part.font;
			const text = i === parts.length - 1 ? fit(ctx, part.text, x - labelEnd) : part.text;
			x -= ctx.measureText(text).width;
			ctx.fillText(text, x, baseline);
			x -= size * 0.28;
		}
	};

	let y = top + HEADER;
	line(y, palette.ink, 4);
	const size = Math.min(38, rowHeight * 0.5);
	for (const row of rows) {
		drawRow(row, y + rowHeight / 2 + size * 0.35, size, false);
		y += rowHeight;
		line(y, palette.hairline, 2);
	}
	if (total) {
		drawRow(total, y + 78, 52, true);
		y += 112;
		line(y, palette.ink, 4);
		line(y + 10, palette.ink, 4);
		y += 12;
	}

	ctx.font = `400 32px ${fonts.sans}`;
	ctx.fillStyle = palette.secondary;
	ctx.fillText(
		options.open ? m.recap_card_open() : m.recap_card_closed({ year: recap.year }),
		left,
		y + 78
	);
	ctx.save();
	ctx.translate(right - 60, y + 42);
	ctx.scale(0.6, 0.6);
	ctx.fillStyle = palette.ink;
	ctx.fill(new Path2D(MARK));
	ctx.restore();

	return { top, bottom: top + height };
}

export async function renderCard(
	canvas: HTMLCanvasElement,
	recap: Recap,
	items: ShareItem[],
	options: { open: boolean; background: boolean }
): Promise<{ top: number; bottom: number } | null> {
	const style = getComputedStyle(document.documentElement);
	const token = (name: string) => style.getPropertyValue(name).trim();
	const probe = getComputedStyle(canvas);
	const fonts = { sans: probe.fontFamily, mono: probe.getPropertyValue('--recap-mono').trim() };
	await Promise.all([
		document.fonts.load(`600 84px ${fonts.sans}`),
		document.fonts.load(`500 84px ${fonts.mono}`)
	]);
	const ctx = canvas.getContext('2d');
	if (!ctx) return null;
	canvas.width = WIDTH;
	canvas.height = HEIGHT;
	return drawCardImage(ctx, recap, items, {
		...options,
		fonts,
		palette: {
			ink: token('--recap-ink'),
			paper: token('--recap-paper'),
			secondary: token('--recap-secondary'),
			hairline: token('--recap-hairline')
		}
	});
}
