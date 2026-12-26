import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';

const warn = vi.fn();
vi.mock('@sentry/sveltekit', () => ({ logger: { warn: (...args: unknown[]) => warn(...args) } }));

const param = () => ({
	value: 0,
	setValueAtTime: vi.fn(),
	exponentialRampToValueAtTime: vi.fn()
});

class FakeAudio {
	static made: FakeAudio[] = [];
	static state = 'suspended';
	state = FakeAudio.state;
	currentTime = 10;
	destination = {};
	starts: [number, number][] = [];
	close = vi.fn(async () => {});
	resume = vi.fn(async () => void (this.state = 'running'));
	constructor() {
		FakeAudio.made.push(this);
	}
	createGain = () => ({ gain: param(), connect: vi.fn() });
	createOscillator = () => {
		const frequency = param();
		return {
			frequency,
			connect: (next: unknown) => next,
			start: (at: number) => void this.starts.push([at, frequency.value]),
			stop: vi.fn()
		};
	};
}

const vibrate = vi.fn();
const sound = await import('$lib/training/rest-sound');

test('only an end that was watched counts', () => {
	expect(sound.endedWatched(1000, 900, 1100)).toBe(true);
	expect(sound.endedWatched(1000, 900, 999)).toBe(false);
	expect(sound.endedWatched(1000, 1000, 1100)).toBe(false);
	expect(sound.endedWatched(1000, 900, 60_000)).toBe(false);
});

beforeEach(() => {
	FakeAudio.made = [];
	FakeAudio.state = 'suspended';
	vi.stubGlobal('AudioContext', FakeAudio);
	vi.stubGlobal('navigator', { vibrate });
	vibrate.mockClear();
	warn.mockClear();
});

afterEach(() => {
	sound.closeSound();
	vi.unstubAllGlobals();
});

describe('the end of a rest', () => {
	test('plays two rising tones and vibrates once a tap has unlocked the sound', () => {
		sound.unlockSound();
		sound.unlockSound();
		expect(FakeAudio.made).toHaveLength(1);
		expect(FakeAudio.made[0].resume).toHaveBeenCalledTimes(1);
		sound.playEndSound();
		const [first, second] = FakeAudio.made[0].starts;
		expect(first[0]).toBe(10);
		expect(second[0]).toBeGreaterThan(first[0]);
		expect(second[1]).toBeGreaterThan(first[1]);
		expect(vibrate).toHaveBeenCalledTimes(1);
	});

	test('only vibrates without a tap, and is silent where neither is there', () => {
		sound.playEndSound();
		expect(vibrate).toHaveBeenCalledTimes(1);
		expect(FakeAudio.made).toEqual([]);
		vi.stubGlobal('navigator', {});
		expect(() => sound.playEndSound()).not.toThrow();
	});

	test('a browser without sound leaves the workout alone', () => {
		vi.stubGlobal('AudioContext', undefined);
		expect(() => sound.unlockSound()).not.toThrow();
		expect(warn).toHaveBeenCalledTimes(1);
	});

	test('closing frees the sound, the next tap makes a new one', async () => {
		sound.unlockSound();
		const [first] = FakeAudio.made;
		first.close.mockRejectedValueOnce(new Error('already closed'));
		sound.closeSound();
		await vi.waitFor(() => expect(warn).toHaveBeenCalledTimes(1));
		sound.unlockSound();
		expect(FakeAudio.made).toHaveLength(2);
	});
});
