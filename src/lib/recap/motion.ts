export const clamp = (value: number, low = 0, high = 1) => Math.min(high, Math.max(low, value));

export const span = (t: number, start: number, length: number) => clamp((t - start) / length);

export const easeOut = (x: number) => 1 - Math.pow(1 - clamp(x), 4);

export const easeInOut = (x: number) => {
	const p = clamp(x);
	return p < 0.5 ? 4 * p * p * p : 1 - Math.pow(-2 * p + 2, 3) / 2;
};

export const easeInOutTime = (p: number) => {
	const x = clamp(p);
	return x < 0.5 ? Math.cbrt(x / 4) : 1 - Math.cbrt(2 * (1 - x)) / 2;
};

export function enter(t: number, start: number): string {
	const p = easeOut(span(t, start, 0.8));
	return p >= 1 ? '' : `opacity:${clamp(p * 1.6)};transform:translateY(${(1 - p) * 28}px)`;
}

export function enterTitle(t: number, start: number): string {
	const p = easeOut(span(t, start, 0.8));
	return p >= 1
		? ''
		: `opacity:${clamp(p * 1.6)};transform:translateY(${(1 - p) * 28}px);clip-path:inset(-10% 0 ${(1 - p) * 100}% 0)`;
}
