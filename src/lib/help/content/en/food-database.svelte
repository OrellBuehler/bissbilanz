<script lang="ts">
	import { Badge } from '$lib/components/ui/badge/index.js';
	import HelpShot from '$lib/components/help/HelpShot.svelte';
</script>

<h2>Why you build your own database</h2>
<p>
	Bissbilanz doesn't drop you into a catalogue of millions of half-correct entries. You build your
	own list instead. Every food you add once is yours, with your serving size and the values from the
	packaging you actually bought, and it's a tap away from then on. Scanning and the food databases
	fill in that first entry for you. After a couple of weeks, most of what you eat is in your list.
</p>
<p>
	The quickest way to build it up is an <a href="/help/ai-assistant">AI assistant</a>: describe what
	you ate, and it creates the foods and recipes and logs the entries for you.
</p>

<HelpShot
	name="foods"
	alt="The Foods page with search, tabs and the list of foods"
	marks={['duplicates', 'menu', 'create', 'search', 'tabs', 'log']}
>
	<li>
		<strong>Duplicate foods.</strong> Shows foods that look like the same product. On the web it's in
		the menu next to it.
	</li>
	<li>
		<strong>Menu.</strong> Select several foods at once, share foods with someone else as a package,
		or import one. On the web you also
		<a href="/help/import-export">import foods from a CSV file</a> here.
	</li>
	<li><strong>Plus.</strong> Creates a food or a recipe.</li>
	<li><strong>Search.</strong> By name, brand or label.</li>
	<li>
		<strong>Tabs.</strong> All foods, what you logged recently, your favorites, and what you rated.
	</li>
	<li><strong>Plus in a row.</strong> Logs the food right away.</li>
</HelpShot>

<h2>A food's own page</h2>
<p>Tap a food to see everything about it.</p>

<HelpShot
	name="food"
	alt="A food's page with calories, macros, rating and nutrients"
	marks={['favorite', 'edit', 'rating', 'log']}
>
	<li><strong>Heart.</strong> Makes it a favorite.</li>
	<li>
		<strong>Edit.</strong> Name, brand, serving size, nutrition, barcode, labels and photo.
	</li>
	<li><strong>Rating.</strong> One to five stars and a note.</li>
	<li><strong>Log.</strong> Choose the amount and add it to the meal.</li>
</HelpShot>

<p>
	A value looked wrong after a scan? Edit the food and fix it. Only your copy changes, and the days
	on which you already logged it are corrected with it. If a product has a new recipe and the old
	values were right, create a new food instead.
</p>

<h2>Duplicates and merging</h2>
<p>
	The same food ended up in your list twice? Bissbilanz points out likely duplicates on the Foods
	page. Pick the one to keep, and every entry, recipe and favorite of the other one moves over
	before it's removed. To merge two foods it didn't find, open one and choose
	<strong>Merge into…</strong> in its menu.
</p>

<h2>Labels</h2>
<p>
	Labels are short English words for what a food physically is, such as <em>banana</em>,
	<em>bread</em> or <em>bottle</em>, even if its name is in German. They make search smarter:
	searching "bread" finds a food named "Vollkornbrot" once it has the label. They also tell the
	<a href="/help/meal-plan">meal plan</a> what counts as vegetables, legumes or meat. Scanning a barcode
	fills them in from the product's category, and you can change them when you edit the food.
</p>
<p class="flex items-center gap-2 text-sm text-muted-foreground">
	<Badge variant="outline">iPhone</Badge>
	<span>
		Visual Intelligence can also match what the camera sees to a labelled food in your database, see
		<a href="/help/mobile-extras">iPhone &amp; Android extras</a>.
	</span>
</p>

<h2>Photos</h2>
<p>
	Add a photo when you edit a food. It shows up next to the food everywhere it's listed, which makes
	the right one faster to find than reading names.
</p>
