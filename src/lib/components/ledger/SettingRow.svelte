<script lang="ts">
	import LedgerRow from './LedgerRow.svelte';
	import type { Component, Snippet } from 'svelte';

	type Props = {
		label: string;
		/** A wrapping 13 secondary line under the label. */
		description?: string;
		/** Right-aligned current value; its numbers are mono, `mono` sets all of it in mono. */
		value?: string | number | null;
		mono?: boolean;
		/** Destructive actions are destructive-coloured text; accent marks an "add" row. */
		tone?: 'ink' | 'destructive' | 'accent';
		href?: string;
		target?: string;
		rel?: string;
		onclick?: (event: MouseEvent) => void;
		/** Only when the row navigates somewhere non-obvious. */
		chevron?: boolean;
		/** Trailing glyph of an action row (download, external link ...). */
		icon?: Component<{ class?: string; strokeWidth?: number }>;
		busy?: boolean;
		disabled?: boolean;
		/** Renders the label as a <label> for a control in `control`. */
		labelFor?: string;
		/** A control outside the tappable area: a switch, an input, an icon button. */
		control?: Snippet;
		leading?: Snippet;
		/** Extra content under the row's text, inside the row. */
		children?: Snippet;
		divider?: boolean;
		ariaLabel?: string;
		id?: string;
		class?: string;
		testid?: string;
	};

	let { label, description, value, mono = false, tone = 'ink', control, ...rest }: Props = $props();
</script>

<!-- A settings row: a LedgerRow at 48 with a wrapping description and a control on the right. -->
<LedgerRow
	{label}
	caption={description}
	{value}
	valueFont={mono ? 'mono' : 'text'}
	labelTone={tone}
	density="comfortable"
	labelSize="body"
	wrap
	trailing={control}
	trailingKind="control"
	{...rest}
/>
