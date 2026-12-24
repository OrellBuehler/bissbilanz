import * as m from '$lib/paraglide/messages';
import { macrosAscending, type MacroKey } from '../macros';
import type { ShareItem } from '../share';
import {
	drawMark,
	fillGround,
	fitSize,
	FULL,
	HEIGHT,
	WIDTH,
	write,
	writeValue,
	type Box,
	type Sheet,
	type Tone
} from './kit';

type Band = [ground: Tone, text: 'ink' | 'paper'];

const PAD = 80;
const TITLE = 420;
const MACROS: Record<MacroKey, Band> = {
	protein: ['red', 'paper'],
	carbs: ['amber', 'ink'],
	fat: ['gold', 'ink'],
	fiber: ['green', 'ink']
};
const BANDS: Record<Exclude<ShareItem, 'macros'>, Band> = {
	days: ['blue', 'paper'],
	streak: ['lavender', 'ink'],
	meals: ['maroon', 'paper'],
	newFoods: ['green', 'ink'],
	topFood: ['yellow', 'ink'],
	type: ['sky', 'ink'],
	water: ['cyan', 'ink'],
	fasting: ['lime', 'ink'],
	supplements: ['pink', 'ink'],
	sleep: ['night', 'paper'],
	weight: ['paper', 'ink'],
	calories: ['orange', 'ink']
};

export function drawBands(sheet: Sheet): Box {
	const { ctx, recap, lines, total, palette, fonts } = sheet;
	const shares = lines.length + (total ? 1.7 : 0);
	const rowHeight = Math.min(190, (HEIGHT - TITLE) / Math.max(1, shares));
	const left = PAD;
	const right = WIDTH - PAD;
	let y = HEIGHT - shares * rowHeight;

	fillGround(sheet, palette.ink);
	const sans = (weight: number) => (size: number) => `${weight} ${size}px ${fonts.sans}`;
	const name = m.recap_name();
	const closing = sheet.open ? m.recap_card_open() : m.recap_card_closed({ year: recap.year });
	drawMark(ctx, right - 84, 96, 84, palette.paper);
	const title = fitSize(ctx, name, right - left, 104, sans(600));
	write(ctx, name, left, y - 200, sans(600)(title), palette.paper);
	write(ctx, String(recap.year), left, y - 98, `500 ${title}px ${fonts.mono}`, palette.paper);
	write(ctx, closing, left, y - 40, sans(400)(32), palette.paper);

	const macros = macrosAscending(recap.macros).values();
	for (const line of total ? [...lines, total] : lines) {
		const [ground, text] = line.item === 'macros' ? MACROS[macros.next().value!] : BANDS[line.item];
		const height = line === total ? rowHeight * 1.7 : rowHeight;
		const size = line === total ? Math.min(76, height * 0.46) : Math.min(56, height * 0.46);
		ctx.fillStyle = palette[ground];
		ctx.fillRect(0, y, WIDTH, height + 1);
		const baseline = y + height / 2 + size * 0.35;
		const label = write(ctx, line.label, left, baseline, sans(600)(size * 0.86), palette[text]);
		writeValue(sheet, line, right, baseline, left + label + 40, {
			size,
			color: palette[text],
			words: sans(600)(size * 0.86)
		});
		y += height;
	}
	return FULL;
}
