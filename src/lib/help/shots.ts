type Box = { x: number; y: number; w: number; h: number };

export type HelpShot = {
	width: number;
	height: number;
	/** Where the things a guide points at are, as percentages of the picture. */
	spots: Record<string, Box>;
};

/**
 * The marker positions of the pictures in `static/help/`, recorded together with them by
 * `HelpGuideScreenshotTest` in the Android app. Never edit them by hand.
 */
const shots = import.meta.glob<HelpShot>('./shots/*.json', { eager: true, import: 'default' });

export function helpShot(name: string, locale: string): HelpShot {
	const shot = shots[`./shots/${name}-${locale}.json`];
	if (!shot) throw new Error(`No help screenshot ${name} in ${locale}`);
	return shot;
}

export type Marker = { ring: Box; chip: { x: number; y: number; above: boolean } };

/**
 * The ring around a spot and where its number goes: outside of the picture's edge next to a spot
 * that reaches the edge, above a spot in the middle, so a number never covers what it points at.
 */
export function marker(box: Box): Marker {
	const middle = box.y + box.h / 2;
	if (box.x < 12) return { ring: box, chip: { x: 0, y: middle, above: false } };
	if (box.x + box.w > 88) return { ring: box, chip: { x: 100, y: middle, above: false } };
	return { ring: box, chip: { x: box.x + box.w / 2, y: box.y, above: true } };
}
