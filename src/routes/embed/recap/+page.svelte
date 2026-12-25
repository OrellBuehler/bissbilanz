<script lang="ts">
	import { onMount } from 'svelte';
	import * as m from '$lib/paraglide/messages';
	import RecapNotice from '$lib/components/recap/RecapNotice.svelte';
	import RecapStory from '$lib/components/recap/RecapStory.svelte';
	import { buildRecap } from '$lib/recap/build';
	import { asBase64, hostPayloadSchema, onHostPayload, postToHost } from '$lib/recap/host';
	import { MIN_LOGGED_DAYS } from '$lib/recap/relevance';
	import { recapSound } from '$lib/recap/sound.svelte';
	import type { Recap } from '$lib/recap/types';

	type State =
		| { kind: 'loading' }
		| { kind: 'missing' }
		| { kind: 'failed' }
		| { kind: 'story'; recap: Recap; shareItems: string[] | null; preview: boolean };
	let view = $state.raw<State>({ kind: 'loading' });

	const close = () => postToHost({ type: 'close' });

	function load(text: string) {
		recapSound.unlock();
		try {
			const payload = hostPayloadSchema.parse(JSON.parse(text));
			const { shareItems, preview } = payload;
			if ('recap' in payload) {
				view = { kind: 'story', recap: payload.recap, shareItems, preview };
				return;
			}
			const recap = buildRecap(payload.input);
			if (!recap) {
				view = { kind: 'missing' };
				postToHost({ type: 'unavailable' });
				return;
			}
			postToHost({ type: 'recap', year: recap.year, recap });
			view = { kind: 'story', recap, shareItems, preview };
		} catch (error) {
			view = { kind: 'failed' };
			postToHost({ type: 'failed', message: error instanceof Error ? error.name : 'Error' });
		}
	}

	onMount(() => {
		const stop = onHostPayload(load);
		postToHost({ type: 'ready' });
		return stop;
	});
</script>

<svelte:head>
	<title>{m.recap_title()}</title>
	<meta name="robots" content="noindex" />
</svelte:head>

{#if view.kind === 'story'}
	{@const { recap, shareItems, preview } = view}
	<RecapStory
		{recap}
		{shareItems}
		unfinished={preview}
		onclose={close}
		onshare={async (image, name) =>
			postToHost({ type: 'share', name, image: await asBase64(image) })}
		onshareitems={(items) => postToHost({ type: 'shareItems', year: recap.year, items })}
	/>
{:else if view.kind === 'missing'}
	<RecapNotice
		title={m.recap_missing_title()}
		body={m.recap_missing_body({ days: MIN_LOGGED_DAYS })}
		onclose={close}
	/>
{:else if view.kind === 'failed'}
	<RecapNotice title={m.recap_failed_title()} onclose={close} />
{:else}
	<RecapNotice title={m.recap_loading()} onclose={close} />
{/if}
