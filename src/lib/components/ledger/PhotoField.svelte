<script lang="ts">
	import Photo from '$lib/components/shared/Photo.svelte';
	import { Button } from '$lib/components/ui/button/index.js';
	import Spinner from '$lib/components/ui/spinner/spinner.svelte';
	import ImageIcon from '@lucide/svelte/icons/image';
	import ImagePlus from '@lucide/svelte/icons/image-plus';
	import X from '@lucide/svelte/icons/x';
	import * as m from '$lib/paraglide/messages';

	type Props = {
		/** What the photo shows ("Recipe photo"). */
		label: string;
		imageUrl?: string | null;
		uploading?: boolean;
		onUpload: (file: File) => Promise<void> | void;
		onRemove?: () => Promise<void> | void;
		/** Accessible names when several fields share the button texts (one per step). */
		addLabel?: string;
		removeLabel?: string;
	};

	let {
		label,
		imageUrl,
		uploading = false,
		onUpload,
		onRemove,
		addLabel,
		removeLabel
	}: Props = $props();

	const inputId = $props.id();
	let input = $state<HTMLInputElement | null>(null);
</script>

<!-- A small thumbnail (or an empty outlined frame) beside the label and its buttons. -->
<div class="flex items-center gap-4">
	<div
		class="relative flex size-16 shrink-0 items-center justify-center overflow-hidden rounded-[10px] border border-hairline"
	>
		{#if imageUrl}
			<Photo src={imageUrl} class="size-full object-cover" />
		{:else}
			<ImageIcon class="size-6 text-ink-tertiary" strokeWidth={1.75} />
		{/if}
		{#if uploading}
			<div class="absolute inset-0 flex items-center justify-center bg-ground/70">
				<Spinner class="size-5" />
			</div>
		{/if}
	</div>
	<div class="flex min-w-0 flex-col gap-2">
		<label for={inputId} class="type-body-dense text-ink">{label}</label>
		<div class="flex flex-wrap items-center gap-2">
			<Button
				type="button"
				variant="outline"
				size="sm"
				disabled={uploading}
				aria-label={addLabel}
				onclick={() => input?.click()}
			>
				<ImagePlus class="size-4" />
				{imageUrl ? m.ledger_day_photo_replace() : m.ledger_day_photo_add()}
			</Button>
			{#if imageUrl && onRemove}
				<Button
					type="button"
					variant="ghost"
					size="sm"
					class="text-destructive hover:text-destructive"
					disabled={uploading}
					aria-label={removeLabel}
					onclick={() => onRemove?.()}
				>
					<X class="size-4" />
					{m.image_remove()}
				</Button>
			{/if}
		</div>
		<input
			bind:this={input}
			id={inputId}
			type="file"
			accept="image/*"
			class="sr-only"
			tabindex="-1"
			disabled={uploading}
			onchange={async (e) => {
				const target = e.currentTarget;
				const file = target.files?.[0];
				if (!file) return;
				await onUpload(file);
				target.value = '';
			}}
		/>
	</div>
</div>
