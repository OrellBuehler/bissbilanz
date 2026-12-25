import * as m from '$lib/paraglide/messages';
import {
	drawMark,
	fillGround,
	HEIGHT,
	WIDTH,
	write,
	writeValue,
	type Box,
	type Sheet
} from './kit';

const CARD_X = 90;
const CARD_WIDTH = WIDTH - 2 * CARD_X;
const PAD = 64;
const HEADER = 330;
const FOOTER = 130;

export function drawLedger(sheet: Sheet): Box {
	const { ctx, recap, lines, total, palette, fonts } = sheet;
	const totalHeight = total ? 124 : 0;
	const room = HEIGHT - 200 - HEADER - FOOTER - totalHeight;
	const rowHeight = Math.min(80, room / Math.max(1, lines.length));
	const height = HEADER + lines.length * rowHeight + totalHeight + FOOTER;
	const top = Math.round((HEIGHT - height) / 2);
	const left = CARD_X + PAD;
	const right = CARD_X + CARD_WIDTH - PAD;

	fillGround(sheet, palette.ink);

	ctx.save();
	ctx.beginPath();
	ctx.rect(0, 0, WIDTH, HEIGHT);
	ctx.arc(CARD_X + CARD_WIDTH * 0.74, top - 26, 116, 0, Math.PI * 2);
	ctx.clip('evenodd');
	ctx.fillStyle = palette.paper;
	ctx.beginPath();
	ctx.roundRect(CARD_X, top, CARD_WIDTH, height, 16);
	ctx.fill();
	ctx.restore();

	write(ctx, m.recap_name(), left, top + 144, `600 84px ${fonts.sans}`, palette.ink);
	write(ctx, String(recap.year), left, top + 238, `500 84px ${fonts.mono}`, palette.ink);

	const rule = (y: number, color: string, thickness: number) => {
		ctx.fillStyle = color;
		ctx.fillRect(left, y - thickness / 2, right - left, thickness);
	};

	let y = top + HEADER;
	rule(y, palette.ink, 4);
	const size = Math.min(38, rowHeight * 0.5);
	for (const line of lines) {
		const baseline = y + rowHeight / 2 + size * 0.35;
		const label = write(
			ctx,
			line.label,
			left,
			baseline,
			`400 ${size}px ${fonts.sans}`,
			palette.secondary
		);
		writeValue(sheet, line, right, baseline, left + label + 32, { size, color: palette.ink });
		y += rowHeight;
		rule(y, palette.hairline, 2);
	}
	if (total) {
		const label = write(ctx, total.label, left, y + 78, `600 52px ${fonts.sans}`, palette.ink);
		writeValue(sheet, total, right, y + 78, left + label + 32, { size: 52, color: palette.ink });
		y += 112;
		rule(y, palette.ink, 4);
		rule(y + 10, palette.ink, 4);
		y += 12;
	}

	const closing = sheet.open ? m.recap_card_open() : m.recap_card_closed({ year: recap.year });
	write(ctx, closing, left, y + 78, `400 32px ${fonts.sans}`, palette.secondary);
	drawMark(ctx, right - 60, y + 42, 60, palette.ink);

	return { x: CARD_X, y: top, width: CARD_WIDTH, height };
}
