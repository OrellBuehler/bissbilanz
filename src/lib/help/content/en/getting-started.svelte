<script lang="ts">
	import HelpShot from '$lib/components/help/HelpShot.svelte';
</script>

<h2>Set your daily goals</h2>
<p>
	Open <strong>Goals</strong> (in the apps <strong>More › Daily goals</strong>) and set your
	calories for a day, then how they split into protein, carbs and fat. Every day, chart and
	suggestion is measured against these numbers. You can change them at any time. If you don't know
	how many calories you need, start with a guess and let the
	<a href="/help/goals-maintenance">maintenance calculator</a> work it out from your own data after a
	few weeks.
</p>

<h2>Log your first meal</h2>
<p>
	<strong>Today</strong> is where you land. Tap the plus next to a meal, pick a food, and it's logged.
</p>

<HelpShot
	name="today"
	alt="The Today screen with calories left, macros and the meals of the day"
	marks={['left', 'macros', 'add', 'log', 'days', 'layout', 'more']}
>
	<li>
		<strong>What's left.</strong> The calories you can still eat today. You can show the calories
		eaten or the budget instead: Settings › Personalization › <strong>Big number on Today</strong>.
	</li>
	<li><strong>Macros.</strong> Eaten so far against your goals, in grams.</li>
	<li><strong>Plus next to a meal.</strong> Logs straight into that meal.</li>
	<li>
		<strong>Log food.</strong> The same sheet, from anywhere in the app. On a computer it's the black
		button at the side.
	</li>
	<li><strong>Arrows.</strong> Go to an earlier day to check it or fill it in.</li>
	<li><strong>Layout.</strong> Choose what Today shows.</li>
	<li><strong>More.</strong> Everything that has no tab of its own, and the settings.</li>
</HelpShot>

<p>
	Nothing in your food database yet? Scan a barcode or search from the same sheet, see
	<a href="/help/scanning">Scanning</a>.
</p>

<h2 id="layout">Make Today yours</h2>
<p>
	Today can show more than your meals: a calorie chart, favorites, recipe suggestions, supplements,
	weight, sleep, fasting, water, activity and a note for the day. Open the layout with the sliders
	icon on Today, or on the web under Settings › Personalization ›
	<strong>Dashboard layout</strong>.
</p>

<HelpShot
	name="dashboard-layout"
	alt="The dashboard layout: How was it? at the top, then the sections with switches and handles"
	marks={['question', 'switch', 'order']}
>
	<li>
		<strong>How was it?</strong> The question about yesterday's biggest unrated meal. It always sits at
		the top; switch it off if you do not want to be asked.
	</li>
	<li><strong>Switch.</strong> Shows or hides a section.</li>
	<li><strong>Handle.</strong> Drag it to change the order.</li>
</HelpShot>

<h2>Find your way around</h2>
<p>
	On a computer everything is in the list on the left. On a phone, the bar at the bottom has the
	pages you use most and <strong>More</strong> has the rest:
</p>
<ul>
	<li>
		<strong>Today, Meal plan, Shopping list, Favorites, History</strong>: what you eat, day by day.
	</li>
	<li>
		<strong>Foods, Recipes, Recipe suggestions, Supplements, Fasting, AI tasks</strong>: what you
		can log.
	</li>
	<li>
		<strong>Insights, Goals, Weight, Sleep, Maintenance</strong>: how it's going.
	</li>
	<li><strong>Help, Settings</strong>: this help center and your preferences.</li>
</ul>
<p>
	In the Android app you choose the tabs yourself under More › <strong>Navigation tabs</strong>.
</p>

<h2>Protect your account</h2>
<p>
	On the web, Settings › <strong>Sign-in and security</strong> lists how you can sign in. There you connect
	another provider, add a passkey, or turn on two-factor sign-in with an authenticator app.
</p>
