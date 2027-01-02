<script lang="ts">
	import { studies, type StudyId } from '$lib/help/studies';

	let { id }: { id: StudyId } = $props();

	const study = $derived(studies[id]);
</script>

<li>
	<a href={study.url} target="_blank" rel="noopener noreferrer">{study.title}</a>
	<span class="block text-sm text-ink-secondary">{study.source}</span>
</li>
