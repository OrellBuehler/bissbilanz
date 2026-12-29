<script lang="ts">
	import { untrack } from 'svelte';
	import LedgerSection from '$lib/components/ledger/LedgerSection.svelte';
	import SectionAction from '$lib/components/ledger/SectionAction.svelte';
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
	/** What "Remove" took away, offered back until the next star or note. */
	let removed = $state.raw<RatingPatch | null>(null);

	// The props read the whole food, so without these every saved change would count as another
	// item and another note.
	const openItem = $derived(itemId);
	const stored = $derived(note ?? '');

	// The stored note is the source of truth unless it is being edited. A note just sent stays in
	// the field: the stored one follows a moment later.
	$effect(() => {
		const received = stored;
		if (!untrack(() => dirty)) draft = received;
	});

	let timer: ReturnType<typeof setTimeout> | null = null;

	const rated = $derived(!!rating || !!note);
	const draftNote = () => draft.trim().slice(0, MAX_RATING_NOTE) || null;

	const commit = (target: string = itemId) => {
		if (timer) clearTimeout(timer);
		timer = null;
		if (!dirty) return;
		dirty = false;
		onSave(target, { ratingNote: draftNote() });
	};

	const rate = (value: number | null) => {
		removed = null;
		onSave(itemId, { rating: value });
	};

	const remove = () => {
		if (removed) return;
		if (timer) clearTimeout(timer);
		timer = null;
		removed = { rating: rating ?? null, ratingNote: draftNote() };
		dirty = false;
		draft = '';
		onSave(itemId, { rating: null, ratingNote: null });
	};

	const undo = () => {
		if (!removed) return;
		draft = removed.ratingNote ?? '';
		onSave(itemId, removed);
	};

	// Not in undo(): the action would be gone, and the focus with it, until the stars are back.
	$effect(() => {
		if (rated) untrack(() => (removed = null));
	});

	// Keeps the focus in the note, whose blur would send the note beside the removal.
	const keepFocus = (event: MouseEvent) => event.preventDefault();

	const onInput = () => {
		dirty = true;
		removed = null;
		if (timer) clearTimeout(timer);
		timer = setTimeout(() => commit(), 1200);
	};

	$effect(() => {
		const target = openItem;
		draft = untrack(() => stored);
		return () => {
			commit(target);
			removed = null;
		};
	});
</script>

{#snippet action()}
	<SectionAction
		label={rated ? m.ledger_rating_remove_label() : m.ledger_rating_undo()}
		aria-label={rated ? m.ledger_rating_remove_label() : undefined}
		class="-mr-2"
		onmousedown={keepFocus}
		onclick={rated ? remove : undo}
	>
		{rated ? m.ledger_rating_remove() : m.ledger_rating_undo()}
	</SectionAction>
{/snippet}

<!-- The user's own verdict on a food or recipe: stars, then a note once there is something to note. -->
<LedgerSection
	title={m.ledger_rating()}
	status={rating ? m.ledger_rating_of_five({ count: rating }) : undefined}
	trailing={rated || removed ? action : undefined}
	id="rating"
	gap="tight"
>
	<StarRating value={rating} label={m.ledger_rating()} onChange={rate} />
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
