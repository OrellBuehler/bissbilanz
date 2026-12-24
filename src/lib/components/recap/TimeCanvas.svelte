<script lang="ts" module>
	export type Frame = {
		ctx: CanvasRenderingContext2D;
		w: number;
		h: number;
		tone: (name: string) => string;
		font: (size: number) => string;
	};
</script>

<script lang="ts">
	import { cn } from '$lib/utils';

	type Props = { draw: (frame: Frame) => void; class?: string };
	let { draw, class: className }: Props = $props();

	let canvas = $state<HTMLCanvasElement>();
	let w = $state(0);
	let h = $state(0);

	const tones: Record<string, string> = {};
	const tone = (name: string) => {
		return (tones[name] ??= getComputedStyle(document.documentElement)
			.getPropertyValue(`--recap-${name}`)
			.trim());
	};
	let mono = '';

	$effect(() => {
		const ctx = canvas?.getContext('2d');
		if (!canvas || !ctx || !w || !h) return;
		const ratio = Math.min(devicePixelRatio || 1, 3);
		const width = Math.round(w * ratio);
		const height = Math.round(h * ratio);
		if (canvas.width !== width || canvas.height !== height) {
			canvas.width = width;
			canvas.height = height;
		}
		mono ||= getComputedStyle(canvas).fontFamily;
		ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
		ctx.clearRect(0, 0, w, h);
		ctx.globalAlpha = 1;
		draw({ ctx, w, h, tone, font: (size) => `500 ${size}px ${mono}` });
	});
</script>

<canvas
	bind:this={canvas}
	bind:clientWidth={w}
	bind:clientHeight={h}
	class={cn('recap-canvas block font-mono', className)}
	aria-hidden="true"
></canvas>
