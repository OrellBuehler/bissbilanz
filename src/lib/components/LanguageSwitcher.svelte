<script lang="ts">
	import SettingChoiceRow from '$lib/components/settings/SettingChoiceRow.svelte';
	import { getLocale, setLocale } from '$lib/paraglide/runtime';
	import * as m from '$lib/paraglide/messages';

	type Props = {
		savePreference: (key: string, value: string) => Promise<void>;
	};

	let { savePreference }: Props = $props();

	const currentLocale = $derived(getLocale());

	const handleChange = async (value: string) => {
		if (value === currentLocale) return;
		await savePreference('locale', value);
		void setLocale(value as 'en' | 'de');
	};
</script>

<!-- Language names stay in their own language so each is findable in either locale. -->
<SettingChoiceRow
	label={m.settings_language()}
	value={currentLocale}
	options={[
		{ value: 'en', label: 'English' },
		{ value: 'de', label: 'Deutsch' }
	]}
	onChange={handleChange}
/>
