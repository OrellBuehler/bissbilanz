<script lang="ts">
	import LedgerSection from '$lib/components/ledger/LedgerSection.svelte';
	import StarRating from '$lib/components/ledger/StarRating.svelte';
	import FormField from '$lib/components/ledger/FormField.svelte';
	import { Textarea } from '$lib/components/ui/textarea/index.js';
	import { MAX_RATING_NOTE, type RatingPatch } from '$lib/utils/rating';
	import * as m from '$lib/paraglide/messages';

	type Props = {
		/** The food or recipe; a note still being typed is saved to the one it was typed for. */
		itemId: string;
		rating?: number | null;
		note?: string | null;
		onSave: (itemId: string, patch: RatingPatch) => void;
	};

	let { itemId, rating, note, onSave }: Props = $props();

	let draft = $state('');
	let dirty = $state(false);

	// The stored note is the source of truth unless it is being edited.
	$effect(() => {
		const stored = note ?? '';
		if (!dirty) draft = stored;
	});

	let timer: ReturnType<typeof setTimeout> | null = null;

	const commit = (target: string = itemId) => {
		if (timer) clearTimeout(timer);
		timer = null;
		if (!dirty) return;
		dirty = false;
		onSave(target, { ratingNote: draft.trim().slice(0, MAX_RATING_NOTE) || null });
	};

	const onInput = () => {
		dirty = true;
		if (timer) clearTimeout(timer);
		timer = setTimeout(() => commit(), 1200);
	};

	$effect(() => {
		const target = itemId;
		return () => commit(target);
	});
</script>

<!-- The user's own verdict on a food or recipe: stars, then a note once there is something to note. -->
<LedgerSection
	title={m.ledger_rating()}
	status={rating ? m.ledger_rating_of_five({ count: rating }) : undefined}
	id="rating"
	gap="tight"
>
	<StarRating
		value={rating}
		label={m.ledger_rating()}
		onChange={(value) => onSave(itemId, { rating: value })}
	/>
	{#if rating || note || dirty}
		<FormField id="rating-note" label={m.ledger_rating_note()}>
			<Textarea
				id="rating-note"
				rows={2}
				class="min-h-16"
				maxlength={MAX_RATING_NOTE}
				placeholder={m.ledger_rating_note_placeholder()}
				bind:value={draft}
				oninput={onInput}
				onblur={() => commit()}
			/>
		</FormField>
	{/if}
</LedgerSection>
