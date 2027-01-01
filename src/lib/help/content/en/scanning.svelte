<script lang="ts">
	import HelpShot from '$lib/components/help/HelpShot.svelte';
</script>

<h2>Barcode scanning</h2>
<p>
	The scan button is next to the search in the <strong>Log food</strong> sheet. Point the camera at the
	barcode of a packaged product. If the product is already in your food database, you go straight to logging
	it. Otherwise Bissbilanz looks it up on Open Food Facts and fills in a new food for you to check and
	save.
</p>

<h2>Nutrition label scanning</h2>
<p>
	The product isn't on Open Food Facts? Create the food yourself, and let the camera read the
	nutrition table.
</p>

<HelpShot
	name="new-food"
	alt="The form for a new food with the button to scan a label"
	marks={['label', 'barcode', 'per', 'save']}
>
	<li>
		<strong>Scan label.</strong> Photograph the nutrition table on the packaging. The photo is read on
		your device and never uploaded. Calories, macros and the nutrients it recognizes go into the form.
	</li>
	<li><strong>Barcode.</strong> Scan it too, and next time the barcode is enough.</li>
	<li>
		<strong>Values per.</strong> Choose whether the numbers on the packaging are for one serving or for
		100 g.
	</li>
	<li><strong>Save.</strong> Check the numbers first, a scan can misread one.</li>
</HelpShot>

<h2>Foods without a barcode</h2>
<p>
	For rice, apples or bread there is no barcode. Search for them in the Log food sheet: your own
	foods come first, then the Swiss Food Composition Database, then products others saved and Open
	Food Facts.
</p>

<HelpShot
	name="swiss-foods"
	alt="A search for rice with own foods and results of the Swiss Food Composition Database"
	marks={['own', 'source', 'add']}
>
	<li><strong>Your own foods</strong> come first.</li>
	<li>
		<strong>Swiss Food Composition Database.</strong> Measured values for generic foods as they are
		eaten in Switzerland, from the Federal Food Safety and Veterinary Office (<a
			href="https://naehrwertdaten.ch/en/"
			target="_blank"
			rel="noopener noreferrer">naehrwertdaten.ch</a
		>). They are per 100 g and include vitamins and minerals.
	</li>
	<li><strong>Plus.</strong> Saves the food to your own list and logs it.</li>
</HelpShot>

<p>
	Whatever the source, the values are copied into <em>your</em> food database. See
	<a href="/help/food-database">Your food database</a> for why, and how to fix a value that's wrong.
</p>
