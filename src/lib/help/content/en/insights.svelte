<script lang="ts">
	import { Badge } from '$lib/components/ui/badge/index.js';
	import HelpShot from '$lib/components/help/HelpShot.svelte';
	import Study from '$lib/components/help/Study.svelte';
</script>

<h2>Finding your way</h2>
<p>
	<strong>Insights</strong> shows how you have been eating, how your weight moves, how you sleep, and
	how these hang together.
</p>

<HelpShot
	name="insights"
	alt="The Insights page with range, tabs and the trends of the last 30 days"
	marks={['range', 'tabs', 'collapse']}
>
	<li><strong>Range.</strong> The last 7, 30 or 90 days, for the whole page.</li>
	<li>
		<strong>Tabs.</strong> An overview first, then nutrition, weight and sleep in detail.
	</li>
	<li><strong>Section title.</strong> Tap it to fold a section you don't need.</li>
</HelpShot>

<h2>Reading a card</h2>
<p>
	Most cards need regular logging before they say anything, and the ones about weight and sleep need
	weigh-ins and nights. A card with two days behind it shows chance, not a pattern. Give it a few
	weeks. When a card says two things go together, it doesn't say that one causes the other.
</p>

<h2 class="flex items-center gap-2">
	Pinning a card to Today
	<Badge variant="outline">Web</Badge>
</h2>
<p>
	There is a card you look at often? Tap its pin, and it shows up on Today. You can pin up to six.
</p>

<h2>Vitamins and minerals</h2>
<p>
	<strong>Nutrient Adequacy</strong> compares what you eat with recommended amounts. Which ones is
	up to you, in Settings › <strong>Reference values</strong>: the US ones, the Swiss ones, or your
	own. Many foods don't come with vitamins and minerals on the label. When too much is unknown, the
	card says so instead of calling you short.
</p>

<h2>Year in review</h2>
<p>
	On 31 December, your year opens as a story: what you logged most, how your weight moved, your
	longest streak and more. It needs at least 60 logged days. You find it on Today until the end of
	January, and later in the Insights overview. At the end you can make a picture to share, and you
	choose what's on it.
</p>

<h2 id="studies">The studies behind the insights</h2>
<p>
	Some insights rely on published research or official tables. These are the ones we use, and what
	we take from them. Everything else, such as Food &amp; Sleep, Meal Timing &amp; Weight or Weekday
	vs Weekend, only compares your own days with each other. No study stands behind those.
</p>

<h3>Maintenance calories and the estimated TDEE</h3>
<p>
	What you burn is worked out from what you ate and how your weight moved. How exact that can be,
	and why it takes about four weeks of weigh-ins, comes from the first paper. The 7,700 kcal for a
	kilo of weight come from the second, which also shows that the number fits heavier people better
	than lean ones.
</p>
<ul>
	<Study id="energy-intake" />
	<Study id="energy-per-kg" />
</ul>

<h3>Weight Forecast</h3>
<p>
	The curve flattens over time, because a lighter body burns less: about 22 kcal a day less for
	every kilo lost.
</p>
<ul>
	<Study id="energy-imbalance" />
</ul>

<h3>Protein per day</h3>
<p>
	The band from 1.2 to 2.2 g per kilo of body weight, with most of the benefit at about 1.6 g for
	people who lift weights.
</p>
<ul>
	<Study id="protein-strength" />
	<Study id="protein-muscle" />
</ul>

<h3>Caffeine &amp; Sleep</h3>
<p>
	In the trial, 100 mg of caffeine up to 4 hours before bed didn't disturb sleep, while 400 mg did
	even 12 hours before. What we suggest for amounts in between is an estimate, based on both papers.
</p>
<ul>
	<Study id="caffeine-trial" />
	<Study id="caffeine-review" />
</ul>

<h3>Nutrient Adequacy, and the sodium limit</h3>
<p>
	The recommended amounts for the reference values you choose. The Swiss page isn't available in
	English. For the Swiss values, the amount below which an intake is called too low comes from the
	European Food Safety Authority.
</p>
<ul>
	<Study id="reference-us" />
	<Study id="reference-ch" />
	<Study id="reference-efsa" />
</ul>

<h3>Omega-6/3 Ratio</h3>
<p>
	The card shows your ratio without a verdict. FAO and WHO, EFSA and the Nordic countries set no
	target for it, and the American Heart Association found that eating less omega-6 would sooner harm
	the heart than help it. So each of the two is compared with its own recommended amount.
</p>
<ul>
	<Study id="omega-aha" />
	<Study id="omega-fao" />
	<Study id="omega-efsa" />
	<Study id="omega-nordic" />
</ul>

<h3>Inflammatory Index</h3>
<p>
	How each nutrient counts, and the average intake yours is compared with. We can only include the
	nutrients your foods have values for, so the score is rougher than in the paper.
</p>
<ul>
	<Study id="inflammatory-index" />
</ul>

<h3>Food Processing</h3>
<p>The four NOVA groups, from unprocessed to ultra-processed.</p>
<ul>
	<Study id="ultra-processed" />
</ul>

<h3>Thermic Effect</h3>
<p>
	How much of the energy goes into digestion: a lot for protein, less for carbs, hardly any for fat.
</p>
<ul>
	<Study id="thermogenesis" />
</ul>

<h3>Balance in the meal plan</h3>
<p>
	How much of each food group belongs in a week. See
	<a href="/help/meal-plan">Meal plan &amp; shopping list</a>.
</p>
<ul>
	<Study id="diet-ch" />
</ul>

<p>
	None of this replaces advice from a doctor or a dietitian, above all if you are ill, pregnant or
	have had an eating disorder.
</p>
