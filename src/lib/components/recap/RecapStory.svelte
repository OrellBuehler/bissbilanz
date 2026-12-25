<script lang="ts">
	import './recap.css';
	import Pause from '@lucide/svelte/icons/pause';
	import Play from '@lucide/svelte/icons/play';
	import Volume2 from '@lucide/svelte/icons/volume-2';
	import VolumeX from '@lucide/svelte/icons/volume-x';
	import X from '@lucide/svelte/icons/x';
	import { onDestroy, onMount, untrack } from 'svelte';
	import { prefersReducedMotion } from 'svelte/motion';
	import * as m from '$lib/paraglide/messages';
	import AppMark from '$lib/components/ledger/AppMark.svelte';
	import { storedDesign, storeDesign, type DesignKey } from '$lib/recap/designs';
	import { clamp, easeInOut, span } from '$lib/recap/motion';
	import { cuesBetween, cuesFor } from '$lib/recap/score';
	import { activeShareItems, type ShareItem } from '$lib/recap/share';
	import { recapSound } from '$lib/recap/sound.svelte';
	import type { Recap } from '$lib/recap/types';
	import ShareSheet from './ShareSheet.svelte';
	import { slidesFor } from './slides';
	import type { Story } from './story';

	type Props = {
		recap: Recap;
		shareItems: string[] | null;
		unfinished: boolean;
		saveOnly?: boolean;
		explainStill?: boolean;
		onclose: () => void;
		onshare: (image: Blob, name: string) => Promise<void>;
		onshareitems: (items: ShareItem[]) => void;
	};
	let {
		recap,
		shareItems,
		unfinished,
		saveOnly = false,
		explainStill = false,
		onclose,
		onshare,
		onshareitems
	}: Props = $props();

	const WIPE_SECONDS = 0.75;
	const TAP_MS = 300;
	const TAP_SLOP = 12;

	const slides = $derived(slidesFor(recap));
	let index = $state(0);
	let t = $state(0);
	let leaving = $state<{ index: number; t: number } | null>(null);
	let paused = $state(false);
	let held = $state(false);
	let weightShown = $state(false);
	let sheetOpen = $state(false);
	let items = $state<ShareItem[]>(untrack(() => activeShareItems(recap, shareItems)));
	let savedItems = untrack(() => items.join());
	let design = $state<DesignKey>(storedDesign());

	const still = $derived(prefersReducedMotion.current);
	const slide = $derived(slides[index]);
	const cues = $derived(cuesFor(slide.id, recap, weightShown));
	const waiting = $derived(slide.id === 'weight' && !weightShown);
	const isLast = $derived(index === slides.length - 1);
	const time = $derived(still ? slide.seconds : t);
	const wipe = $derived(leaving && !still ? easeInOut(span(t, 0, WIPE_SECONDS)) : 1);

	function go(target: number, animated = true) {
		const next = clamp(target, 0, slides.length - 1);
		if (next === index && target !== 0) return;
		leaving = animated && !still ? { index, t: time } : null;
		index = next;
		t = 0;
		recapSound.cut();
	}

	function choose(next: DesignKey) {
		design = next;
		storeDesign(next);
	}

	const story: Story = {
		get open() {
			return unfinished;
		},
		get motionOff() {
			return explainStill && still;
		},
		get items() {
			return items;
		},
		get design() {
			return design;
		},
		choose,
		get weightShown() {
			return weightShown;
		},
		showWeight: () => {
			weightShown = true;
			paused = false;
			leaving = null;
			t = 0;
		},
		next: () => go(index + 1),
		restart: () => {
			weightShown = false;
			paused = false;
			go(0);
		},
		share: () => (sheetOpen = true)
	};

	$effect(() => {
		if (!still) untrack(() => recapSound.unlock());
	});

	onMount(() => {
		let frame = 0;
		let last = performance.now();
		const tick = (now: number) => {
			const elapsed = Math.min(0.05, (now - last) / 1000);
			last = now;
			if (!paused && !held && !sheetOpen && !still) {
				const from = t;
				t += elapsed;
				recapSound.play(cuesBetween(cues, from, t), from);
				if (leaving && t >= WIPE_SECONDS) leaving = null;
				if (t >= slide.seconds && !waiting && !isLast) go(index + 1);
			}
			frame = requestAnimationFrame(tick);
		};
		frame = requestAnimationFrame(tick);
		return () => cancelAnimationFrame(frame);
	});

	function saveItems() {
		const chosen = items.join();
		if (chosen === savedItems) return;
		savedItems = chosen;
		onshareitems($state.snapshot(items));
	}

	$effect(() => {
		if (!sheetOpen) untrack(saveItems);
	});
	onDestroy(saveItems);
	onDestroy(() => recapSound.close());

	function shareCard(image: Blob, name: string) {
		saveItems();
		return onshare(image, name);
	}

	let stage = $state<HTMLElement>();
	let press: { x: number; y: number; at: number } | null = null;

	function onpointerdown(event: PointerEvent) {
		if ((event.target as Element).closest('button')) return;
		press = { x: event.clientX, y: event.clientY, at: performance.now() };
		held = true;
	}
	function unlockSound(event: Event) {
		if (!(event.target as Element | null)?.closest?.('[data-recap-sound]')) recapSound.unlock();
	}
	function onvisibilitychange() {
		if (document.hidden) recapSound.rest();
		else recapSound.unlock();
	}
	function onpointerup(event: PointerEvent) {
		unlockSound(event);
		held = false;
		const from = press;
		press = null;
		if (!from || !stage || performance.now() - from.at > TAP_MS) return;
		if (Math.hypot(event.clientX - from.x, event.clientY - from.y) > TAP_SLOP) return;
		const box = stage.getBoundingClientRect();
		go((from.x - box.left) / box.width < 0.32 ? index - 1 : index + 1);
	}
	function onpointercancel() {
		held = false;
		press = null;
	}
	function onkeydown(event: KeyboardEvent) {
		unlockSound(event);
		if (sheetOpen || event.metaKey || event.ctrlKey || event.altKey) return;
		if (event.key === 'ArrowRight') go(index + 1);
		else if (event.key === 'ArrowLeft') go(index - 1);
		else if (event.key === 'Escape') onclose();
		else if (event.key === ' ' && !(event.target as Element | null)?.closest?.('button')) {
			event.preventDefault();
			paused = !paused;
		}
	}
</script>

<svelte:window {onpointerup} {onpointercancel} {onkeydown} onclick={unlockSound} />
<svelte:document {onvisibilitychange} />

<div class="fixed inset-0 z-45 flex justify-center bg-recap-ink md:items-center">
	<section
		bind:this={stage}
		class="recap-stage relative size-full overflow-hidden md:h-[min(100dvh-3rem,56rem)] md:w-auto md:max-w-full md:aspect-[9/17] md:rounded-xl md:ring-1 md:ring-recap-paper/15"
		aria-label={m.recap_story_label({ year: recap.year })}
		data-slide={slide.id}
		{onpointerdown}
		oncontextmenu={(event) => event.preventDefault()}
		role="group"
	>
		{#if leaving}
			{@const Previous = slides[leaving.index].component}
			<div class="recap-slide {slides[leaving.index].surface}" aria-hidden="true" inert>
				<Previous {recap} t={leaving.t} {story} />
			</div>
		{/if}
		{#key `${slide.id}${weightShown}`}
			{@const Current = slide.component}
			<div
				class="recap-slide {slide.surface}"
				role="group"
				aria-label={m.recap_slide_label({ index: index + 1, total: slides.length })}
				style={wipe < 1 ? `clip-path:circle(${wipe * 125}% at 71% -5%)` : ''}
			>
				<Current {recap} t={time} {story} />
			</div>
		{/key}

		<div
			class="pointer-events-none absolute inset-x-0 top-0 z-5 px-3 pt-[calc(10px+env(safe-area-inset-top))] {slide.surface.split(
				' '
			)[1]}"
		>
			<div class="flex gap-[3px]" aria-hidden="true">
				{#each slides as { id }, i (id)}
					<span class="h-[3px] flex-1 overflow-hidden bg-current/28">
						<span
							class="block h-full origin-left bg-current"
							style="transform:scaleX({i < index
								? 1
								: i > index || waiting
									? 0
									: clamp(time / slide.seconds)})"
						></span>
					</span>
				{/each}
			</div>
			<div class="flex items-center justify-between pl-1.5">
				<AppMark width={22} />
				<div class="pointer-events-auto flex">
					<button
						type="button"
						class="sr-only focus:not-sr-only focus:px-3 focus:text-sm"
						disabled={index === 0}
						onclick={() => go(index - 1)}>{m.recap_previous()}</button
					>
					<button
						type="button"
						class="sr-only focus:not-sr-only focus:px-3 focus:text-sm"
						disabled={isLast}
						onclick={() => go(index + 1)}>{m.recap_next()}</button
					>
					{#if !still}
						<button
							type="button"
							class="grid size-11 place-items-center"
							aria-label={recapSound.audible ? m.recap_sound_off() : m.recap_sound_on()}
							data-recap-sound
							onclick={() => recapSound.toggle()}
						>
							{#if recapSound.audible}<Volume2 class="size-[20px]" />{:else}<VolumeX
									class="size-[20px]"
								/>{/if}
						</button>
						<button
							type="button"
							class="grid size-11 place-items-center"
							aria-label={paused ? m.recap_play() : m.recap_pause()}
							onclick={() => (paused = !paused)}
						>
							{#if paused}<Play class="size-[18px] fill-current" />{:else}<Pause
									class="size-[18px] fill-current"
								/>{/if}
						</button>
					{/if}
					<button
						type="button"
						class="grid size-11 place-items-center"
						aria-label={m.ledger_close()}
						onclick={onclose}
					>
						<X class="size-[22px]" />
					</button>
				</div>
			</div>
		</div>
	</section>
</div>

<ShareSheet
	bind:open={sheetOpen}
	bind:items
	{recap}
	{design}
	{unfinished}
	{saveOnly}
	onshare={shareCard}
	ondesign={choose}
/>
