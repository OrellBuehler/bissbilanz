import * as m from '$lib/paraglide/messages';
import { monthInitial, monthOf } from '../format';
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
	type Sheet
} from './kit';

const PAD = 90;
const TOP = 330;
const GUTTER = 48;

export function drawCalendar(sheet: Sheet): Box {
	const { ctx, recap, items, lines, total, palette, fonts } = sheet;
	const { days, year } = recap;
	const left = PAD;
	const right = WIDTH - PAD;
	const totalHeight = total ? 116 : 0;
	const footer = 150;
	const rowHeight = Math.min(68, 800 / Math.max(1, lines.length));
	const grid = HEIGHT - TOP - 60 - lines.length * rowHeight - totalHeight - footer;
	const month = Math.min(86, grid / 12);
	const sans = (weight: number) => (size: number) => `${weight} ${size}px ${fonts.sans}`;

	fillGround(sheet, palette.blue);
	const name = m.recap_name();
	const title = fitSize(ctx, name, right - left - 120, 92, sans(600));
	write(ctx, name, left, 176, sans(600)(title), palette.paper);
	write(ctx, String(year), left, 270, `500 ${title}px ${fonts.mono}`, palette.paper);
	drawMark(ctx, right - 84, 112, 84, palette.paper);

	const initial = Math.min(26, month * 0.5);
	for (let i = 0; i < 12; i++)
		write(
			ctx,
			monthInitial(i),
			left,
			TOP + (i + 0.5) * month + initial * 0.35,
			`500 ${initial}px ${fonts.mono}`,
			palette.paper
		);
	const cell = (right - left - GUTTER) / 31;
	const { from, days: run } = days.streak;
	let column = 0;
	let current = -1;
	[...days.map].forEach((logged, day) => {
		const at = monthOf(year, day);
		column = at === current ? column + 1 : 0;
		current = at;
		const known = items.includes('days');
		const streak = known && items.includes('streak') && run > 1 && day >= from && day < from + run;
		ctx.globalAlpha = known ? (logged === '1' ? 1 : 0.18) : 0.55;
		ctx.fillStyle = streak ? palette.yellow : palette.paper;
		ctx.fillRect(
			left + GUTTER + column * cell,
			TOP + at * month + month * 0.13,
			cell * 0.74,
			month * 0.74
		);
	});
	ctx.globalAlpha = 1;

	const rule = (at: number, thickness: number, alpha: number) => {
		ctx.globalAlpha = alpha;
		ctx.fillStyle = palette.paper;
		ctx.fillRect(left, at - thickness / 2, right - left, thickness);
		ctx.globalAlpha = 1;
	};
	let y = HEIGHT - footer - totalHeight - lines.length * rowHeight;
	if (lines.length > 0 || total) rule(y, 4, 1);
	const size = Math.min(36, rowHeight * 0.52);
	lines.forEach((line, i) => {
		const baseline = y + rowHeight / 2 + size * 0.35;
		const label = write(ctx, line.label, left, baseline, sans(400)(size), palette.paper);
		writeValue(sheet, line, right, baseline, left + label + 32, { size, color: palette.paper });
		y += rowHeight;
		if (i < lines.length - 1) rule(y, 2, 0.3);
	});
	if (total) {
		if (lines.length > 0) rule(y, 4, 1);
		const label = write(ctx, total.label, left, y + 78, sans(600)(52), palette.paper);
		writeValue(sheet, total, right, y + 78, left + label + 32, {
			size: 52,
			color: palette.paper
		});
	}
	const closing = sheet.open ? m.recap_card_open() : m.recap_card_closed({ year });
	write(ctx, closing, left, HEIGHT - 84, sans(400)(30), palette.paper);
	return FULL;
}
