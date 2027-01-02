<script lang="ts">
	import Seo from '$lib/components/Seo.svelte';
	import PublicShell from '$lib/components/public/PublicShell.svelte';
	import PublicTitle from '$lib/components/public/PublicTitle.svelte';
	import Prose from '$lib/components/public/Prose.svelte';
	import NumText from '$lib/components/ledger/NumText.svelte';
	import * as m from '$lib/paraglide/messages';
</script>

<Seo title={m.seo_privacy_title()} description={m.seo_privacy_description()} path="/privacy" />

<PublicShell>
	<div class="mx-auto max-w-5xl px-6 pt-12 pb-16 md:pt-16">
		<PublicTitle title={m.privacy_page_title()}>
			<p class="type-label text-ink-secondary">
				<NumText text={m.privacy_effective_date({ date: 'January 2, 2027' })} />
			</p>
		</PublicTitle>
		<Prose class="mt-10">
			<p class="mb-6">
				Bissbilanz is a personal calorie and macro tracking app built by a solo hobbyist developer.
				This policy explains what data the app collects, how it is used, and how you can control it.
				It covers the web app at bissbilanz.orellbuehler.ch and the Bissbilanz apps for Android and
				iOS (including the widgets and the Apple Watch app).
			</p>

			<h2 class="mb-3 mt-8 text-xl font-semibold">Who is responsible</h2>
			<p class="mb-6">
				The data controller is Orell Bühler, Switzerland. For any privacy question or request,
				contact
				<a href="mailto:me@orellbuehler.ch" class="underline">me@orellbuehler.ch</a>.
			</p>

			<h2 class="mb-3 mt-8 text-xl font-semibold">What data is collected</h2>
			<p class="mb-3">When you use Bissbilanz with an account, the app stores the following:</p>
			<ul class="mb-6 list-disc space-y-1 pl-6">
				<li>
					<strong>Account information:</strong> Your name, email address and profile picture, provided
					by the sign-in provider you choose (Infomaniak, Google or Apple). For every provider you connect,
					the app also stores the account identifier that provider uses for you, so it can recognize you
					on the next sign-in.
				</li>
				<li>
					<strong>Passkeys and two-factor sign-in (optional):</strong> If you add a passkey, its public
					key, the name you give it and when it was last used. Your fingerprint, face or device PIN never
					leaves your device. If you turn on two-factor sign-in, the key your authenticator app makes
					its codes from (encrypted) and your recovery codes (as hashes). They are deleted when you remove
					the passkey, turn two-factor sign-in off or delete your account.
				</li>
				<li>
					<strong>Food entries:</strong> What you ate, including calories, macronutrients (protein, carbs,
					fat, fiber) and optional extended nutrients, organized by meal and date.
				</li>
				<li>
					<strong>Custom foods, recipes and supplements:</strong> Any foods, recipes or supplements you
					create, including photos you attach to them.
				</li>
				<li><strong>Daily goals and preferences:</strong> Your targets and app settings.</li>
				<li><strong>Weight logs:</strong> Weight entries you record over time.</li>
				<li><strong>Sleep logs:</strong> Bedtime, wake time and sleep quality you record.</li>
				<li>
					<strong>Fasting:</strong> Whether you marked a day as a fasting day, and the start and end times
					of fasts you track.
				</li>
				<li>
					<strong>Workouts:</strong> If you switch on training, the workouts you log: exercises, sets,
					weights, repetitions, times, distance, how hard it felt and your notes, including a note about
					pain if you write one, and the exercises, plans, goals and range of motion checks you create.
					Your body weight is copied into a workout to estimate its calories.
				</li>
				<li>
					<strong>Meal photos for AI estimation:</strong> If you use the AI meal estimation feature, the
					photo you submit is stored with the task while it is pending. It is deleted automatically 30
					days after you log or dismiss the meal, or 30 days after the latest message of a conversation
					with Claude about it, whichever is later.
				</li>
				<li>
					<strong>Replies to Claude:</strong> If you reply to a meal Claude logged for you, your messages
					and Claude's answers are stored with that task and deleted together with it.
				</li>
				<li>
					<strong>Assistant chats:</strong> If you chat with the assistant, your messages, the photos
					you attach, the assistant's answers and a record of what it looked up or changed are stored
					until you delete the conversation or your account. They are part of your data export.
				</li>
			</ul>
			<p class="mb-6">
				The app does not collect location data, advertising identifiers, or contact lists.
			</p>

			<h2 class="mb-3 mt-8 text-xl font-semibold">Camera</h2>
			<p class="mb-6">
				The mobile apps use the camera to scan barcodes and to read nutrition labels. Barcode and
				label recognition run on your device; camera frames are not uploaded. Only a scanned barcode
				number is sent to the server (and to Open Food Facts, see below) to look up the product.
				Photos you explicitly take for foods, recipes or AI meal estimation are uploaded to the
				server.
			</p>

			<h2 class="mb-3 mt-8 text-xl font-semibold">Microphone and voice input (iOS)</h2>
			<p class="mb-6">
				On iOS you can speak a meal description or a chat message instead of typing it. The app then
				uses the microphone and Apple's speech recognition, which in Bissbilanz always runs on your
				device: the audio is not recorded, stored or sent anywhere. On iOS 26 and later, the first
				time you use voice input in a language, your iPhone may download Apple's speech model for it
				from Apple; that download contains none of your data. On earlier iOS versions the app only
				uses speech recognition your device can do offline; where it cannot, voice input is not
				available. Only the resulting text, which you can edit, is used, exactly like text you type
				(see AI meal estimation and Assistant chat below). The dictation key on the keyboard and
				dictation on the Apple Watch are Apple's own features and follow Apple's privacy policy.
			</p>

			<h2 class="mb-3 mt-8 text-xl font-semibold">Local-only mode on mobile</h2>
			<p class="mb-6">
				The Android and iOS apps can be used without an account. In that mode your data stays in the
				app's local database on your device and nothing is sent to the Bissbilanz server. On iOS,
				the local database is mirrored to your private iCloud database so it is available on your
				other Apple devices; Bissbilanz cannot access it. Barcode and food searches are sent
				directly to Open Food Facts, and crash reports are still sent to Sentry (see below). If you
				later sign in, your local data is migrated to your account once.
			</p>

			<h2 class="mb-3 mt-8 text-xl font-semibold">Apple Health (iOS)</h2>
			<p class="mb-6">
				On iOS you can optionally connect Apple Health to import weight, sleep and activity calories
				into your log and to write your logged weight, sleep, nutrition and water back to Health.
				Nutrition is written per meal, with its name and the time you ate it. For activity the app
				reads your workouts and your active energy, adds up per day either the workouts' energy or
				all of it, as you choose, and keeps only that daily total as the day's activity calories,
				marked as coming from Apple Health. Workouts are never written to Health. The app reads what
				you chose to import when you open it and when Health has new data, also while the app is
				closed. Health data is read and written only on your device with your permission; imported
				values become normal entries in your log. Bissbilanz never shares Health data with third
				parties and does not use it for advertising.
			</p>

			<h2 class="mb-3 mt-8 text-xl font-semibold">Health Connect (Android)</h2>
			<p class="mb-3">
				On Android you can optionally connect Health Connect. Bissbilanz only accesses it after you
				grant the individual permissions in the Health Connect permission dialog, and you can revoke
				them at any time in Health Connect or in Android settings. The app requests:
			</p>
			<ul class="mb-3 list-disc space-y-1 pl-6">
				<li>
					<strong>Weight (read and write):</strong> to import your weight into your log and to write weight
					you log in Bissbilanz back to Health Connect.
				</li>
				<li>
					<strong>Sleep (read and write):</strong> to import your sleep sessions into your log and to
					write sleep you log in Bissbilanz back to Health Connect.
				</li>
				<li>
					<strong>Nutrition (write only):</strong> to write your meals, with the time you ate them, their
					calories and macronutrients and any other nutrients you switch on, back to Health Connect. Bissbilanz
					never reads nutrition data written by other apps.
				</li>
				<li>
					<strong>Reading in the background:</strong> to import the weight, sleep and activity you chose
					about once an hour while the app is closed. It is off until you switch on "Import in the background",
					and without it the app reads Health Connect only while it is open.
				</li>
				<li>
					<strong>Hydration (write only):</strong> to write the day's total of your water counter to Health
					Connect. Bissbilanz never reads water written by other apps.
				</li>
				<li>
					<strong>Exercise and active calories burned (read only):</strong> to find your workouts and
					add up per day the active calories burned during them or, if you choose so, all active calories
					of the day. Only that daily total is kept, as the day's activity calories, marked as coming
					from Health Connect. Bissbilanz never writes workouts to Health Connect.
				</li>
			</ul>
			<p class="mb-6">
				Health Connect data is used only to show you your own weight, sleep, nutrition, water and
				activity calories inside the app and, if you switch that on, to raise a day's goals by a
				share of those calories. Values you import become normal entries in your log and are stored
				the same way as entries you type in yourself; they are deleted when you delete the entry or
				your account. Health Connect data is never sold, never used for advertising, never shared
				with third parties, and never sent to Sentry or any analytics service. If you revoke the
				permissions, the app stops reading and writing immediately; entries already imported stay in
				your log until you delete them.
			</p>

			<h2 class="mb-3 mt-8 text-xl font-semibold">How your data is used</h2>
			<p class="mb-3">
				Your data is used solely to provide the food tracking functionality of the app: showing you
				what you ate, calculating your daily totals, charting trends, and tracking your progress
				against your goals.
			</p>
			<p class="mb-6">
				Your data is never sold, never used for advertising, and never shared with third parties
				except the services listed below.
			</p>

			<h2 class="mb-3 mt-8 text-xl font-semibold">AI assistants (optional)</h2>
			<p class="mb-6">
				You can connect an AI assistant of your choice to your account via the Model Context
				Protocol (MCP). This only happens if you explicitly authorize it; the assistant then
				accesses your data with a token you can revoke at any time. What the assistant's provider
				does with data it reads is governed by that provider's own privacy policy.
			</p>
			<p class="mb-6">
				When you connect Claude or ChatGPT, the data the connector requests for your conversation
				(for example your food log, goals, weight, sleep or supplements, and meal photos you queued
				for the assistant) is processed by that provider, Anthropic or OpenAI respectively, under
				its own terms and privacy policy. Bissbilanz only sends what the assistant asks for through
				the tools you authorized, and stops as soon as you revoke the connection.
			</p>

			<h2 class="mb-3 mt-8 text-xl font-semibold">
				AI logging on the Bissbilanz server (optional)
			</h2>
			<p class="mb-6">
				If server-side AI processing is available for your account and you choose it in settings to
				process the meals you queue, the Bissbilanz server sends each queued meal to the provider of
				the AI model set up for your account to have it logged: your description, the photos you
				attached, its date, time and meal type, your language, time zone and meal type names, and
				the entries from your own foods and recipes that the model looks up for it (names, serving
				sizes and nutrition values). When you reply to a meal it logged, your reply, the earlier
				conversation and that meal's diary entries and foods are sent as well, so it can correct
				them. For queued meals and replies, nothing else from your account, such as your weight,
				sleep or goals, is sent. You can choose another processor at any time. Which provider
				receives the data is described below under "AI model providers".
			</p>

			<h2 class="mb-3 mt-8 text-xl font-semibold">Assistant chat (optional)</h2>
			<p class="mb-6">
				If the assistant is available for your account and you use the assistant chat, the
				Bissbilanz server sends the provider of the AI model set up for your account (see "AI model
				providers" below) everything you write or attach in that chat, the earlier messages of the
				conversation, your language, time zone and the day you have open, and whatever data from
				your account the assistant looks up to answer you. Depending on what you ask, that can be
				any of your data: food entries, foods, recipes, goals, weight, sleep, supplements, fasts,
				reminders, meal types, app settings, day notes, statistics and the details of what it
				changes for you. To answer, the assistant can also look products up in Open Food Facts and
				look foods up in the Swiss Food Composition Database and USDA FoodData Central, and with a
				Claude model it can search the web. The assistant only acts on your account. These changes
				wait for your confirmation: deleting, merging foods, copying a day, removing a supplement
				log, changing the nutrition, serving size or photo of a food that is logged (directly or as
				an ingredient of a logged recipe), replacing or removing the photo of any food or recipe,
				clearing a day's note, water or activity details or all the labels the assistant gave a food
				or recipe, changing a recipe's ingredients or steps (or the servings or cooked weight of a
				recipe that has diary entries), changing a supplement's ingredients, replacing the time
				windows for favourites, removing visible nutrients or pinned insights, anything the
				assistant wants to force, and every change after the first ten in one answer. You can turn
				this confirmation off for single kinds of changes or for all of them in the chat approvals;
				the assistant then makes them at once. Photos you attach are copied into the chat, and the
				conversations and their photos stay stored until you delete them.
			</p>

			<h2 class="mb-3 mt-8 text-xl font-semibold">AI model providers</h2>
			<p class="mb-6">
				The administrator chooses the AI models for each account, and can choose separate ones for
				queued meals. With more than one, the next model takes over when the one before it cannot
				answer, for example because its provider is down. The data described in the two sections
				above goes to the providers of those models, and nowhere else:
			</p>
			<ul class="mb-6 list-disc space-y-2 pl-6">
				<li>
					For a Claude model, to Anthropic, which processes it under its commercial terms and
					<a href="https://www.anthropic.com/legal/privacy" class="underline">privacy policy</a>.
				</li>
				<li>
					For a model from another provider (for example OpenAI, Google, Mistral or DeepSeek), to
					OpenRouter, a service that forwards each request to a provider of that model. Bissbilanz
					asks OpenRouter to use only providers that do not store the data or use it for training.
					OpenRouter processes the data under its
					<a href="https://openrouter.ai/privacy" class="underline">privacy policy</a>, and the
					provider of the model under its own terms.
				</li>
			</ul>

			<h2 class="mb-3 mt-8 text-xl font-semibold">AI meal estimation (iOS)</h2>
			<p class="mb-3">
				The iOS app can estimate a meal's calories and macros from a description or photos using
				Apple Intelligence. Where your device supports it, this runs entirely on your device and
				nothing leaves it.
			</p>
			<p class="mb-3">
				If on-device estimation isn't available on your device, or can't produce a usable estimate,
				the app can use Apple's
				<a href="https://security.apple.com/blog/private-cloud-compute/" class="underline"
					>Private Cloud Compute</a
				>
				instead. Your description, any photos you attached, and the foods from your own food database
				that match them (name, serving size and nutrition values) are then sent to Apple's servers to
				produce the estimate. Apple processes this data only to answer that request, does not store it,
				and does not make it accessible to anyone, including Apple and the developer. Voice logging on
				the Apple Watch always uses Private Cloud Compute, since the watch has no on-device model; it
				sends only what you dictated.
			</p>
			<p class="mb-6">
				Estimates made with Private Cloud Compute are labeled as such in the app, and you can turn
				it off at any time under Settings → AI Estimation.
			</p>

			<h2 class="mb-3 mt-8 text-xl font-semibold">Notifications</h2>
			<p class="mb-6">
				The mobile apps can show local notifications — for example an ongoing notification or Live
				Activity while a fast is running, or a reminder to log your weight, a meal, your sleep, or
				take a supplement. These are generated on your device; no push service is used and no
				notification content leaves your phone.
			</p>
			<p class="mb-6">
				On iOS 26 and later, the server can refresh the iOS app's Home Screen and Lock Screen
				widgets when your data changes on the web, on another device or through an assistant. For
				this the app stores a widget push token (an address Apple's push service issues for the
				widgets on your device) with your account, and the server sends Apple a message that only
				says the widgets' data changed; none of your data is in it. The widgets then load the day's
				totals from the server with a sign-in of their own that can only read them (and remove this
				device's registration). The token is deleted when you sign out (if your phone is offline at
				that moment, the next time the app reaches the server), when you delete your account, when
				Apple reports it no longer valid, and after 60 days without the app checking in. An account
				keeps the registrations of its 10 most recently used devices.
			</p>
			<p class="mb-6">
				If you enable reminders in the web app (including when it's installed to your home screen),
				it uses your browser's Web Push service to deliver them, which requires storing a delivery
				endpoint and keys for your browser install. The reminder text is encrypted before it is
				sent, so the push service that relays it cannot read it.
			</p>

			<h2 class="mb-3 mt-8 text-xl font-semibold">How your data is stored</h2>
			<p class="mb-6">
				All data is stored on a self-hosted PostgreSQL database located in Europe (Switzerland). The
				server is maintained by the developer. Data is transmitted over encrypted connections
				(HTTPS).
			</p>

			<h2 class="mb-3 mt-8 text-xl font-semibold">Third-party services</h2>
			<p class="mb-3">Bissbilanz uses the following external services:</p>
			<p class="mb-3">
				You pick which sign-in provider to use, and only that provider is involved in your sign-in —
				the others receive nothing. Signing in tells the provider that you use Bissbilanz; it never
				gives the provider access to your food log or any other data in the app. You can link
				several providers to the same account, and disconnect any of them again, under Security in
				settings.
			</p>
			<ul class="mb-6 list-disc space-y-2 pl-6">
				<li>
					<strong>Infomaniak (sign-in):</strong> Infomaniak's OpenID Connect service. Infomaniak
					provides your name, email address and profile picture to the app. Infomaniak is a Swiss
					company subject to Swiss data protection law. Their privacy policy is available at
					<a href="https://www.infomaniak.com/en/legal/confidentiality" class="underline"
						>infomaniak.com</a
					>.
				</li>
				<li>
					<strong>Google (sign-in):</strong> Sign in with Google. Google provides your name, email
					address and profile picture to the app. No other Google service is used, and the app never
					accesses your Gmail, Drive or contacts. Their privacy policy is available at
					<a href="https://policies.google.com/privacy" class="underline">policies.google.com</a>.
				</li>
				<li>
					<strong>Apple (sign-in):</strong> Sign in with Apple. Apple provides your email address,
					and your name only the first time you authorize the app. If you choose “Hide My Email”,
					Apple passes on a private relay address instead of your real one, and that relay address
					is the only one Bissbilanz ever sees. In the iOS app this runs natively on your device; on
					the web and on Android it goes through Apple's sign-in page. Their privacy policy is
					available at
					<a href="https://www.apple.com/legal/privacy/" class="underline">apple.com</a>.
				</li>
				<li>
					<strong>Apple Push Notification service (widget updates, iOS):</strong> Receives the
					widget push token of your device and a signal that your widgets' data changed, so iOS
					reloads them. No personal data and none of your entries are sent. Apple's privacy policy
					is available at
					<a href="https://www.apple.com/legal/privacy/" class="underline">apple.com</a>.
				</li>
				<li>
					<strong>Open Food Facts (product lookups):</strong> When you scan a barcode or search the
					Open Food Facts database, the barcode number or your search terms are sent to the Open
					Food Facts API. When Claude creates a food with a barcode for a meal you queued, the
					server looks that barcode up in Open Food Facts automatically to add its Nutri-Score,
					ingredients and other product details. No personal data is sent. Open Food Facts is a
					nonprofit open data project. Their privacy policy is available at
					<a href="https://world.openfoodfacts.org/privacy" class="underline"
						>world.openfoodfacts.org</a
					>.
				</li>
				<li>
					<strong>Swiss Food Composition Database (nutrient lookups):</strong> When you search for a
					food in the app, run Enhance Foods, or when a meal you queued for AI logging, the in-app
					assistant or an AI assistant you connected over MCP looks a food up, the Bissbilanz server
					sends the food's name or your search terms (for example "Apfel") to the API of the Swiss
					Food Composition Database of the Federal Food Safety and Veterinary Office (FSVO). The
					server keeps the answers in a cache shared by all users, so most searches never leave it.
					The cache stores search terms without any account and deletes them after 30 days. No
					personal data or account identifier is sent. The database is public; its terms and privacy
					notice are available at
					<a href="https://naehrwertdaten.ch" class="underline">naehrwertdaten.ch</a>.
				</li>
				<li>
					<strong>USDA FoodData Central (nutrient lookups):</strong> When a meal you queued for AI
					logging is processed on the Bissbilanz server, or when the in-app assistant or an AI
					assistant you connected over MCP searches it for you, the Bissbilanz server looks foods up
					in this nutrient database. Every lookup sends a food name (for example "pear, raw") to the
					FoodData Central API of the U.S. Department of Agriculture. No personal data or account
					identifier is sent. FoodData Central is a public nutrient database whose data is in the
					public domain. Their privacy policy is available at
					<a href="https://www.usda.gov/privacy-policy" class="underline">usda.gov</a>. While
					researching nutrition facts for such a meal, the AI provider may also search the web and
					fetch third-party pages, such as a manufacturer's product page; those sites see a request
					from the AI provider, not from you.
				</li>
				<li>
					<strong>Sentry (crash reporting):</strong> The web, Android, Wear OS and iOS apps use
					Sentry to collect crash reports and error diagnostics, including device type, operating
					system version, and stack traces. On the Android and iOS apps, crash reports are linked to
					a persistent internal account identifier (not your name or email) so related reports can
					be grouped, and also include an on-device screenshot and view hierarchy of the screen you
					were using, which may show data such as your food log or weight. On the web app, crash
					reports are not linked to your account, and a screen recording is only captured when an
					error actually occurs, with all text, form inputs and images masked or blocked before it
					ever leaves your device. When the server answers the web app with an error (an HTTP 5xx
					status) or the app shows its error page, the web app also reports the status code, the
					request method, the page or API route with ids and query strings removed, whether the
					answer came from the app or from a proxy in front of it, and whether the browser was
					online. Sentry never receives your food entries, recipes or account credentials directly,
					and this data is never used for advertising. Their privacy policy is available at
					<a href="https://sentry.io/privacy/" class="underline">sentry.io</a>.
				</li>
			</ul>

			<h2 class="mb-3 mt-8 text-xl font-semibold">Web analytics</h2>
			<p class="mb-6">
				The web app uses a self-hosted instance of
				<a href="https://umami.is" class="underline">Umami</a> to count page visits. Umami is a privacy-focused
				analytics tool: it sets no cookies, stores no personal identifiers, and does not track you across
				sites. The aggregate data (page views, browser type, country) stays on the developer's own server
				and is used only to understand how the app is used. The Android, Wear OS and iOS apps contain
				no analytics — crash reporting via Sentry is the only diagnostic data they send.
			</p>
			<p class="mb-6">
				The web, Android and iOS apps tell the server which platform and app version they are, with
				every request. The server keeps a list of app versions and when each was last seen, not
				linked to you or your account, so the developer knows when an old version is no longer in
				use and can ask you to update. The platform and version are also attached to the error
				reports and request timings the server sends to Sentry, together with whether the request
				was signed in, but not who made it.
			</p>
			<p class="mb-6">
				The server also sends a technical log to Sentry, so the developer can find out why something
				failed. It has a line for each request that failed or took longer than a second (the kind of
				request without ids, its result and how long it took, the platform and app version, and
				whether it was signed in), for each cleanup job, for each start of the server, and for each
				outside service, such as a food database, that did not answer. It does not say who made a
				request, and it contains no IP address, food, search text, chat message, health data or
				password. If the Android or iOS app sends an error report about the same request, the two
				can be matched. Sentry deletes the log after 30 days.
			</p>

			<h2 class="mb-3 mt-8 text-xl font-semibold">Data retention and deletion</h2>
			<p class="mb-6">
				Your data is kept for as long as you have an account. You can delete your account and all
				associated data at any time from the settings screen of the web app or the mobile apps. When
				you delete your account, all of your data — including uploaded photos — is permanently
				removed from the database. See
				<a href="/account-deletion" class="underline">how to delete your account</a> for step-by-step
				instructions and an email fallback if you can no longer sign in.
			</p>

			<h2 class="mb-3 mt-8 text-xl font-semibold">Your rights</h2>
			<p class="mb-6">
				Under the GDPR and the Swiss Data Protection Act you have the right to access, correct,
				export and delete your personal data. Everything you record is visible and editable in the
				app itself; for anything else, contact
				<a href="mailto:me@orellbuehler.ch" class="underline">me@orellbuehler.ch</a>.
			</p>

			<h2 class="mb-3 mt-8 text-xl font-semibold">Children's privacy</h2>
			<p class="mb-6">
				Bissbilanz is not directed at children under the age of 13 and does not knowingly collect
				data from children.
			</p>

			<h2 class="mb-3 mt-8 text-xl font-semibold">Changes to this policy</h2>
			<p class="mb-6">
				If this policy changes, the updated version will be posted here with a new effective date.
				Since this is a small hobby project, changes will be rare.
			</p>

			<h2 class="mb-3 mt-8 text-xl font-semibold">Contact</h2>
			<p class="mb-6">
				For privacy requests, questions or bug reports, email
				<a href="mailto:me@orellbuehler.ch" class="underline">me@orellbuehler.ch</a>. See the
				<a href="/support" class="underline">support page</a> for what to include and how long a reply
				takes.
			</p>
		</Prose>
	</div>
</PublicShell>
