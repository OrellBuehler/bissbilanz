<script lang="ts">
	import HelpShot from '$lib/components/help/HelpShot.svelte';
</script>

<h2>Adding an entry</h2>
<p>
	Tap the plus next to a meal, or <strong>Log food</strong> from anywhere. The sheet opens with what you
	logged last, because most of us eat the same things again and again.
</p>

<HelpShot
	name="log-food"
	alt="The Log food sheet with search, tabs, suggestions and recent foods"
	marks={['meal', 'more', 'search', 'scan', 'tabs', 'fits', 'add']}
>
	<li><strong>Meal.</strong> Tap it to log to another meal.</li>
	<li>
		<strong>More ways to log.</strong> A quick entry, another day, or a photo for your
		<a href="/help/ai-assistant">AI assistant</a>.
	</li>
	<li>
		<strong>Search.</strong> Looks through your own foods by name, brand or label, and then through food
		databases.
	</li>
	<li><strong>Scan.</strong> Reads a barcode, see <a href="/help/scanning">Scanning</a>.</li>
	<li>
		<strong>Tabs.</strong> What you logged recently, your favorites, all foods, or your recipes.
	</li>
	<li>
		<strong>Fits what's left.</strong> Up to three of your own foods and recipes that fit the calories
		still open today, each with the amount that fits and the macro it helps most.
	</li>
	<li><strong>Plus.</strong> Logs one serving right away.</li>
</HelpShot>

<h3>Choosing the amount</h3>
<p>Tap the food instead of the plus to choose how much of it you had.</p>

<HelpShot
	name="log-amount"
	alt="A food in the Log food sheet, opened to choose the amount"
	marks={['amount']}
>
	<li>
		<strong>Amount.</strong> Minus and plus go in half servings, or tap the number to type one. The button
		next to it says how much that is, and the line below what it leaves for today. Tap the time to change
		when you ate it.
	</li>
</HelpShot>

<h3>Things you don't want to save</h3>
<p>
	For a restaurant meal, choose <strong>Quick entry</strong> under "More ways to log". Enter the calories
	and macros, or only a name and an estimate. It's logged without creating a food.
</p>

<h2>Editing and deleting entries</h2>
<p>Tap any logged entry to open it.</p>

<HelpShot
	name="edit-entry"
	alt="A logged entry, opened to edit it"
	marks={['delete', 'details', 'amount', 'save']}
>
	<li><strong>Delete.</strong> Removes the entry from the day.</li>
	<li><strong>Meal, date and time.</strong> Change one to move the entry.</li>
	<li><strong>Amount.</strong> Corrects how much it was.</li>
	<li><strong>Save.</strong> Keeps your changes.</li>
</HelpShot>

<h2>Copying a day</h2>
<p>
	Eating the same as a few days ago? Open the day you want to fill in <strong>History</strong>, then
	<strong>More actions › Copy from another day</strong>, and pick the day to copy. In the Android
	app,
	<strong>Copy from yesterday</strong> is at the top of a day. The entries are added to what's already
	there, nothing is overwritten.
</p>

<h2>Reminders</h2>
<p>
	Settings › <strong>Reminders</strong> nudges you to log a meal, your weight or your sleep, on the days
	and at the time you choose.
</p>

<h2>Favorites</h2>
<p>
	Tap the heart on a food or recipe to make it a favorite. Favorites have their own tab in the Log
	food sheet, their own page, and a section on Today that logs with one tap. In Settings you choose
	whether a favorite goes to a meal by the time of day, or whether you're asked each time.
</p>

<h2>Ratings</h2>
<p>
	Give a food or recipe one to five stars on its own page, with a note if you like: useful for ready
	meals you want to order again, or never again. Tap the same star once more to clear the stars, or
	<strong>Remove</strong> to take away stars and note. The <strong>Rated</strong> tab under Foods
	lists everything you rated, best first. Once you have rated something, Today may ask how
	yesterday's biggest unrated meal was, at most once a day. If you do not want that, switch off
	<strong>How was it?</strong> in the <a href="/help/getting-started#layout">dashboard layout</a>.
</p>
