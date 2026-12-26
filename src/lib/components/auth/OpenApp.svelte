<script lang="ts">
	import { onMount } from 'svelte';
	import { Button } from '$lib/components/ui/button/index.js';
	import SignInFrame from './SignInFrame.svelte';
	import * as m from '$lib/paraglide/messages';

	let { link }: { link: string } = $props();

	onMount(() => {
		window.location.href = link;
	});
</script>

<!-- Some browsers only follow a link into an app on a tap, so there is one to tap. -->
<SignInFrame title={m.signin_app_done_title()} text={m.signin_app_done()}>
	<Button size="lg" href={link}>{m.signin_app_open()}</Button>
</SignInFrame>
