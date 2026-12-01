<script lang="ts">
	import { Button } from '$lib/components/ui/button/index.js';
	import { Label } from '$lib/components/ui/label/index.js';
	import Spinner from '$lib/components/ui/spinner/spinner.svelte';
	import ImageIcon from '@lucide/svelte/icons/image';
	import ImagePlus from '@lucide/svelte/icons/image-plus';
	import Trash2 from '@lucide/svelte/icons/trash-2';
	import FoodThumbnail from '$lib/components/shared/FoodThumbnail.svelte';
	import * as m from '$lib/paraglide/messages';

	type Props = {
		name: string;
		imageUrl?: string | null;
		uploading?: boolean;
		onUpload: (file: File) => Promise<void> | void;
		/** Omitted where there is nothing to detach from, e.g. a read-only preview. */
		onRemove?: () => Promise<void> | void;
	};

	let { name, imageUrl, uploading = false, onUpload, onRemove }: Props = $props();

	const inputId = $props.id();
	let input = $state<HTMLInputElement | null>(null);
</script>

<!-- A photo row: an 80px preview on the left, its label and outlined actions beside it. -->
<div class="flex min-w-0 items-center gap-4">
	<div class="relative size-20 shrink-0 overflow-hidden rounded-[10px] border border-hairline">
		{#if imageUrl}
			<FoodThumbnail {name} {imageUrl} size="fill" />
		{:else}
			<div class="flex h-full w-full items-center justify-center bg-raised" aria-hidden="true">
				<ImageIcon class="size-7 text-ink-tertiary" strokeWidth={1.6} />
			</div>
		{/if}
		{#if uploading}
			<div class="absolute inset-0 flex items-center justify-center bg-ground/70">
				<Spinner class="size-6" />
			</div>
		{/if}
	</div>
	<div class="flex min-w-0 flex-col gap-2.5">
		<Label for={inputId} class="type-body-dense font-normal text-ink"
			>{m.image_upload_label()}</Label
		>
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
		<div class="flex flex-wrap items-center gap-2">
			<Button
				type="button"
				variant="outline"
				size="sm"
				disabled={uploading}
				onclick={() => input?.click()}
			>
				<ImagePlus />
				{m.ledger_foods_choose_image()}
			</Button>
			{#if imageUrl && onRemove}
				<Button
					type="button"
					variant="destructive"
					size="sm"
					disabled={uploading}
					aria-label={m.image_remove()}
					onclick={() => onRemove?.()}
				>
					<Trash2 />
					<span class="hidden sm:inline">{m.image_remove()}</span>
				</Button>
			{/if}
		</div>
	</div>
</div>
