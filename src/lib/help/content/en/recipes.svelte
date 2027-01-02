<script lang="ts">
	import HelpShot from '$lib/components/help/HelpShot.svelte';
</script>

<h2>Building a recipe</h2>
<p>
	On the <strong>Recipes</strong> page, tap the plus, give the recipe a name and add ingredients from
	your food database. Bissbilanz adds up their calories and macros and divides them by the servings.
</p>

<HelpShot
	name="recipe-edit"
	alt="The recipe editor with servings, cooked weight and ingredients"
	marks={['servings', 'weight', 'add', 'ingredient']}
>
	<li><strong>Total servings.</strong> How many portions the whole recipe makes.</li>
	<li>
		<strong>Cooked weight.</strong> Weigh the finished dish once and enter it here. Then you can log your
		plate in grams instead of guessing servings.
	</li>
	<li><strong>Add.</strong> Adds another ingredient from your foods.</li>
	<li>
		<strong>Ingredient.</strong> Change its amount or unit, or remove it, also later on. Days on which
		you already logged the recipe change with it, so duplicate the recipe first if you cook it differently
		from now on.
	</li>
</HelpShot>

<p>
	To build on a dish you already made, such as a meal-prep box from last night's curry, tap
	<strong>Add from recipe</strong>, pick the recipe and an amount in servings (or in grams if it has
	a cooked weight). Its ingredients are copied in, scaled to that amount.
</p>

<h2>Logging a recipe</h2>
<p>
	Recipes have their own tab in the <a href="/help/logging">Log food</a> sheet, or you log one from its
	page:
</p>

<HelpShot
	name="recipe"
	alt="A recipe with its calories, ingredients and steps"
	marks={['menu', 'edit', 'cook', 'amount', 'log']}
>
	<li>
		<strong>Menu.</strong> Duplicate, share or delete the recipe. A duplicate is a good start for a variation.
	</li>
	<li><strong>Edit.</strong> Opens the editor from above.</li>
	<li><strong>Start cooking.</strong> Shows the steps one at a time, see below.</li>
	<li><strong>Amount.</strong> The servings you ate.</li>
	<li><strong>Log.</strong> Adds one entry with the calories and macros for that amount.</li>
</HelpShot>

<h2>Cooking mode</h2>
<p>
	The <strong>Steps</strong> section of the editor holds your cooking instructions. Reorder them
	with the arrow buttons and give any step a photo. Once a recipe has steps,
	<strong>Start cooking</strong>
	opens a full-screen view, and the screen stays on while you cook.
</p>

<HelpShot
	name="recipe-cook"
	alt="Cooking mode with the ingredients to tick off"
	marks={['check', 'next']}
>
	<li><strong>Ingredients.</strong> Tick them off as you get them out.</li>
	<li>
		<strong>Next.</strong> Goes to the first step. You can also swipe. At the end you can log the recipe
		straight away.
	</li>
</HelpShot>

<h2>Recipe suggestions</h2>
<p>
	Not sure what to cook? <strong>Recipe suggestions</strong> ranks your recipes by how well they fit what's
	left of today. You can also show them as a section on Today.
</p>

<HelpShot
	name="recipe-suggestions"
	alt="Recipe suggestions for the calories left today"
	marks={['left', 'recipe']}
>
	<li><strong>What's left today</strong>, in calories and macros.</li>
	<li>
		<strong>Suggestion.</strong> The recipe with the amount that fits best. The bar shows how well.
	</li>
</HelpShot>
