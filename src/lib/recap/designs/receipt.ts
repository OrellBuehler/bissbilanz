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

const PAPER_X = 150;
const PAPER_WIDTH = WIDTH - 2 * PAPER_X;
const PAD = 60;
const TEETH = 26;
const HEADER = 320;
const FOOTER = 330;

function bars(year: number): number[] {
	let seed = year;
	return Array.from({ length: 43 }, () => {
		seed = (seed * 1103515245 + 12345) % 2147483648;
		return 1 + (Math.floor(seed / 65536) % 3);
	});
}

export function drawReceipt(sheet: Sheet): Box {
	const { ctx, recap, lines, total, palette, fonts } = sheet;
	const totalHeight = total ? 130 : 0;
	const room = HEIGHT - 160 - HEADER - FOOTER - totalHeight;
	const rowHeight = Math.min(68, room / Math.max(1, lines.length));
	const height = HEADER + lines.length * rowHeight + totalHeight + FOOTER;
	const top = Math.round((HEIGHT - height) / 2);
	const left = PAPER_X + PAD;
	const right = PAPER_X + PAPER_WIDTH - PAD;
	const middle = WIDTH / 2;

	fillGround(sheet, palette.yellow);

	const tooth = PAPER_WIDTH / TEETH;
	ctx.fillStyle = palette.paper;
	ctx.beginPath();
	ctx.moveTo(PAPER_X, top);
	for (let i = 0; i < TEETH; i++) {
		ctx.lineTo(PAPER_X + (i + 0.5) * tooth, top + 16);
		ctx.lineTo(PAPER_X + (i + 1) * tooth, top);
	}
	for (let i = TEETH; i > 0; i--) {
		ctx.lineTo(PAPER_X + i * tooth, top + height);
		ctx.lineTo(PAPER_X + (i - 0.5) * tooth, top + height - 16);
	}
	ctx.lineTo(PAPER_X, top + height);
	ctx.closePath();
	ctx.fill();

	const mono = (weight: number) => (size: number) => `${weight} ${size}px ${fonts.mono}`;
	const center = (text: string, y: number, size: number, weight: number, color: string) => {
		const fitted = fitSize(ctx, text, right - left, size, mono(weight));
		const width = ctx.measureText(text).width;
		write(ctx, text, middle - width / 2, y, mono(weight)(fitted), color);
	};
	const dashes = (y: number) => {
		ctx.fillStyle = palette.ink;
		for (let x = left; x < right; x += 20) ctx.fillRect(x, y - 1.5, Math.min(11, right - x), 3);
	};

	drawMark(ctx, middle - 48, top + 74, 96, palette.ink);
	center(`${m.recap_name()} ${recap.year}`, top + 232, 46, 600, palette.ink);

	let y = top + HEADER;
	dashes(y - 26);
	const size = Math.min(32, rowHeight * 0.52);
	for (const line of lines) {
		const baseline = y + rowHeight / 2 + size * 0.35;
		const label = write(ctx, line.label, left, baseline, mono(400)(size), palette.ink);
		writeValue(sheet, line, right, baseline, left + label + 28, {
			size,
			color: palette.ink,
			words: mono(500)(size)
		});
		y += rowHeight;
	}
	dashes(y + 26);
	if (total) {
		const label = write(ctx, total.label, left, y + 96, mono(700)(46), palette.ink);
		writeValue(sheet, total, right, y + 96, left + label + 28, {
			size: 46,
			color: palette.ink,
			words: mono(500)(46)
		});
		y += totalHeight;
		dashes(y + 6);
	}

	const code = bars(recap.year);
	const unit = 460 / code.reduce((a, b) => a + b, 0);
	let x = middle - 230;
	ctx.fillStyle = palette.ink;
	code.forEach((width, i) => {
		if (i % 2 === 0) ctx.fillRect(x, y + 74, width * unit, 110);
		x += width * unit;
	});
	center(
		sheet.open ? m.recap_card_open() : m.recap_card_closed({ year: recap.year }),
		y + 240,
		28,
		400,
		palette.ink
	);
	return FULL;
}
