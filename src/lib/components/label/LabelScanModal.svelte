<script lang="ts">
	import * as Sentry from '@sentry/sveltekit';
	import { onDestroy } from 'svelte';
	import { browser } from '$app/env';
	import { ResponsiveModal } from '$lib/components/ui/responsive-modal/index.js';
	import { Button } from '$lib/components/ui/button/index.js';
	import { Progress } from '$lib/components/ui/progress/index.js';
	import * as Select from '$lib/components/ui/select/index.js';
	import SegmentedRange from '$lib/components/ledger/SegmentedRange.svelte';
	import NumberFieldRow from '$lib/components/foods/NumberFieldRow.svelte';
	import Camera from '@lucide/svelte/icons/camera';
	import Check from '@lucide/svelte/icons/check';
	import ImagePlus from '@lucide/svelte/icons/image-plus';
	import RotateCcw from '@lucide/svelte/icons/rotate-ccw';
	import { mapCameraError, startCamera, stopCamera } from '$lib/utils/camera';
	import { captureFrame, prepareImage } from '$lib/ocr/image';
	import { recognizeLabel, type OcrPhase } from '$lib/ocr/label-ocr';
	import {
		isEmpty,
		isVolumeBasis,
		PARSED_NUTRITION_KEYS,
		toFoodFormPatch,
		type FoodFormPatch,
		type ParsedNutrition,
		type ParsedNutritionKey
	} from '$lib/label-parser';
	import { NUTRIENT_BY_KEY } from '$lib/nutrients';
	import { nutrientLabel } from '$lib/nutrients-i18n';
	import * as m from '$lib/paraglide/messages';

	type Props = {
		open?: boolean;
		onApply: (patch: FoodFormPatch) => void;
	};

	let { open = $bindable(false), onApply }: Props = $props();

	type Stage = 'capture' | 'camera' | 'scanning' | 'review';

	let stage = $state<Stage>('capture');
	let error = $state('');
	let notFound = $state(false);
	let phase = $state<OcrPhase>('loading');
	let progress = $state(0);
	let values = $state<Partial<Record<ParsedNutritionKey, number | null>>>({});
	let basis = $state<'hundred' | 'serving'>('hundred');
	let servingSize = $state<number | null>(100);
	let servingUnit = $state<'g' | 'ml'>('g');

	let fileInput = $state<HTMLInputElement>();
	let videoEl = $state<HTMLVideoElement>();
	let stream: MediaStream | null = null;
	let destroyed = false;

	const coreLabels: Partial<Record<ParsedNutritionKey, () => string>> = {
		calories: m.food_form_calories,
		protein: m.food_form_protein,
		carbs: m.food_form_carbs,
		fat: m.food_form_fat,
		fiber: m.food_form_fiber
	};

	const fieldLabel = (key: ParsedNutritionKey): string => {
		const core = coreLabels[key];
		if (core) return core();
		const nutrient = NUTRIENT_BY_KEY.get(key);
		return nutrient ? nutrientLabel(nutrient) : key;
	};

	const fieldUnit = (key: ParsedNutritionKey): string =>
		key === 'calories' ? 'kcal' : (NUTRIENT_BY_KEY.get(key)?.unit ?? 'g');

	const SCAN_UNITS = ['g', 'ml'] as const;

	const unitLabel = (unit: 'g' | 'ml') =>
		unit === 'g' ? m.food_form_unit_g() : m.food_form_unit_ml();

	let reviewKeys = $derived(PARSED_NUTRITION_KEYS.filter((key) => key in values));

	const basisOptions = $derived([
		{ value: 'hundred', label: m.label_scan_basis_hundred() },
		{ value: 'serving', label: m.label_scan_basis_serving() }
	]);

	const releaseCamera = () => {
		stopCamera(stream);
		stream = null;
	};

	const reset = () => {
		releaseCamera();
		stage = 'capture';
		error = '';
		notFound = false;
		progress = 0;
		values = {};
		basis = 'hundred';
		servingSize = 100;
		servingUnit = 'g';
	};

	$effect(() => {
		if (!open) reset();
	});

	onDestroy(() => {
		destroyed = true;
		releaseCamera();
	});

	const openCamera = async () => {
		if (!browser) return;
		error = '';
		notFound = false;
		stage = 'camera';
		await Promise.resolve();
		if (!videoEl || destroyed || !open) return;
		try {
			stream = await startCamera(videoEl);
			if (destroyed || !open) {
				stopCamera(stream);
				stream = null;
				return;
			}
		} catch (err) {
			const kind = mapCameraError(err);
			if (kind !== 'permission_denied' && kind !== 'not_found') {
				Sentry.captureException(err, {
					tags: { feature: 'label-scan', stage: 'camera' },
					extra: { errorKind: kind }
				});
			}
			const messages: Record<string, () => string> = {
				permission_denied: m.barcode_camera_denied,
				not_found: m.barcode_camera_not_found,
				overconstrained: m.barcode_camera_overconstrained
			};
			error = (messages[kind] ?? m.barcode_camera_error)();
			stage = 'capture';
		}
	};

	const scan = async (source: Blob) => {
		stage = 'scanning';
		error = '';
		notFound = false;
		phase = 'loading';
		progress = 0;

		try {
			const prepared = await prepareImage(source);
			const { parsed, rows } = await recognizeLabel(prepared, (update) => {
				phase = update.phase;
				progress = update.progress;
			});
			if (isEmpty(parsed)) {
				notFound = true;
				stage = 'capture';
				return;
			}
			values = { ...parsed };
			servingUnit = isVolumeBasis(rows) ? 'ml' : 'g';
			stage = 'review';
		} catch (err) {
			Sentry.captureException(err, { tags: { feature: 'label-scan', stage: 'ocr' } });
			error = m.label_scan_error();
			stage = 'capture';
		}
	};

	const handleFile = async (event: Event) => {
		const input = event.target as HTMLInputElement;
		const file = input.files?.[0];
		input.value = '';
		if (file) await scan(file);
	};

	const handleCapture = async () => {
		if (!videoEl) return;
		const frame = await captureFrame(videoEl);
		releaseCamera();
		await scan(frame);
	};

	const apply = () => {
		const parsed: ParsedNutrition = {};
		for (const key of PARSED_NUTRITION_KEYS) {
			const value = values[key];
			if (value != null) parsed[key] = value;
		}
		onApply(
			toFoodFormPatch(parsed, {
				servingSize: basis === 'hundred' ? 100 : (servingSize ?? 100),
				servingUnit
			})
		);
		open = false;
	};
</script>

{#snippet stageFooter()}
	{#if stage === 'capture'}
		<div class="flex w-full flex-col gap-2 sm:flex-row">
			<Button size="lg" class="sm:flex-1" onclick={() => fileInput?.click()}>
				<ImagePlus />
				{m.label_scan_choose_image()}
			</Button>
			<Button variant="outline" size="lg" class="sm:flex-1" onclick={openCamera}>
				<Camera />
				{m.label_scan_use_camera()}
			</Button>
		</div>
	{:else if stage === 'camera'}
		<Button size="lg" class="w-full" onclick={handleCapture}>
			<Camera />
			{m.label_scan_capture()}
		</Button>
	{:else if stage === 'review'}
		<Button variant="outline" size="lg" onclick={reset}>
			<RotateCcw />
			<span class="hidden sm:inline">{m.label_scan_retry()}</span>
			<span class="sr-only sm:hidden">{m.label_scan_retry()}</span>
		</Button>
		<Button size="lg" class="min-w-0 flex-1" onclick={apply}>
			<Check />
			{m.label_scan_apply()}
		</Button>
	{/if}
{/snippet}

<ResponsiveModal
	bind:open
	title={m.label_scan_title()}
	openFull
	footer={stage === 'scanning' ? undefined : stageFooter}
>
	<div class="flex flex-col gap-5 pt-2">
		{#if error}
			<div class="flex flex-col gap-1 border-b border-hairline pb-4" role="alert">
				<p class="type-body-dense font-semibold text-destructive">{m.barcode_error()}</p>
				<p class="type-label text-ink-secondary">{error}</p>
			</div>
		{/if}

		{#if notFound}
			<div class="flex flex-col gap-1 border-b border-hairline pb-4" role="status">
				<p class="type-body-dense font-semibold text-warning">{m.label_scan_failed()}</p>
				<p class="type-label text-ink-secondary">{m.label_scan_failed_desc()}</p>
				<button
					type="button"
					class="type-label -ml-2 h-9 self-start rounded-lg px-2 font-medium text-ledger-accent hover:bg-raised"
					onclick={() => (open = false)}
				>
					{m.label_scan_manual()}
				</button>
			</div>
		{/if}

		{#if stage === 'capture'}
			<p class="type-body-dense text-ink">{m.label_scan_hint()}</p>
			<input
				bind:this={fileInput}
				type="file"
				accept="image/*"
				capture="environment"
				class="hidden"
				onchange={handleFile}
			/>
			<p class="type-label text-ink-secondary">{m.label_scan_assets_note()}</p>
		{:else if stage === 'camera'}
			<!-- The camera keeps a dark area in both themes. -->
			<div
				class="relative mx-auto aspect-[3/4] w-full max-w-md overflow-hidden rounded-xl bg-ink sm:aspect-[4/3] dark:bg-raised"
			>
				<!-- svelte-ignore a11y_media_has_caption -->
				<video
					bind:this={videoEl}
					class="h-full w-full object-cover"
					muted
					playsinline
					autoplay
					aria-label={m.label_scan_title()}
				></video>
				<div class="pointer-events-none absolute inset-0 flex items-center justify-center">
					<div
						class="h-2/3 w-11/12 rounded-[10px] border-2 border-on-ink outline-[100vmax] outline-ink/45 outline-solid dark:border-ink dark:outline-ground/55"
					></div>
				</div>
			</div>
			<p class="type-label text-center text-ink-secondary">{m.label_scan_hint()}</p>
		{:else if stage === 'scanning'}
			<div class="flex flex-col gap-3 py-6" role="status" aria-live="polite">
				<p class="type-body-dense text-ink">
					{phase === 'recognizing' ? m.label_scan_recognizing() : m.label_scan_loading()}
				</p>
				<Progress value={Math.round(progress * 100)} />
			</div>
		{:else}
			<p class="type-label text-ink-secondary">{m.label_scan_review_hint()}</p>

			<section class="flex flex-col">
				<div
					class="flex min-h-14 flex-wrap items-center justify-between gap-x-3 gap-y-2 border-b border-hairline py-2"
				>
					<p class="type-body-dense text-ink" id="label-scan-basis">{m.label_scan_basis()}</p>
					<div class="flex items-center gap-2">
						<SegmentedRange
							options={basisOptions}
							value={basis}
							onChange={(value) => (basis = value as 'hundred' | 'serving')}
							label={m.label_scan_basis()}
							mono={false}
						/>
						<Select.Root type="single" bind:value={servingUnit}>
							<Select.Trigger class="h-9 w-[4.5rem] px-3 font-mono" aria-label={m.food_form_unit()}>
								{servingUnit}
							</Select.Trigger>
							<Select.Content>
								{#each SCAN_UNITS as unit (unit)}
									<Select.Item value={unit} label={unitLabel(unit)}>{unitLabel(unit)}</Select.Item>
								{/each}
							</Select.Content>
						</Select.Root>
					</div>
				</div>

				{#if basis === 'serving'}
					<NumberFieldRow
						id="label-scan-serving"
						label={m.food_form_serving_size()}
						unit={servingUnit}
						bind:value={servingSize}
					/>
				{/if}

				{#each reviewKeys as key (key)}
					<NumberFieldRow
						id={`label-scan-${key}`}
						label={fieldLabel(key)}
						unit={fieldUnit(key)}
						bind:value={() => values[key] ?? null, (value) => (values[key] = value)}
					/>
				{/each}
			</section>
		{/if}
	</div>
</ResponsiveModal>
