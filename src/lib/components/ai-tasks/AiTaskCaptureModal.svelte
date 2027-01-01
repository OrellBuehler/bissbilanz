<script lang="ts">
	import { ResponsiveModal } from '$lib/components/ui/responsive-modal/index.js';
	import { Button, buttonVariants } from '$lib/components/ui/button/index.js';
	import { Textarea } from '$lib/components/ui/textarea/index.js';
	import { Input } from '$lib/components/ui/input/index.js';
	import SettingRow from '$lib/components/ledger/SettingRow.svelte';
	import ChoiceRow from '$lib/components/ledger/ChoiceRow.svelte';
	import { mealLabel } from '$lib/utils/meal-label';
	import Spinner from '$lib/components/ui/spinner/spinner.svelte';
	import Camera from '@lucide/svelte/icons/camera';
	import X from '@lucide/svelte/icons/x';
	import Sparkles from '@lucide/svelte/icons/sparkles';
	import Info from '@lucide/svelte/icons/info';
	import { MAX_AI_TASK_PHOTOS } from '$lib/utils/ai-tasks';
	import { today, timeToIsoString, formatTime24h } from '$lib/utils/dates';
	import { DEFAULT_MEAL_TYPES } from '$lib/utils/meals';
	import { mealTypeService } from '$lib/services/meal-type-service.svelte';
	import {
		aiTaskService,
		type AiTask,
		type WaitingTask
	} from '$lib/services/ai-task-service.svelte';
	import { readPreview } from '$lib/chat/photos';
	import { filesOf, previewsOf, shrinkPhoto } from '$lib/outbox/photos';
	import { useLiveQuery } from '$lib/db/live.svelte';
	import type { DexieCustomMealType } from '$lib/db/types';
	import * as Sentry from '@sentry/sveltekit';
	import { toast } from 'svelte-sonner';
	import * as m from '$lib/paraglide/messages';

	type Props = {
		open?: boolean;
		task?: AiTask | null;
		/** A meal that was captured but not sent yet. */
		waiting?: WaitingTask | null;
		aiTaskProcessor?: 'assistant' | 'device' | 'claude';
		autoLog?: boolean;
		onClose?: () => void;
		onCreated?: () => void;
	};

	let {
		open = $bindable(false),
		task = null,
		waiting = null,
		aiTaskProcessor = 'assistant',
		autoLog = false,
		onClose,
		onCreated
	}: Props = $props();

	const NO_MEAL = '__none__';
	const MAX_PHOTO_BYTES = 10 * 1024 * 1024;

	const customMealTypesQuery = useLiveQuery(
		() => mealTypeService.mealTypes(),
		[] as DexieCustomMealType[]
	);
	const mealOptions = $derived([
		...DEFAULT_MEAL_TYPES,
		...customMealTypesQuery.value.map((mt) => mt.name)
	]);

	let description = $state('');
	let date = $state(today());
	// Empty means "when I queued it" (server default) for today's tasks; a
	// back-dated task without a time leaves the clock time to the assistant.
	let time = $state('');
	let mealType = $state(NO_MEAL);
	// An existing task's photos are already uploaded and carry no file.
	type Photo = { file?: File; previewUrl: string };
	let photos: Photo[] = $state([]);
	let saving = $state(false);
	let reading = $state(0);
	let fileInputEl: HTMLInputElement | null = $state(null);

	const canSubmit = $derived(
		!saving && reading === 0 && (description.trim().length > 0 || photos.length > 0)
	);
	const edits = $derived(task !== null || waiting !== null);
	const photosFull = $derived(photos.length + reading >= MAX_AI_TASK_PHOTOS);

	const removePhoto = (index: number) => {
		photos = photos.filter((_, i) => i !== index);
	};

	const clearPhotos = () => {
		photos = [];
		if (fileInputEl) fileInputEl.value = '';
	};

	const reset = () => {
		clearPhotos();
		const meal = waiting?.input ?? task;
		description = meal?.description ?? '';
		date = meal?.date ?? today();
		time = formatTime24h(meal?.eatenAt);
		mealType = meal?.mealType ?? NO_MEAL;
		photos = (task?.photoUrls ?? []).map((url) => ({ previewUrl: url }));
		if (waiting) void readWaiting(waiting);
	};

	// What is being changed must not go out meanwhile as it was.
	const readWaiting = async ({ id, photos: stored }: WaitingTask) => {
		reading += stored.length;
		try {
			await aiTaskService.holdWaiting(id);
			const files = filesOf(stored);
			const urls = await previewsOf(stored);
			photos = files.map((file, index) => ({ file, previewUrl: urls[index] }));
		} finally {
			reading -= stored.length;
		}
	};

	let wasOpen = $state(false);
	$effect(() => {
		if (wasOpen && !open) {
			onClose?.();
		}
		if (!wasOpen && open) {
			reset();
			mealTypeService.refresh();
		}
		wasOpen = open;
	});

	const handlePhotoChange = (e: Event) => {
		const input = e.target as HTMLInputElement;
		const picked = [...(input.files ?? [])];
		// Always clear the input: re-picking the same file otherwise fires no
		// change event, and the picker only ever adds to what's already attached.
		input.value = '';
		if (picked.length === 0) return;

		const added: File[] = [];
		for (const file of picked) {
			if (!file.type.startsWith('image/')) {
				toast.error(m.ai_tasks_photo_invalid_type());
				continue;
			}
			if (file.size > MAX_PHOTO_BYTES) {
				toast.error(m.ai_tasks_photo_too_large());
				continue;
			}
			if (photos.length + reading + added.length >= MAX_AI_TASK_PHOTOS) {
				toast.error(m.ai_tasks_photo_limit({ count: String(MAX_AI_TASK_PHOTOS) }));
				break;
			}
			added.push(file);
		}
		void addPhotos(added);
	};

	const addPhotos = async (files: File[]) => {
		reading += files.length;
		for (const original of files) {
			try {
				const file = await shrinkPhoto(original);
				photos = [...photos, { file, previewUrl: await readPreview(file) }];
			} catch (err) {
				Sentry.captureException(err, { extra: { context: 'ai-task-capture.photos' } });
				toast.error(m.chat_web_photo_unreadable());
			} finally {
				reading -= 1;
			}
		}
	};

	const submit = async () => {
		if (!canSubmit) return;
		saving = true;
		const input = {
			description,
			photoFiles: photos.flatMap((p) => (p.file ? [p.file] : [])),
			date,
			mealType: mealType === NO_MEAL ? undefined : mealType,
			eatenAt: timeToIsoString(time, date) ?? undefined
		};
		try {
			if (task) {
				const result = await aiTaskService.update(task.id, {
					...input,
					photoUrls: photos.flatMap((p) => (p.file ? [] : [p.previewUrl]))
				});
				toast.success(result === 'sent' ? m.ai_tasks_edit_success() : m.offline_task_change_kept());
			} else {
				const result = waiting
					? await aiTaskService.updateWaiting(waiting.id, input)
					: await aiTaskService.create(input);
				if (result === 'gone') toast.info(m.offline_task_sent_meanwhile());
				else if (result === 'sent') toast.success(m.ai_tasks_capture_success());
				else toast.success(m.offline_task_kept());
			}
			open = false;
			onCreated?.();
		} catch (err) {
			const code = err instanceof Error ? err.message : '';
			if (code === 'no_room') {
				toast.error(m.offline_no_room());
			} else if (code === 'photo_upload_failed') {
				toast.error(m.ai_tasks_photo_upload_failed());
			} else {
				toast.error(m.error_generic());
			}
		} finally {
			saving = false;
		}
	};
</script>

<ResponsiveModal
	bind:open
	title={edits ? m.ai_tasks_edit_title() : m.ai_tasks_capture_title()}
	eyebrow={m.nav_ai_tasks()}
	openFull
>
	<div class="flex flex-col gap-5">
		<div class="flex flex-col gap-2">
			<label for="ai-task-description" class="type-eyebrow text-ink-secondary">
				{m.ai_tasks_capture_description_label()}
			</label>
			<Textarea
				id="ai-task-description"
				placeholder={m.ai_tasks_capture_description_placeholder()}
				maxlength={2000}
				rows={3}
				class="text-base"
				bind:value={description}
			/>
		</div>

		<div class="flex flex-col gap-2.5">
			<div class="flex items-end justify-between gap-2">
				<p class="type-eyebrow text-ink-secondary" id="ai-task-photo-label">
					{m.ai_tasks_capture_photo_label()}
				</p>
				{#if photos.length > 0}
					<span class="type-meta text-ink-secondary" data-testid="ai-task-photo-count">
						{photos.length}/{MAX_AI_TASK_PHOTOS}
					</span>
				{/if}
			</div>
			{#if photos.length > 0}
				<div class="grid grid-cols-4 gap-2 sm:grid-cols-5">
					{#each photos as photo, index (photo.previewUrl)}
						<div class="relative aspect-square">
							<img
								src={photo.previewUrl}
								alt={m.ai_tasks_photo_index({
									index: String(index + 1),
									count: String(photos.length)
								})}
								class="size-full rounded-[10px] bg-raised object-cover"
							/>
							<button
								type="button"
								class="absolute top-1 right-1 flex size-7 items-center justify-center rounded-full bg-ink text-on-ink transition-colors hover:bg-ink/88"
								onclick={() => removePhoto(index)}
								aria-label={m.ai_tasks_capture_remove_photo()}
							>
								<X class="size-3.5" strokeWidth={2.4} />
							</button>
						</div>
					{/each}
				</div>
			{/if}

			{#if !photosFull}
				<div>
					<input
						bind:this={fileInputEl}
						id="ai-task-photo"
						type="file"
						accept="image/*"
						multiple
						onchange={handlePhotoChange}
						aria-labelledby="ai-task-photo-label"
						class="peer sr-only"
					/>
					<label
						for="ai-task-photo"
						class="{buttonVariants({
							variant: 'outline'
						})} cursor-pointer peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-ring"
					>
						<Camera class="size-[18px]" />
						{m.ledger_settings_add_photos()}
					</label>
				</div>
			{/if}
			<p
				class="type-label flex items-start gap-1.5 {photosFull
					? 'font-medium text-ink'
					: 'text-ink-secondary'}"
				aria-live="polite"
				data-testid="ai-task-photo-hint"
			>
				{#if photosFull}
					<Info class="mt-0.5 size-3.5 shrink-0" />
					{m.ai_tasks_photo_limit_reached({ count: String(MAX_AI_TASK_PHOTOS) })}
				{:else}
					{m.ai_tasks_capture_photo_hint({ count: String(MAX_AI_TASK_PHOTOS) })}
				{/if}
			</p>
		</div>

		<div class="flex flex-col">
			<SettingRow
				label={m.ai_tasks_capture_date_label()}
				labelFor="ai-task-date"
				class="border-t border-hairline"
			>
				{#snippet control()}
					<Input
						id="ai-task-date"
						type="date"
						max={today()}
						class="h-9 w-[9.5rem] px-2 text-sm sm:w-44"
						bind:value={date}
					/>
				{/snippet}
			</SettingRow>
			<SettingRow label={m.ai_tasks_capture_time_label()} labelFor="ai-task-time">
				{#snippet control()}
					<Input
						id="ai-task-time"
						type="time"
						class="h-9 w-[7.5rem] px-2 text-sm sm:w-36"
						bind:value={time}
					/>
				{/snippet}
			</SettingRow>
			<ChoiceRow
				label={m.ai_tasks_capture_meal_label()}
				value={mealType}
				options={[
					{ value: NO_MEAL, label: m.ai_tasks_capture_meal_placeholder() },
					...mealOptions.map((meal) => ({ value: meal, label: mealLabel(meal) }))
				]}
				onChange={(v) => (mealType = v)}
			/>
		</div>

		<p class="type-label flex items-start gap-1.5 text-ink-secondary">
			<Sparkles class="mt-0.5 size-3.5 shrink-0" />
			{#if aiTaskProcessor === 'device'}
				{m.ai_tasks_capture_hint_device()}
			{:else if aiTaskProcessor === 'claude'}
				{autoLog ? m.ai_tasks_capture_hint_claude() : m.ai_tasks_capture_hint_claude_review()}
			{:else}
				{m.ai_tasks_capture_hint()}
			{/if}
		</p>
	</div>

	{#snippet footer()}
		<Button size="lg" class="flex-1" disabled={!canSubmit} onclick={submit}>
			{#if saving}
				<Spinner class="size-[18px]" />
			{/if}
			{#if edits}
				{saving ? m.ai_tasks_edit_saving() : m.ai_tasks_edit_submit()}
			{:else if saving}
				{m.ai_tasks_capture_saving()}
			{:else if aiTaskProcessor === 'claude'}
				{m.ai_tasks_capture_submit_claude()}
			{:else}
				{m.ai_tasks_capture_submit()}
			{/if}
		</Button>
	{/snippet}
</ResponsiveModal>
