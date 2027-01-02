import * as Sentry from '@sentry/sveltekit';

/**
 * Two short tones for the end of a rest or a hold. Browsers play sound only after a tap,
 * so `unlock` runs with every tap of the workout; a hidden page may stay silent.
 */
let context: AudioContext | null = null;

export function unlockSound(): void {
	try {
		context ??= new AudioContext();
		if (context.state === 'suspended') void context.resume();
	} catch (err) {
		Sentry.logger.warn('Workout sound not available', { error: String(err) });
	}
}

/** Whether a rest or a hold ended just now, with somebody looking at the clock. */
export const endedWatched = (end: number, before: number, now: number): boolean =>
	end > before && end <= now && now - end < 3000;

export function playEndSound(): void {
	navigator.vibrate?.([120, 80, 120]);
	if (!context || context.state !== 'running') return;
	for (const [delay, frequency] of [
		[0, 880],
		[0.22, 1175]
	]) {
		const start = context.currentTime + delay;
		const tone = context.createOscillator();
		const gain = context.createGain();
		tone.frequency.value = frequency;
		gain.gain.setValueAtTime(0.0001, start);
		gain.gain.exponentialRampToValueAtTime(0.3, start + 0.02);
		gain.gain.exponentialRampToValueAtTime(0.0001, start + 0.18);
		tone.connect(gain).connect(context.destination);
		tone.start(start);
		tone.stop(start + 0.2);
	}
}

export function closeSound(): void {
	void context?.close().catch((err: unknown) => {
		Sentry.logger.warn('Workout sound not closed', { error: String(err) });
	});
	context = null;
}
