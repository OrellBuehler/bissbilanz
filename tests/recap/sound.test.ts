import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import type { Cue } from '$lib/recap/score';
import { RecapSound } from '$lib/recap/sound.svelte';

const param = () => ({
	value: 0,
	setValueAtTime: vi.fn(),
	linearRampToValueAtTime: vi.fn(),
	exponentialRampToValueAtTime: vi.fn(),
	setTargetAtTime: vi.fn()
});

const node = () => {
	const params: Record<string, ReturnType<typeof param>> = {};
	return new Proxy({} as Record<string, unknown>, {
		get: (kept, key: string) => {
			if (key in kept) return kept[key];
			if (key === 'connect') return (to: unknown) => to;
			if (key === 'start' || key === 'stop') return () => {};
			return (params[key] ??= param());
		}
	});
};

let allowed = false;
const contexts: FakeContext[] = [];

class FakeContext {
	state = 'suspended';
	currentTime = 10;
	sampleRate = 100;
	destination = {};
	onstatechange: (() => void) | null = null;
	starts: number[] = [];

	constructor() {
		contexts.push(this);
	}
	#become(state: string) {
		this.state = state;
		this.onstatechange?.();
		return Promise.resolve();
	}
	resume = () => (allowed ? this.#become('running') : new Promise<void>(() => {}));
	suspend = () => this.#become('suspended');
	close = () => this.#become('closed');
	createGain = node;
	createStereoPanner = node;
	createBiquadFilter = node;
	createConvolver = node;
	createDynamicsCompressor = node;
	createOscillator = () =>
		Object.assign(node(), { start: (at: number) => void this.starts.push(at) });
	createBufferSource = node;
	createBuffer = (_: number, length: number) => ({
		duration: length / this.sampleRate,
		getChannelData: () => new Float32Array(length)
	});
}

const drop = (at: number): Cue => ({ at, voice: 'drop' });

beforeEach(() => {
	allowed = false;
	contexts.length = 0;
	const stored = new Map<string, string>();
	vi.stubGlobal('localStorage', {
		getItem: (key: string) => stored.get(key) ?? null,
		setItem: (key: string, value: string) => void stored.set(key, value)
	});
	vi.stubGlobal('AudioContext', FakeContext);
});
afterEach(() => vi.unstubAllGlobals());

describe('the sound of the review', () => {
	test('waits for the first touch where the browser asks for one', () => {
		const sound = new RecapSound();
		sound.unlock();
		expect(sound.audible).toBe(false);
		sound.play([drop(0)], 0);
		expect(contexts[0].starts).toEqual([]);

		allowed = true;
		sound.unlock();
		expect(sound.audible).toBe(true);
		expect(contexts).toHaveLength(1);
	});

	test('the button of a locked sound unlocks it instead of switching it off', () => {
		const sound = new RecapSound();
		sound.unlock();
		allowed = true;
		sound.toggle();
		expect(sound.audible).toBe(true);
	});

	test('switched off it stays off, here and the next time', () => {
		allowed = true;
		const sound = new RecapSound();
		sound.unlock();
		sound.toggle();
		sound.unlock();
		expect(sound.audible).toBe(false);

		const next = new RecapSound();
		next.unlock();
		expect(next.audible).toBe(false);
		next.toggle();
		expect(next.audible).toBe(true);
		expect(new RecapSound().audible).toBe(false);
	});

	test('plays a cue as far into the frame as it lies', () => {
		allowed = true;
		const sound = new RecapSound();
		sound.unlock();
		sound.play([drop(2), drop(2.01)], 1.995);
		expect(contexts[0].starts.map((at) => at.toFixed(3))).toEqual(['10.005', '10.015']);
	});

	test('rests in the background and starts over after closing', () => {
		allowed = true;
		const sound = new RecapSound();
		sound.unlock();
		sound.rest();
		expect(sound.audible).toBe(false);
		sound.unlock();
		expect(sound.audible).toBe(true);
		sound.close();
		expect([sound.audible, contexts[0].state]).toEqual([false, 'closed']);
		sound.unlock();
		expect(sound.audible).toBe(true);
		expect(contexts).toHaveLength(2);
	});

	test('sound that fails never stops the story', () => {
		allowed = true;
		const sound = new RecapSound();
		sound.unlock();
		contexts[0].createOscillator = () => {
			throw new Error('no more nodes');
		};
		sound.play([drop(0)], 0);
		expect(sound.audible).toBe(false);
		sound.unlock();
		expect(contexts).toHaveLength(1);

		vi.stubGlobal('AudioContext', function () {
			throw new Error('no audio device');
		});
		const deaf = new RecapSound();
		deaf.unlock();
		expect(deaf.audible).toBe(false);
	});

	test('a browser without web audio or storage stays silent', () => {
		vi.stubGlobal('AudioContext', undefined);
		vi.stubGlobal('localStorage', undefined);
		const sound = new RecapSound();
		sound.toggle();
		sound.play([drop(0)], 0);
		sound.cut();
		sound.close();
		expect(sound.audible).toBe(false);
	});
});
