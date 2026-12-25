import * as m from '$lib/paraglide/messages';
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

const PANEL_X = 110;
const PANEL_WIDTH = WIDTH - 2 * PANEL_X;
const BORDER = 8;
const PAD = 44;
const HEADER = 280;
const FOOTER = 124;

export function drawLabel(sheet: Sheet): Box {
	const { ctx, recap, lines, total, palette, fonts } = sheet;
	const totalHeight = total ? 176 : 0;
	const room = HEIGHT - 200 - HEADER - FOOTER - totalHeight;
	const rowHeight = Math.min(76, room / Math.max(1, lines.length));
	const height = HEADER + totalHeight + lines.length * rowHeight + FOOTER;
	const top = Math.round((HEIGHT - height) / 2);
	const left = PANEL_X + PAD;
	const right = PANEL_X + PANEL_WIDTH - PAD;

	fillGround(sheet, palette.green);
	ctx.fillStyle = palette.ink;
	ctx.fillRect(PANEL_X, top, PANEL_WIDTH, height);
	ctx.fillStyle = palette.paper;
	ctx.fillRect(PANEL_X + BORDER, top + BORDER, PANEL_WIDTH - 2 * BORDER, height - 2 * BORDER);

	const sans = (weight: number) => (size: number) => `${weight} ${size}px ${fonts.sans}`;
	const rule = (y: number, thickness: number) => {
		ctx.fillStyle = palette.ink;
		ctx.fillRect(left, y, right - left, thickness);
	};

	const name = m.recap_name();
	const title = fitSize(ctx, name, right - left, 160, sans(800));
	write(ctx, name, left, top + 56 + title * 0.72, sans(800)(title), palette.ink);
	write(
		ctx,
		m.recap_design_serving({ year: recap.year }),
		left,
		top + HEADER - 52,
		sans(500)(38),
		palette.ink
	);
	let y = top + HEADER - 26;
	rule(y, 26);
	y += 26;

	if (total) {
		const label = write(ctx, total.label, left, y + 118, sans(800)(56), palette.ink);
		writeValue(sheet, total, right, y + 118, left + label + 32, {
			size: 84,
			color: palette.ink,
			words: sans(700)(48)
		});
		rule(y + totalHeight - 14, 14);
		y += totalHeight;
	}
	const size = Math.min(36, rowHeight * 0.5);
	lines.forEach((line, i) => {
		if (i > 0) rule(y - 1.5, 3);
		const baseline = y + rowHeight / 2 + size * 0.35;
		const label = write(ctx, line.label, left, baseline, sans(700)(size), palette.ink);
		writeValue(sheet, line, right, baseline, left + label + 32, { size, color: palette.ink });
		y += rowHeight;
	});
	if (lines.length > 0) rule(y, 14);

	const closing = sheet.open ? m.recap_card_open() : m.recap_card_closed({ year: recap.year });
	write(ctx, closing, left, y + 78, sans(400)(30), palette.ink);
	drawMark(ctx, right - 60, y + 42, 60, palette.ink);
	return FULL;
}
