<script lang="ts">
	import * as Sentry from '@sentry/sveltekit';
	import ArrowDown from '@lucide/svelte/icons/arrow-down';
	import ArrowUp from '@lucide/svelte/icons/arrow-up';
	import ImagePlus from '@lucide/svelte/icons/image-plus';
	import LoaderCircle from '@lucide/svelte/icons/loader-circle';
	import Square from '@lucide/svelte/icons/square';
	import X from '@lucide/svelte/icons/x';
	import { toast } from 'svelte-sonner';
	import { Button } from '$lib/components/ui/button/index.js';
	import ChatNoticeLine from './ChatNoticeLine.svelte';
	import { chatService } from '$lib/services/chat-service.svelte';
	import { chatContext } from '$lib/chat/context';
	import { pastedImages } from '$lib/chat/photos';
	import { ChatLimits } from '$lib/chat/types';
	import { cn } from '$lib/utils';
	import * as m from '$lib/paraglide/messages';

	type Props = {
		date: string | null;
		onsent: () => void;
		onnewchat: () => void;
		showJump?: boolean;
		onjump?: () => void;
	};

	let { date, onsent, onnewchat, showJump = false, onjump }: Props = $props();

	const COUNTER_FROM = 3600;
	const INPUT_ID = 'chat-composer-input';

	let fileInput = $state<HTMLInputElement | null>(null);

	const draft = $derived(chatService.draft);
	const length = $derived(draft.text.length);
	const tooLong = $derived(length > ChatLimits.maxTextLength);
	const blocked = $derived(chatService.blocked);
	const running = $derived(chatService.isRunning);
	const ready = $derived(chatService.status === 'ready');
	const room = $derived(chatService.photoRoom);
	const canSubmit = $derived(chatService.canSend && draft.text.trim() !== '' && !tooLong);
	const notice = $derived(chatService.notice);
	const photoHint = $derived(
		room > 0
			? null
			: draft.photos.length >= ChatLimits.maxPhotosPerMessage
				? m.chat_web_photo_limit({ count: ChatLimits.maxPhotosPerMessage })
				: m.chat_web_photos_full()
	);

	const send = async () => {
		if (!canSubmit) return;
		const accepted = await chatService.submit(chatContext(date));
		if (accepted) onsent();
	};

	const onkeydown = (event: KeyboardEvent) => {
		if (event.key !== 'Enter' || event.shiftKey || event.isComposing) return;
		if (!window.matchMedia('(pointer: fine)').matches) return;
		event.preventDefault();
		void send();
	};

	const addPhotos = async (files: File[]) => {
		if (files.length === 0) return;
		try {
			const { skipped } = await chatService.addPhotos(files);
			if (skipped > 0) toast.message(m.chat_web_photos_skipped());
		} catch (error) {
			Sentry.captureException(error, { extra: { context: 'chat-composer.photos' } });
			toast.error(m.chat_web_photo_unreadable());
		}
	};

	const pickPhotos = (event: Event) => {
		const input = event.currentTarget as HTMLInputElement;
		const files = Array.from(input.files ?? []);
		input.value = '';
		void addPhotos(files);
	};

	const onpaste = (event: ClipboardEvent) => {
		const images = pastedImages(event.clipboardData);
		if (images.length === 0) return;
		event.preventDefault();
		void addPhotos(images);
	};
</script>

<div
	data-page-action-bar
	class="sticky bottom-0 z-20 -mx-6 mt-auto flex flex-col gap-2.5 bg-ground px-6 pt-2 pb-[calc(12px+env(safe-area-inset-bottom))] lg:mx-auto lg:w-full lg:max-w-[66rem] lg:px-10 lg:pb-6"
>
	{#if showJump && onjump}
		<Button
			variant="outline"
			size="icon"
			class="absolute -top-14 right-6 rounded-full bg-ground hover:bg-raised lg:right-10"
			aria-label={m.chat_web_scroll_down()}
			onclick={onjump}
		>
			<ArrowDown />
		</Button>
	{/if}

	{#if notice}
		<ChatNoticeLine {notice} {onnewchat} />
	{/if}

	{#if blocked}
		<p class="type-label text-ink-secondary">{m.chat_web_composer_disabled()}</p>
	{:else}
		{#if photoHint}
			<p class="type-label text-ink-secondary">{photoHint}</p>
		{/if}

		<div
			class="flex flex-col rounded-xl border-[1.5px] border-ink bg-ground p-1.5 has-[textarea:disabled]:border-hairline has-[textarea:focus-visible]:outline-2 has-[textarea:focus-visible]:outline-offset-2 has-[textarea:focus-visible]:outline-ring"
		>
			{#if draft.photos.length > 0}
				<ul class="flex gap-3 overflow-x-auto px-2 pt-3 pb-2">
					{#each draft.photos as photo, index (photo.id)}
						<li class="relative shrink-0">
							<img src={photo.preview} alt="" class="size-16 rounded-xl bg-raised object-cover" />
							<button
								type="button"
								class="absolute -top-3 -right-3 flex size-11 items-center justify-center"
								aria-label={m.chat_web_remove_photo({ number: index + 1 })}
								onclick={() => chatService.removePhoto(photo.id)}
							>
								<span
									class="flex size-6 items-center justify-center rounded-full bg-ink text-on-ink"
								>
									<X class="size-3.5" strokeWidth={2.4} />
								</span>
							</button>
						</li>
					{/each}
				</ul>
			{/if}

			<div class="flex items-end gap-1">
				<input
					bind:this={fileInput}
					type="file"
					accept="image/*"
					multiple
					class="sr-only"
					tabindex="-1"
					aria-hidden="true"
					onchange={pickPhotos}
				/>
				<Button
					variant="ghost"
					size="icon"
					class="shrink-0 text-ink-secondary"
					aria-label={m.chat_web_attach_photo()}
					disabled={!ready || room === 0}
					onclick={() => fileInput?.click()}
				>
					<ImagePlus class="size-[22px]" strokeWidth={2} />
				</Button>
				<div class="flex min-w-0 flex-1 flex-col gap-1">
					<textarea
						id={INPUT_ID}
						rows="1"
						class="type-body max-h-40 min-h-11 w-full resize-none field-sizing-content bg-transparent px-1.5 py-2.5 text-ink outline-none placeholder:text-ink-secondary focus-visible:outline-none disabled:text-ink-tertiary md:max-h-72"
						placeholder={m.chat_web_composer_placeholder()}
						aria-label={m.chat_web_composer_label()}
						aria-invalid={tooLong}
						disabled={!ready}
						value={draft.text}
						oninput={(event) => chatService.setDraftText(event.currentTarget.value)}
						{onkeydown}
						{onpaste}></textarea>
					{#if length >= COUNTER_FROM}
						<p
							class={cn(
								'type-meta px-1.5 pb-1 text-right',
								tooLong ? 'text-destructive' : 'text-ink-secondary'
							)}
							aria-live="polite"
						>
							{#if tooLong}<span class="sr-only"
									>{m.chat_web_text_too_long({ max: ChatLimits.maxTextLength })}</span
								>{/if}
							{length} / {ChatLimits.maxTextLength}
						</p>
					{/if}
				</div>
				{#if running}
					<Button
						variant={canSubmit ? 'ghost' : 'default'}
						size="icon"
						class="shrink-0 rounded-full"
						aria-label={chatService.isCancelling ? m.chat_web_stopping() : m.chat_web_stop()}
						disabled={chatService.isCancelling}
						onclick={() => void chatService.cancelRun()}
					>
						{#if chatService.isCancelling}
							<LoaderCircle class="animate-spin motion-reduce:animate-none" />
						{:else}
							<Square class="size-4" fill="currentColor" />
						{/if}
					</Button>
				{/if}
				{#if !running || canSubmit}
					<Button
						size="icon"
						class="shrink-0 rounded-full"
						aria-label={m.chat_web_send()}
						disabled={!canSubmit}
						onclick={() => void send()}
					>
						<ArrowUp class="size-5" strokeWidth={2.4} />
					</Button>
				{/if}
			</div>
		</div>
	{/if}
</div>
