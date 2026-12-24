import type { Cue, Voice } from './score';

type Strike = {
	ctx: BaseAudioContext;
	out: AudioNode;
	noise: AudioBuffer;
	at: number;
	hz: number;
	length: number;
};

type Shape = { peak: number; attack?: number; decay: number; delay?: number };

const SILENCE = 0.0001;
const hertz = (note: number) => 440 * 2 ** ((note - 69) / 12);

function envelope({ ctx, out, at }: Strike, { peak, attack = 0.002, decay, delay = 0 }: Shape) {
	const gain = ctx.createGain();
	const start = at + delay;
	gain.gain.setValueAtTime(SILENCE, start);
	gain.gain.linearRampToValueAtTime(peak, start + attack);
	gain.gain.exponentialRampToValueAtTime(SILENCE, start + attack + decay);
	gain.connect(out);
	return { gain, start, end: start + attack + decay };
}

function tone(
	strike: Strike,
	hz: number,
	shape: Shape,
	{ type = 'sine' as OscillatorType, to = hz, glide = 0.08 } = {}
) {
	const { gain, start, end } = envelope(strike, shape);
	const source = strike.ctx.createOscillator();
	source.type = type;
	source.frequency.setValueAtTime(hz, start);
	if (to !== hz) source.frequency.exponentialRampToValueAtTime(to, start + glide);
	source.connect(gain);
	source.start(start);
	source.stop(end);
}

function hiss(
	strike: Strike,
	hz: number,
	shape: Shape,
	{ type = 'bandpass' as BiquadFilterType, q = 1, to = hz } = {}
) {
	const { gain, start, end } = envelope(strike, shape);
	const source = strike.ctx.createBufferSource();
	const filter = strike.ctx.createBiquadFilter();
	source.buffer = strike.noise;
	source.loop = true;
	filter.type = type;
	filter.Q.value = q;
	filter.frequency.setValueAtTime(hz, start);
	if (to !== hz) filter.frequency.exponentialRampToValueAtTime(to, end);
	source.connect(filter).connect(gain);
	source.start(start, Math.random() * strike.noise.duration);
	source.stop(end);
}

const VOICES: Record<Voice, { note: number; play: (strike: Strike) => void }> = {
	tick: {
		note: 84,
		play: (s) => {
			tone(s, s.hz, { peak: 0.8, attack: 0.001, decay: 0.07 });
			hiss(s, s.hz * 2.5, { peak: 0.9, attack: 0.001, decay: 0.03 }, { q: 1.5 });
		}
	},
	pluck: {
		note: 62,
		play: (s) => {
			tone(s, s.hz, { peak: 0.5, decay: 0.55 });
			tone(s, s.hz * 3.98, { peak: 0.13, attack: 0.001, decay: 0.13 });
			tone(s, s.hz * 9.8, { peak: 0.03, attack: 0.001, decay: 0.04 });
		}
	},
	bell: {
		note: 81,
		play: (s) => {
			tone(s, s.hz, { peak: 0.26, decay: 3 });
			tone(s, s.hz * 2.003, { peak: 0.09, decay: 1.8 });
			tone(s, s.hz * 3.01, { peak: 0.05, decay: 0.9 });
			tone(s, s.hz * 5.43, { peak: 0.02, attack: 0.001, decay: 0.25 });
		}
	},
	pad: {
		note: 50,
		play: (s) => {
			const shape = { peak: 0.085, attack: 0.16, decay: s.length };
			tone(s, s.hz * 0.9975, shape, { type: 'triangle' });
			tone(s, s.hz * 1.0025, shape, { type: 'triangle' });
			tone(s, s.hz * 2, { ...shape, peak: 0.03 });
		}
	},
	thud: {
		note: 43,
		play: (s) => {
			tone(s, s.hz * 2.6, { peak: 0.7, decay: 0.26 }, { to: s.hz, glide: 0.09 });
			hiss(s, 420, { peak: 0.5, attack: 0.001, decay: 0.07 }, { type: 'lowpass' });
		}
	},
	whoosh: {
		note: 70,
		play: (s) => {
			const shape = { peak: 0.95, attack: s.length * 0.45, decay: s.length * 0.55 };
			hiss(s, s.hz, shape, { q: 0.9, to: s.hz * 3.2 });
		}
	},
	crunch: {
		note: 60,
		play: (s) => {
			[0, 0.032, 0.058, 0.097, 0.15].forEach((delay, i) =>
				hiss(
					s,
					1500 + ((i * 7) % 5) * 520,
					{ peak: 1.6 - i * 0.22, attack: 0.001, decay: 0.06, delay },
					{ q: 0.8 }
				)
			);
			tone(s, 210, { peak: 0.45, decay: 0.12 }, { to: 95 });
		}
	},
	drop: {
		note: 78,
		play: (s) => tone(s, s.hz * 0.6, { peak: 0.4, decay: 0.16 }, { to: s.hz * 1.35, glide: 0.07 })
	},
	cowbell: {
		note: 74,
		play: (s) => {
			for (const [ratio, peak, decay] of [
				[1, 0.24, 0.75],
				[1.51, 0.16, 0.55],
				[2.42, 0.1, 0.4],
				[3.17, 0.06, 0.25]
			])
				tone(s, s.hz * ratio, { peak, attack: 0.001, decay }, { type: 'triangle' });
			hiss(s, 3200, { peak: 0.12, attack: 0.001, decay: 0.025 }, { q: 2 });
		}
	},
	rattle: {
		note: 88,
		play: (s) => {
			hiss(s, s.hz * 2.6, { peak: 1.5, attack: 0.001, decay: 0.03 }, { q: 2.2 });
			hiss(s, s.hz * 3.1, { peak: 0.9, attack: 0.001, decay: 0.022, delay: 0.026 }, { q: 2.2 });
			tone(s, s.hz, { peak: 0.25, attack: 0.001, decay: 0.04 });
		}
	}
};

function noiseBuffer(ctx: BaseAudioContext, seconds: number, channels: number, fade: boolean) {
	const length = Math.round(ctx.sampleRate * seconds);
	const buffer = ctx.createBuffer(channels, length, ctx.sampleRate);
	for (let channel = 0; channel < channels; channel++) {
		const data = buffer.getChannelData(channel);
		for (let i = 0; i < length; i++)
			data[i] = (Math.random() * 2 - 1) * (fade ? (1 - i / length) ** 3.2 : 1);
	}
	return buffer;
}

export type Synth = {
	play: (cue: Cue, at: number) => void;
	cut: (at: number) => void;
};

export function createSynth(ctx: BaseAudioContext): Synth {
	const master = ctx.createGain();
	master.gain.value = 0.7;
	const limiter = ctx.createDynamicsCompressor();
	limiter.threshold.value = -12;
	limiter.knee.value = 8;
	limiter.ratio.value = 12;
	limiter.attack.value = 0.002;
	limiter.release.value = 0.18;
	master.connect(limiter).connect(ctx.destination);

	const room = ctx.createConvolver();
	room.buffer = noiseBuffer(ctx, 1.7, 2, true);
	const wet = ctx.createGain();
	wet.gain.value = 0.22;
	room.connect(wet).connect(master);

	const noise = noiseBuffer(ctx, 1.5, 1, false);

	const openBus = () => {
		const bus = ctx.createGain();
		bus.connect(master);
		bus.connect(room);
		return bus;
	};
	let bus = openBus();

	return {
		play({ voice, note, level = 1, pan = 0, length = 1 }, at) {
			const { note: usual, play } = VOICES[voice];
			const out = ctx.createGain();
			out.gain.value = level;
			const panner = ctx.createStereoPanner();
			panner.pan.value = Math.max(-1, Math.min(1, pan));
			out.connect(panner).connect(bus);
			play({ ctx, out, noise, at, hz: hertz(note ?? usual), length });
		},
		cut(at) {
			bus.gain.setTargetAtTime(0, at, 0.12);
			bus = openBus();
		}
	};
}
