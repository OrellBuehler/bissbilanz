import * as Sentry from '@sentry/sveltekit';
import { prefersReducedMotion } from 'svelte/motion';
import { browser } from '$app/env';
import type { Cue } from './score';
import { createSynth, type Synth } from './synth';

const STORAGE_KEY = 'bissbilanz_recap_sound';

const EXPECTED = ['NotAllowedError', 'InvalidStateError', 'AbortError'];

function report(error: unknown) {
	if (error instanceof DOMException && EXPECTED.includes(error.name)) return;
	Sentry.captureException(error, { level: 'warning', extra: { context: 'recap.sound' } });
}

function readChoice() {
	if (!browser) return true;
	try {
		return localStorage.getItem(STORAGE_KEY) !== 'off';
	} catch (error) {
		report(error);
		return true;
	}
}

function keepChoice(on: boolean) {
	try {
		localStorage.setItem(STORAGE_KEY, on ? 'on' : 'off');
	} catch (error) {
		report(error);
	}
}

export class RecapSound {
	#on = $state(readChoice());
	#running = $state(false);
	#ctx: AudioContext | null = null;
	#synth: Synth | null = null;
	#broken = false;

	get audible() {
		return this.#on && this.#running;
	}

	unlock() {
		if (!this.#on || this.#broken || prefersReducedMotion.current) return;
		if (typeof AudioContext === 'undefined') return;
		try {
			this.#ctx ??= this.#open();
			if (this.#ctx.state !== 'running') this.#ctx.resume().catch(report);
		} catch (error) {
			this.#giveUp(error);
		}
	}

	rest() {
		if (this.#ctx?.state === 'running') this.#ctx.suspend().catch(report);
	}

	toggle() {
		this.#on = !this.audible;
		keepChoice(this.#on);
		if (this.#on) this.unlock();
		else this.rest();
	}

	play(cues: Cue[], from: number) {
		if (!this.audible || !this.#ctx) return;
		try {
			for (const cue of cues) this.#synth?.play(cue, this.#ctx.currentTime + cue.at - from);
		} catch (error) {
			this.#giveUp(error);
		}
	}

	cut() {
		if (this.#ctx) this.#synth?.cut(this.#ctx.currentTime);
	}

	close() {
		const ctx = this.#ctx;
		this.#ctx = null;
		this.#synth = null;
		this.#running = false;
		ctx?.close().catch(report);
	}

	#open() {
		const ctx = new AudioContext();
		ctx.onstatechange = () => (this.#running = this.#ctx === ctx && ctx.state === 'running');
		this.#synth = createSynth(ctx);
		this.#running = ctx.state === 'running';
		return ctx;
	}

	#giveUp(error: unknown) {
		this.#broken = true;
		report(error);
		this.close();
	}
}

export const recapSound = new RecapSound();
