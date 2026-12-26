<script lang="ts">
	import AppMark from '$lib/components/ledger/AppMark.svelte';
	import * as m from '$lib/paraglide/messages';
	import type { Snippet } from 'svelte';

	type Props = {
		title: string;
		text: string;
		/** The name of the app is set larger than the heading of a step. */
		size?: 'brand' | 'step';
		children: Snippet;
	};

	let { title, text, size = 'step', children }: Props = $props();
</script>

<!-- The sign-in pages as on the mobile apps: the mark, a title, one calm line, then what to do. -->
<main
	class="flex min-h-dvh w-full items-center justify-center bg-ground px-6 pt-[max(3rem,env(safe-area-inset-top))] pb-[max(3rem,env(safe-area-inset-bottom))]"
>
	<div class="flex w-full max-w-sm flex-col gap-10">
		<div class="flex flex-col gap-5 text-ink">
			<a href="/" class="self-start rounded-md" aria-label={m.app_title()}>
				<AppMark width={52} />
			</a>
			<div class="flex flex-col gap-2">
				<h1
					class={size === 'brand'
						? 'text-[2.25rem] leading-[1.05] font-semibold tracking-[-0.04em] text-ink'
						: 'type-title-large text-balance text-ink'}
				>
					{title}
				</h1>
				<p class="text-[1.0625rem] text-ink-secondary">{text}</p>
			</div>
		</div>
		{@render children()}
	</div>
</main>
