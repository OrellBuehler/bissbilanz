<script lang="ts">
	import { Button } from '$lib/components/ui/button/index.js';
	import RefreshCw from '@lucide/svelte/icons/refresh-cw';
	import * as m from '$lib/paraglide/messages';

	let { onRetry }: { onRetry: () => void } = $props();
</script>

<!-- A load failure in an admin ledger: the message in the destructive colour, then Retry. -->
<div class="flex flex-wrap items-center gap-3 py-4" role="alert">
	<p class="type-body-dense text-destructive">{m.admin_load_failed()}</p>
	<Button variant="outline" size="sm" onclick={onRetry}>
		<RefreshCw />
		{m.admin_retry()}
	</Button>
</div>
