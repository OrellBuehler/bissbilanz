<script lang="ts">
	import { Badge } from '$lib/components/ui/badge/index.js';
	import HelpShot from '$lib/components/help/HelpShot.svelte';
</script>

<h2>Daily goals</h2>
<p>
	Set a calorie goal for the day and split it into protein, carbs and fat. Today, the calendars and
	the insights compare every day against these numbers. On the web this is the
	<strong>Goals</strong> page, in the apps <strong>More › Daily goals</strong>.
</p>

<HelpShot
	name="goals"
	alt="The daily goals with calories, macro sliders, reference values and activity calories"
	marks={['calories', 'macros', 'save', 'reference', 'workouts']}
>
	<li><strong>Calories.</strong> Your goal for a day.</li>
	<li>
		<strong>Macros.</strong> Split the calories into protein, carbs and fat. Together they have to make
		up 100%. Fiber has its own goal.
	</li>
	<li><strong>Save.</strong> Nothing changes before you tap it.</li>
	<li>
		<strong>Reference values.</strong> The recommended amounts of vitamins and minerals the
		<a href="/help/insights">insights</a> compare with: from the US, from Switzerland, or your own. On
		the web it's in Settings.
	</li>
	<li><strong>Activity.</strong> Gives you more to eat on active days, see below.</li>
</HelpShot>

<p>
	You can also set a target weight with a date. The
	<a href="/help/body-tracking">Weight</a> page then shows how far it is and when you get there if you
	go on like this.
</p>

<h2 class="mb-3 mt-8 text-xl font-semibold">Crediting activity calories</h2>
<p class="mb-6">
	<strong>Increase goals by activity calories</strong>, on the same page, gives you more to eat on
	days you were active. Protein, carbs, fat and fiber rise in the same proportion, so your split
	stays the same.
	<strong>Credit percentage</strong> sets how much of the burned calories counts: at 50%, 400 kcal burned
	add 200 kcal. If your goal comes from your maintenance calories, your usual training is already in it,
	so take a lower share.
</p>
<p>
	Everything that shows a day's budget uses the raised one: Today, past days, the Log food sheet,
	recipe suggestions, the widgets and the watch. Today also says how much was added, for example
	"+200 activity". Goal adherence and the calendars measure each day against its own raised goal.
	The maintenance calories don't change: they come from what you ate and how your weight moved.
</p>
<h3 class="flex items-center gap-2">
	Activity from your phone
	<Badge variant="outline">iPhone</Badge>
	<Badge variant="outline">Android</Badge>
</h3>
<p>
	The apps can fill in a day's activity calories from Apple Health or Health Connect: only those of
	your workouts, or all active energy including everyday movement (<strong>What counts</strong> in
	the health settings). On the web, you enter them in a day's <strong>activity</strong> section. The value
	is saved with the day, so every device sees the same budget. A value you entered yourself is never replaced
	by an import.
</p>

<h2>Maintenance calories</h2>
<p>
	The <strong>Maintenance</strong> page works out how many calories you need to keep your weight. It doesn't
	use a formula with your age and height, but what you logged and how your weight moved: if you ate 2000
	kcal a day and lost weight, you burn more than 2000.
</p>

<HelpShot
	name="maintenance"
	alt="The maintenance calculator with its result and range"
	marks={['period', 'ratio', 'result', 'range']}
>
	<li>
		<strong>Period.</strong> How many weeks to look back. Four or more give a steadier result than two.
		On the web you can also pick the dates.
	</li>
	<li>
		<strong>Muscle and fat.</strong> How much of the weight change was muscle. It matters because a kilo
		of fat holds about four times the energy of a kilo of muscle. If you don't know, leave it at 30 and
		70%.
	</li>
	<li><strong>Result.</strong> What you burned per day, on average.</li>
	<li>
		<strong>Likely between.</strong> How sure the result is. The more often you weigh yourself, the narrower
		it gets.
	</li>
</HelpShot>

<p>
	The estimate is only as good as your log. A warning appears when too many days have no food
	logged. Calculate it again every few weeks, because what you burn changes with your weight. The
	studies behind it are listed in
	<a href="/help/insights#studies">Insights &amp; statistics</a>.
</p>
