import * as m from '$lib/paraglide/messages';
import { rowText } from '../card';
import {
	drawMark,
	fillGround,
	fit,
	fitSize,
	FULL,
	HEIGHT,
	WIDTH,
	write,
	writeTight,
	type Box,
	type Sheet
} from './kit';

const PAD = 80;
const GAP = 48;

export function drawPoster(sheet: Sheet): Box {
	const { ctx, recap, lines, total, palette, fonts } = sheet;
	const left = PAD;
	const right = WIDTH - PAD;
	const sans = (weight: number) => (size: number) => `${weight} ${size}px ${fonts.sans}`;
	const mono = (size: number) => `500 ${size}px ${fonts.mono}`;
	const macros = lines.filter((line) => line.item === 'macros');
	const hero = total ?? (lines[0]?.item === 'macros' ? macros.at(-1) : lines[0]);
	const rest = lines.filter((line) => line !== hero);

	fillGround(sheet, palette.pink);
	const count = Math.ceil(rest.length / 2);
	const rowHeight = Math.min(150, 860 / Math.max(1, count));
	const grid = HEIGHT - 150 - count * rowHeight;
	const mark = Math.min(WIDTH - 2 * PAD, ((grid - 640) / 76) * 100);
	drawMark(ctx, left, 110, mark, palette.ink);

	const name = m.recap_name();
	const heading = `${name} ${recap.year}`;
	const title = fitSize(ctx, heading, right - left, 68, sans(600));
	const heroTop = grid - (hero ? 330 : 60);
	write(ctx, heading, left, heroTop, sans(600)(title), palette.ink);
	if (hero) {
		const baseline = heroTop + 40;
		ctx.fillStyle = palette.ink;
		const big = hero.figure || rowText(hero);
		const size = writeTight(ctx, big, left, baseline, right - left, 250, mono);
		const caption = [hero.label, hero.before?.replace(/,$/, ''), hero.after]
			.filter((part) => part && part !== big)
			.join(' · ');
		ctx.font = sans(500)(44);
		const shown = fit(ctx, caption, right - left);
		write(ctx, shown, left, baseline + size * 0.72 + 72, sans(500)(44), palette.ink);
	}

	const width = (right - left - GAP) / 2;
	const size = Math.min(56, rowHeight * 0.4);
	rest.forEach((line, i) => {
		const x = left + (i % 2) * (width + GAP);
		const y = grid + Math.floor(i / 2) * rowHeight;
		ctx.fillStyle = palette.ink;
		ctx.fillRect(x, y, width, 4);
		const baseline = y + size * 1.15 + 8;
		if (line.before && line.figure) {
			ctx.font = mono(size * 0.7);
			const room = width - ctx.measureText(line.figure).width - 20;
			ctx.font = sans(600)(size);
			const name = fit(ctx, line.before.replace(/,$/, ''), room);
			const taken = write(ctx, name, x, baseline, sans(600)(size), palette.ink);
			write(ctx, line.figure, x + taken + 20, baseline, mono(size * 0.7), palette.ink);
		} else {
			const font = line.figure ? mono : sans(600);
			const text = rowText(line);
			write(ctx, text, x, baseline, font(fitSize(ctx, text, width, size, font)), palette.ink);
		}
		write(
			ctx,
			line.label,
			x,
			baseline + Math.min(42, rowHeight * 0.32),
			sans(400)(Math.min(32, rowHeight * 0.26)),
			palette.ink
		);
	});

	const closing = sheet.open ? m.recap_card_open() : m.recap_card_closed({ year: recap.year });
	write(ctx, closing, left, HEIGHT - 76, sans(400)(30), palette.ink);
	return FULL;
}
