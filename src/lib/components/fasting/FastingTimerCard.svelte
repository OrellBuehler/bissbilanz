<script lang="ts">
	import * as AlertDialog from '$lib/components/ui/alert-dialog/index.js';
	import { Button, buttonVariants } from '$lib/components/ui/button/index.js';
	import { Input } from '$lib/components/ui/input/index.js';
	import { Label } from '$lib/components/ui/label/index.js';
	import { NativeSelect, NativeSelectOption } from '$lib/components/ui/native-select/index.js';
	import HeroNumber from '$lib/components/ledger/HeroNumber.svelte';
	import LedgerSection from '$lib/components/ledger/LedgerSection.svelte';
	import LedgerRow from '$lib/components/ledger/LedgerRow.svelte';
	import SegmentedRange from '$lib/components/ledger/SegmentedRange.svelte';
	import BottomActionBar from '$lib/components/ledger/BottomActionBar.svelte';
	import NumText from '$lib/components/ledger/NumText.svelte';
	import Pencil from '@lucide/svelte/icons/pencil';
	import X from '@lucide/svelte/icons/x';
	import { formatTime } from '$lib/utils/dates';
	import {
		CUSTOM_HOURS_MAX,
		CUSTOM_HOURS_MIN,
		FASTING_PROTOCOLS,
		RUNNING_TARGET_OPTIONS,
		formatClock,
		fastProgress,
		fromDateTimeInput,
		toDateTimeInput,
		type FastingProtocolId
	} from '$lib/utils/fasting';
	import {
		adjustStart,
		changeTarget,
		discardFast,
		endFast,
		getRunningFast,
		loadRunningFast,
		startFast
	} from '$lib/stores/fasting-timer.svelte';
	import * as m from '$lib/paraglide/messages';
	import { getLocale } from '$lib/paraglide/runtime';
	import { untrack, type Snippet } from 'svelte';

	type Props = {
		onCompleted: (session: {
			id: string;
			startedAt: string;
			endedAt: string;
			targetHours: number;
		}) => Promise<void> | void;
		/** Second column on a wide screen (summary, history); under the timer on a phone. */
		aside?: Snippet;
	};

	let { onCompleted, aside }: Props = $props();

	const fieldId = $props.id();

	let now = $state(Date.now());
	let running = $state(loadRunningFast());

	let protocol = $state<FastingProtocolId>('16:8');
	let customHours = $state(16);
	let startOverride = $state<string | null>(null);
	let adjusting = $state(false);
	let adjustValue = $state('');
	let confirmEnd = $state(false);
	let confirmDiscard = $state(false);

	const targetHours = $derived(
		FASTING_PROTOCOLS.find((p) => p.id === protocol)?.targetHours ?? customHours
	);
	const eatingHours = $derived(Math.max(0, 24 - targetHours));

	$effect(() => {
		// untrack: reading the store inside the effect would re-run it on every reload.
		running = untrack(() => loadRunningFast());
		const timer = setInterval(() => (now = Date.now()), 1000);
		return () => clearInterval(timer);
	});

	const progress = $derived(
		running ? fastProgress(Date.parse(running.startedAt), now, running.targetHours) : null
	);
	const targetEnd = $derived(
		running ? Date.parse(running.startedAt) + running.targetHours * 3_600_000 : 0
	);

	const protocolOptions = $derived(
		FASTING_PROTOCOLS.filter((p) => p.id !== 'custom').map((p) => ({
			value: p.id,
			label: p.label,
			description: m.fasting_protocol_description({
				fasting: p.targetHours ?? 0,
				eating: Math.max(0, 24 - (p.targetHours ?? 0))
			})
		}))
	);

	const targetOptions = $derived(
		running
			? [...new Set([...RUNNING_TARGET_OPTIONS, running.targetHours])].sort((a, b) => a - b)
			: []
	);

	// "30.11. 17:22" for a start on another day, just the time today.
	const startLabel = (iso: string) => {
		const date = new Date(iso);
		const sameDay = new Date().toDateString() === date.toDateString();
		if (sameDay) return formatTime(iso);
		const day = new Intl.DateTimeFormat(getLocale() === 'de' ? 'de-DE' : 'en-GB', {
			day: 'numeric',
			month: 'numeric'
		}).format(date);
		return `${day} ${formatTime(iso)}`;
	};

	const start = () => {
		const startedAtMs = startOverride
			? (fromDateTimeInput(startOverride) ?? Date.now())
			: Date.now();
		startFast(targetHours, startedAtMs);
		running = getRunningFast();
		startOverride = null;
	};

	const openAdjust = () => {
		if (!running) return;
		adjustValue = toDateTimeInput(Date.parse(running.startedAt));
		adjusting = true;
	};

	const applyAdjust = () => {
		const ms = fromDateTimeInput(adjustValue);
		if (ms !== null) adjustStart(ms);
		running = getRunningFast();
		adjusting = false;
	};

	const setTarget = (hours: number) => {
		changeTarget(hours);
		running = getRunningFast();
	};

	const end = async () => {
		const session = endFast();
		running = null;
		confirmEnd = false;
		if (session) await onCompleted(session);
	};

	const discard = () => {
		discardFast();
		running = null;
		confirmDiscard = false;
	};
</script>

<!-- The fast as a figure over a thin bar, its ledger, and the main action in the bottom bar. -->
<div class="flex flex-1 flex-col gap-[22px]">
	<div class="grid gap-x-14 gap-y-[30px] lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
		<div class="flex min-w-0 flex-col gap-[22px]">
			{#if running && progress}
				<section class="flex flex-col gap-2" aria-label={m.ledger_day_this_fast()}>
					<p class="type-eyebrow text-ink-secondary">
						{m.fasting_target_hours({ hours: running.targetHours })}
					</p>
					<HeroNumber
						value={formatClock(progress.elapsedMs)}
						size="display"
						tone="ink"
						progress={progress.progress}
						barClass={progress.reached ? 'bg-positive' : 'bg-ink'}
						progressLabel={m.ledger_day_fast_progress()}
						progressText={m.fasting_of_target({ hours: running.targetHours })}
					>
						{#snippet leftCaption()}
							<NumText
								format={(v) => m.fasting_of_target({ hours: v })}
								value={running?.targetHours ?? ''}
							/>
						{/snippet}
						{#snippet rightCaption()}
							{#if progress.reached}
								<span class="font-medium text-positive">{m.fasting_target_reached()}</span>
							{:else}
								<NumText
									format={(v) => m.fasting_remaining_label({ duration: v })}
									value={formatClock(progress.remainingMs)}
								/>
							{/if}
						{/snippet}
					</HeroNumber>
				</section>

				<LedgerSection title={m.ledger_day_this_fast()} id="fasting-this-fast">
					<LedgerRow label={m.ledger_day_started()} labelSize="body" class="min-h-12">
						{#snippet valueContent()}
							<button
								type="button"
								class="type-row-value -mr-2 flex h-10 items-center gap-2 rounded-md px-2 text-ink-secondary transition-colors hover:bg-raised hover:text-ink"
								aria-label="{m.fasting_adjust_start()}: {startLabel(running!.startedAt)}"
								onclick={openAdjust}
							>
								{startLabel(running!.startedAt)}
								<Pencil class="size-4" />
							</button>
						{/snippet}
					</LedgerRow>
					<LedgerRow labelSize="body" class="min-h-12">
						{#snippet labelContent()}
							<Label
								for="{fieldId}-target"
								class="type-body text-base leading-[1.4] font-normal text-ink"
							>
								{m.fasting_field_target()}
							</Label>
						{/snippet}
						{#snippet valueContent()}
							<NativeSelect
								id="{fieldId}-target"
								class="h-10 font-mono"
								value={String(running!.targetHours)}
								onchange={(e) => setTarget(Number(e.currentTarget.value))}
							>
								{#each targetOptions as hours (hours)}
									<NativeSelectOption value={String(hours)}>
										{m.fasting_hours_short({ hours })}
									</NativeSelectOption>
								{/each}
							</NativeSelect>
						{/snippet}
					</LedgerRow>
					<LedgerRow
						label={m.ledger_day_ends()}
						value={formatTime(new Date(targetEnd).toISOString())}
						labelSize="body"
						class="min-h-12"
					/>
				</LedgerSection>
				<p class="type-label -mt-2 text-ink-secondary">{m.fasting_running_local_hint()}</p>
			{:else}
				<section class="flex flex-col gap-2" aria-label={m.fasting_protocol()}>
					<p class="type-eyebrow text-ink-secondary">{m.fasting_protocol()}</p>
					<HeroNumber
						value={protocol === 'custom' ? `${targetHours} h` : protocol}
						size="display"
						tone="ink"
						progress={0}
						barClass="bg-ink"
					>
						{#snippet leftCaption()}
							{#if protocol === 'custom'}
								<NumText
									format={(v) => m.fasting_protocol_description_custom({ hours: v })}
									value={targetHours}
								/>
							{:else}
								<span
									>{m.fasting_protocol_description({
										fasting: targetHours,
										eating: eatingHours
									})}</span
								>
							{/if}
						{/snippet}
					</HeroNumber>
				</section>

				<div class="flex flex-wrap items-center gap-2.5">
					<SegmentedRange
						label={m.fasting_protocol()}
						value={protocol === 'custom' ? '' : protocol}
						options={protocolOptions}
						onChange={(value) => (protocol = value as FastingProtocolId)}
					/>
					<Button
						variant={protocol === 'custom' ? 'default' : 'outline'}
						size="sm"
						aria-pressed={protocol === 'custom'}
						onclick={() => (protocol = 'custom')}
					>
						{m.fasting_protocol_custom()}
					</Button>
				</div>

				<LedgerSection title={m.ledger_day_this_fast()} id="fasting-setup">
					{#if protocol === 'custom'}
						<LedgerRow labelSize="body" class="min-h-12">
							{#snippet labelContent()}
								<Label
									for="{fieldId}-custom"
									class="type-body text-base leading-[1.4] font-normal text-ink"
								>
									{m.fasting_custom_hours()}
								</Label>
							{/snippet}
							{#snippet valueContent()}
								<NativeSelect
									id="{fieldId}-custom"
									class="h-10 font-mono"
									value={String(customHours)}
									onchange={(e) => (customHours = Number(e.currentTarget.value))}
								>
									{#each Array.from({ length: CUSTOM_HOURS_MAX - CUSTOM_HOURS_MIN + 1 }, (_, i) => i + CUSTOM_HOURS_MIN) as hours (hours)}
										<NativeSelectOption value={String(hours)}>
											{m.fasting_hours_short({ hours })}
										</NativeSelectOption>
									{/each}
								</NativeSelect>
							{/snippet}
						</LedgerRow>
					{/if}
					<LedgerRow labelSize="body" class="min-h-12">
						{#snippet labelContent()}
							<Label
								for="{fieldId}-start"
								class="type-body text-base leading-[1.4] font-normal text-ink"
							>
								{m.fasting_start_time()}
							</Label>
						{/snippet}
						{#snippet valueContent()}
							{#if startOverride === null}
								<button
									id="{fieldId}-start"
									type="button"
									class="type-row-value -mr-2 flex h-10 items-center gap-2 rounded-md px-2 text-ink-secondary transition-colors hover:bg-raised hover:text-ink"
									aria-label="{m.fasting_adjust_start()}: {m.fasting_start_now()}"
									onclick={() => (startOverride = toDateTimeInput(Date.now()))}
								>
									<span class="font-sans">{m.fasting_start_now()}</span>
									<Pencil class="size-4" />
								</button>
							{:else}
								<div class="flex items-center gap-1">
									<Input
										id="{fieldId}-start"
										type="datetime-local"
										class="h-10 w-auto font-mono"
										max={toDateTimeInput(Date.now())}
										bind:value={startOverride}
									/>
									<Button
										variant="ghost"
										size="icon"
										class="-mr-2.5 text-ink-secondary"
										aria-label={m.fasting_start_reset()}
										onclick={() => (startOverride = null)}
									>
										<X class="size-4" />
									</Button>
								</div>
							{/if}
						{/snippet}
					</LedgerRow>
				</LedgerSection>
			{/if}
		</div>

		{#if aside}
			<div class="flex min-w-0 flex-col gap-[22px]">{@render aside()}</div>
		{/if}
	</div>

	<BottomActionBar class="mt-auto">
		{#if running}
			<Button
				variant="destructive"
				size="lg"
				class="min-w-0 flex-1 px-3"
				onclick={() => (confirmDiscard = true)}
			>
				{m.ledger_day_discard_fast()}
			</Button>
			<Button size="lg" class="min-w-0 flex-1 px-3" onclick={() => (confirmEnd = true)}>
				{m.fasting_end()}
			</Button>
		{:else}
			<Button size="lg" class="min-w-0 flex-1" onclick={start}>{m.fasting_start()}</Button>
		{/if}
	</BottomActionBar>
</div>

<AlertDialog.Root bind:open={adjusting}>
	<AlertDialog.Content>
		<AlertDialog.Header>
			<AlertDialog.Title>{m.fasting_adjust_start()}</AlertDialog.Title>
		</AlertDialog.Header>
		<Label class="sr-only" for="{fieldId}-adjust">{m.fasting_field_start()}</Label>
		<Input
			id="{fieldId}-adjust"
			type="datetime-local"
			class="font-mono"
			max={toDateTimeInput(now)}
			bind:value={adjustValue}
		/>
		<AlertDialog.Footer>
			<AlertDialog.Cancel>{m.cancel()}</AlertDialog.Cancel>
			<AlertDialog.Action onclick={applyAdjust}>{m.fasting_save()}</AlertDialog.Action>
		</AlertDialog.Footer>
	</AlertDialog.Content>
</AlertDialog.Root>

<AlertDialog.Root bind:open={confirmEnd}>
	<AlertDialog.Content>
		<AlertDialog.Header>
			<AlertDialog.Title>{m.fasting_end_confirm_title()}</AlertDialog.Title>
			<AlertDialog.Description>{m.fasting_end_confirm_description()}</AlertDialog.Description>
		</AlertDialog.Header>
		<AlertDialog.Footer>
			<AlertDialog.Cancel>{m.cancel()}</AlertDialog.Cancel>
			<AlertDialog.Action onclick={end}>{m.fasting_end()}</AlertDialog.Action>
		</AlertDialog.Footer>
	</AlertDialog.Content>
</AlertDialog.Root>

<AlertDialog.Root bind:open={confirmDiscard}>
	<AlertDialog.Content>
		<AlertDialog.Header>
			<AlertDialog.Title>{m.fasting_discard_confirm_title()}</AlertDialog.Title>
			<AlertDialog.Description>{m.fasting_discard_confirm_description()}</AlertDialog.Description>
		</AlertDialog.Header>
		<AlertDialog.Footer>
			<AlertDialog.Cancel>{m.cancel()}</AlertDialog.Cancel>
			<AlertDialog.Action class={buttonVariants({ variant: 'destructive' })} onclick={discard}>
				{m.fasting_discard()}
			</AlertDialog.Action>
		</AlertDialog.Footer>
	</AlertDialog.Content>
</AlertDialog.Root>
