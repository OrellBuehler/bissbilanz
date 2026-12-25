import * as Sentry from '@sentry/sveltekit';
import * as m from '$lib/paraglide/messages';
import type { ShareItem } from '../share';
import type { Recap } from '../types';
import { drawBands } from './bands';
import { drawCalendar } from './calendar';
import { HEIGHT, sheetLines, TONES, WIDTH, type Box, type Palette, type Sheet } from './kit';
import { drawLabel } from './label';
import { drawLedger } from './ledger';
import { drawPoster } from './poster';
import { drawReceipt } from './receipt';

export const CARD_IMAGE = { width: WIDTH, height: HEIGHT };

export const DESIGNS = [
	{ key: 'ledger', name: m.recap_design_ledger, draw: drawLedger },
	{ key: 'receipt', name: m.recap_design_receipt, draw: drawReceipt },
	{ key: 'label', name: m.recap_design_label, draw: drawLabel },
	{ key: 'bands', name: m.recap_design_bands, draw: drawBands },
	{ key: 'calendar', name: m.recap_design_calendar, draw: drawCalendar },
	{ key: 'poster', name: m.recap_design_poster, draw: drawPoster }
] as const satisfies readonly {
	key: string;
	name: () => string;
	draw: (sheet: Sheet) => Box;
}[];

export type DesignKey = (typeof DESIGNS)[number]['key'];

const STORAGE_KEY = 'recap-design';

export const designFor = (key: string | null): DesignKey =>
	DESIGNS.find((design) => design.key === key)?.key ?? 'ledger';

export function storedDesign(): DesignKey {
	try {
		return designFor(localStorage.getItem(STORAGE_KEY));
	} catch (err) {
		Sentry.captureException(err, { level: 'warning', extra: { context: 'recap-design.read' } });
		return 'ledger';
	}
}

export function storeDesign(key: DesignKey): void {
	try {
		localStorage.setItem(STORAGE_KEY, key);
	} catch (err) {
		Sentry.captureException(err, { level: 'warning', extra: { context: 'recap-design.persist' } });
	}
}

type DrawOptions = Pick<Sheet, 'palette' | 'fonts' | 'open' | 'background'> & {
	design: DesignKey;
};

export function drawCardImage(
	ctx: CanvasRenderingContext2D,
	recap: Recap,
	items: ShareItem[],
	{ design, ...options }: DrawOptions
): Box {
	ctx.textBaseline = 'alphabetic';
	ctx.textAlign = 'left';
	const { draw } = DESIGNS.find(({ key }) => key === design)!;
	return draw({ ctx, recap, items, ...sheetLines(recap, items), ...options });
}

export async function renderCard(
	canvas: HTMLCanvasElement,
	recap: Recap,
	items: ShareItem[],
	{
		scale = 1,
		...options
	}: { design: DesignKey; open: boolean; background: boolean; scale?: number }
): Promise<Box | null> {
	const style = getComputedStyle(document.documentElement);
	const probe = getComputedStyle(canvas);
	const fonts = { sans: probe.fontFamily, mono: probe.getPropertyValue('--recap-mono').trim() };
	await Promise.all([
		document.fonts.load(`600 84px ${fonts.sans}`),
		document.fonts.load(`500 84px ${fonts.mono}`)
	]);
	const ctx = canvas.getContext('2d');
	if (!ctx) return null;
	canvas.width = Math.round(WIDTH * scale);
	canvas.height = Math.round(HEIGHT * scale);
	ctx.setTransform(scale, 0, 0, scale, 0, 0);
	const palette = Object.fromEntries(
		TONES.map((tone) => [tone, style.getPropertyValue(`--recap-${tone}`).trim()])
	) as Palette;
	return drawCardImage(ctx, recap, items, { ...options, fonts, palette });
}
