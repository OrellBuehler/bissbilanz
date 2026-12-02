<script lang="ts">
	import type { Snippet } from 'svelte';

	type Props = { children: Snippet; class?: string };

	let { children, class: className }: Props = $props();
</script>

<!--
	Long-form text in the Ledger voice: Geist body at a readable measure, section
	headers on an ink rule, sub-headers in 600, accent links, mono for code. The
	descendant rules outrank the utility classes the legal and help texts carry,
	so their wording stays untouched.
-->
<div
	class={[
		'max-w-[42rem] text-base leading-[1.65] text-ink',
		'[&_p]:mt-0 [&_p]:mb-4',
		'[&_h2]:mt-12 [&_h2]:mb-4 [&_h2]:border-b-[1.5px] [&_h2]:border-rule [&_h2]:pb-2 [&_h2]:text-[1.0625rem] [&_h2]:leading-snug [&_h2]:font-semibold [&_h2]:tracking-[-0.01em] [&_h2]:text-ink',
		'[&_h3]:mt-7 [&_h3]:mb-2 [&_h3]:text-base [&_h3]:leading-snug [&_h3]:font-semibold [&_h3]:text-ink',
		'[&_ul]:mt-0 [&_ul]:mb-5 [&_ul]:list-disc [&_ul]:pl-5 [&_ol]:mt-0 [&_ol]:mb-5 [&_ol]:list-decimal [&_ol]:pl-7',
		'[&_li]:mb-2 [&_li]:pl-1 [&_li::marker]:text-ink-secondary [&_ol>li::marker]:font-mono',
		'[&_a]:text-ledger-accent [&_a]:underline [&_a]:decoration-1 [&_a]:underline-offset-[3px] [&_a:hover]:decoration-2',
		'[&_strong]:font-semibold [&_strong]:text-ink',
		'[&_code]:rounded-md [&_code]:bg-raised [&_code]:px-1.5 [&_code]:py-0.5 [&_code]:font-mono [&_code]:text-[0.875em]',
		'[&_table]:my-5 [&_table]:w-full [&_table]:text-sm [&_th]:border-b-[1.5px] [&_th]:border-ink [&_th]:py-2 [&_th]:text-left [&_th]:font-semibold [&_td]:border-b [&_td]:border-hairline [&_td]:py-2',
		className
	]}
>
	{@render children()}
</div>
