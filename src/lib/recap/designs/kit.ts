import { cardRows, type CardRow } from '../card';
import type { ShareItem } from '../share';
import type { Recap } from '../types';

export const WIDTH = 1080;
export const HEIGHT = 1920;

export const TONES = [
	'ink',
	'paper',
	'secondary',
	'hairline',
	'blue',
	'orange',
	'yellow',
	'green',
	'red',
	'maroon',
	'cyan',
	'lime',
	'pink',
	'night',
	'lavender',
	'sky',
	'amber',
	'gold'
] as const;
export type Tone = (typeof TONES)[number];
export type Palette = Record<Tone, string>;
export type Fonts = { sans: string; mono: string };
export type Box = { x: number; y: number; width: number; height: number };
export type Line = CardRow & { item: ShareItem };

export type Sheet = {
	ctx: CanvasRenderingContext2D;
	recap: Recap;
	items: ShareItem[];
	lines: Line[];
	total: Line | null;
	palette: Palette;
	fonts: Fonts;
	open: boolean;
	background: boolean;
};

export const FULL: Box = { x: 0, y: 0, width: WIDTH, height: HEIGHT };

const linesOf = (recap: Recap, item: ShareItem): Line[] =>
	cardRows(recap, item).map((row) => ({ ...row, item }));

export const sheetLines = (recap: Recap, items: ShareItem[]) => ({
	lines: items.filter((item) => item !== 'calories').flatMap((item) => linesOf(recap, item)),
	total: items.includes('calories') ? linesOf(recap, 'calories')[0] : null
});

export function fit(ctx: CanvasRenderingContext2D, text: string, width: number): string {
	if (ctx.measureText(text).width <= width) return text;
	const letters = [...text];
	const cut = () => `${letters.join('').trimEnd()}…`;
	while (letters.length > 1 && ctx.measureText(cut()).width > width) letters.pop();
	return cut();
}

export function fitSize(
	ctx: CanvasRenderingContext2D,
	text: string,
	width: number,
	size: number,
	font: (size: number) => string
): number {
	ctx.font = font(size);
	const fitted = Math.min(size, (size * width) / Math.max(1, ctx.measureText(text).width));
	ctx.font = font(fitted);
	return fitted;
}

export function write(
	ctx: CanvasRenderingContext2D,
	text: string,
	x: number,
	y: number,
	font: string,
	color: string
): number {
	ctx.font = font;
	ctx.fillStyle = color;
	ctx.fillText(text, x, y);
	return ctx.measureText(text).width;
}

const TIGHT = 0.07;
const MARK_TIGHT = 0.3;
const isMark = (letter: string) => /[,.’]/.test(letter);

export function writeTight(
	ctx: CanvasRenderingContext2D,
	text: string,
	x: number,
	y: number,
	width: number,
	size: number,
	font: (size: number) => string
): number {
	const tight = (at: number) => {
		ctx.font = font(at);
		const marks = [...text].filter(isMark).length;
		return ctx.measureText(text).width - at * (TIGHT * (text.length - 1) + MARK_TIGHT * marks);
	};
	const fitted = Math.min(size, (size * width) / Math.max(1, tight(size)));
	ctx.font = font(fitted);
	for (const letter of text) {
		const pull = isMark(letter) ? MARK_TIGHT : 0;
		ctx.fillText(letter, x - (fitted * pull) / 2, y + fitted * 0.72);
		x += ctx.measureText(letter).width - fitted * (TIGHT + pull);
	}
	return fitted;
}

type ValueStyle = { size: number; color: string; words?: string };

export function writeValue(
	{ ctx, fonts }: Pick<Sheet, 'ctx' | 'fonts'>,
	row: CardRow,
	right: number,
	baseline: number,
	limit: number,
	{ size, color, words = `500 ${size}px ${fonts.sans}` }: ValueStyle
): number {
	const parts = [
		...(row.after ? [{ text: row.after, font: words }] : []),
		...(row.figure ? [{ text: row.figure, font: `500 ${size}px ${fonts.mono}` }] : []),
		...(row.before ? [{ text: row.before, font: words }] : [])
	];
	let x = right;
	for (const [i, part] of parts.entries()) {
		ctx.font = part.font;
		const text = i === parts.length - 1 ? fit(ctx, part.text, x - limit) : part.text;
		x -= ctx.measureText(text).width;
		write(ctx, text, x, baseline, part.font, color);
		if (i < parts.length - 1) x -= size * 0.28;
	}
	return x;
}

export function fillGround({ ctx, background }: Sheet, color: string): void {
	ctx.clearRect(0, 0, WIDTH, HEIGHT);
	if (!background) return;
	ctx.fillStyle = color;
	ctx.fillRect(0, 0, WIDTH, HEIGHT);
}

const MARK = 'M0 0H50.604A21 21 0 0 0 91.396 0H100V30H0ZM0 46H100V76H0Z';

export function drawMark(
	ctx: CanvasRenderingContext2D,
	x: number,
	y: number,
	width: number,
	color: string
): void {
	ctx.save();
	ctx.translate(x, y);
	ctx.scale(width / 100, width / 100);
	ctx.fillStyle = color;
	ctx.fill(new Path2D(MARK));
	ctx.restore();
}
