<script lang="ts">
	import LedgerBar from '$lib/components/ledger/LedgerBar.svelte';
	import { clockText } from '$lib/training/format';
	import type { WorkoutRest } from '$lib/training/workout-session';
	import * as m from '$lib/paraglide/messages';

	type Props = {
		rest: WorkoutRest;
		now: number;
		onExtend: (seconds: number) => void;
		onSkip: () => void;
	};

	let { rest, now, onExtend, onSkip }: Props = $props();

	const start = $derived(Date.parse(rest.startedAt));
	const end = $derived(Date.parse(rest.endsAt));
	const left = $derived(Math.ceil((end - now) / 1000));

	const actionClass =
		'num flex h-11 min-w-14 items-center justify-center rounded-[10px] px-2 text-[0.9375rem] text-ink transition-colors hover:bg-raised';
</script>

<div class="flex flex-col gap-1.5" data-testid="rest-strip">
	<LedgerBar value={(end - now) / Math.max(1, end - start)} fillClass="bg-ink" />
	<div class="flex items-center gap-1">
		<span class="type-label text-ink-secondary">{m.training_rest()}</span>
		<span class="type-value min-w-[4.5ch] pl-1 text-ink" role="timer">{clockText(left)}</span>
		<div class="-mr-2 ml-auto flex items-center">
			<button
				type="button"
				class={actionClass}
				aria-label={m.training_rest_less()}
				onclick={() => onExtend(-15)}>−15 s</button
			>
			<button
				type="button"
				class={actionClass}
				aria-label={m.training_rest_more()}
				onclick={() => onExtend(30)}>+30 s</button
			>
			<button
				type="button"
				class="type-label flex h-11 items-center rounded-[10px] px-2 text-left leading-tight font-medium text-ink transition-colors hover:bg-raised"
				onclick={onSkip}>{m.training_skip_rest()}</button
			>
		</div>
	</div>
</div>
