<script lang="ts">
	import Seo from '$lib/components/Seo.svelte';
	import PublicShell from '$lib/components/public/PublicShell.svelte';
	import PublicTitle from '$lib/components/public/PublicTitle.svelte';
	import Prose from '$lib/components/public/Prose.svelte';
	import * as m from '$lib/paraglide/messages';
</script>

<Seo
	title={m.seo_account_deletion_title()}
	description={m.seo_account_deletion_description()}
	path="/account-deletion"
/>

<PublicShell>
	<div class="mx-auto max-w-5xl px-6 pt-12 pb-16 md:pt-16">
		<PublicTitle title="Delete your Bissbilanz account" />
		<Prose class="mt-10">
			<p class="mb-6">
				You can permanently delete your Bissbilanz account and all data associated with it at any
				time. Deletion is immediate and cannot be undone.
			</p>

			<h2 class="mb-3 mt-8 text-xl font-semibold">Delete from within the app</h2>
			<ol class="mb-6 list-decimal space-y-1 pl-6">
				<li>Sign in to Bissbilanz (web, Android or iOS).</li>
				<li>Open <strong>Settings</strong>.</li>
				<li>
					Choose <strong>Delete account</strong> in the danger zone at the bottom and confirm.
				</li>
			</ol>

			<h2 class="mb-3 mt-8 text-xl font-semibold">Request deletion by email</h2>
			<p class="mb-6">
				If you can no longer sign in, email
				<a href="mailto:me@orellbuehler.ch" class="underline">me@orellbuehler.ch</a> from the address
				associated with your account and your account will be deleted within 30 days.
			</p>

			<h2 class="mb-3 mt-8 text-xl font-semibold">What gets deleted</h2>
			<p class="mb-3">
				All data stored for your account is permanently removed from the server, including:
			</p>
			<ul class="mb-6 list-disc space-y-1 pl-6">
				<li>Account information (name, email)</li>
				<li>Food diary entries, custom foods, recipes and uploaded images</li>
				<li>Weight, sleep and supplement logs</li>
				<li>Workouts, your own exercises and training plans</li>
				<li>
					Day notes, water and activity calories, including those imported from Apple Health or
					Health Connect
				</li>
				<li>Goals, preferences and sessions</li>
			</ul>
			<p class="mb-6">
				No data is retained after deletion. Data stored only on your device (in the mobile apps'
				local-only mode) is under your control and can be removed by uninstalling the app.
			</p>

			<p class="mb-6">
				See the <a href="/privacy" class="underline">privacy policy</a> for details on what data Bissbilanz
				stores.
			</p>
		</Prose>
	</div>
</PublicShell>
