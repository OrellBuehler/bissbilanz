<script lang="ts">
	import HelpShot from '$lib/components/help/HelpShot.svelte';
</script>

<h2>Planning a week</h2>
<p>
	The <strong>Meal plan</strong> holds what you want to eat in the next days. Plan as much as you like:
	a single dinner is fine.
</p>

<HelpShot
	name="meal-plan"
	alt="The meal plan of a week with planned meals, balance and shopping list"
	marks={['week', 'balance', 'fill', 'list', 'choose', 'meal']}
>
	<li><strong>Arrows.</strong> Go to another week.</li>
	<li>
		<strong>Balance.</strong> How the week compares with your goals and with the Swiss recommendations.
	</li>
	<li><strong>Fill the gaps.</strong> Suggests dishes for the empty meals.</li>
	<li><strong>Shopping list.</strong> Turns the plan into a list.</li>
	<li>
		<strong>Choose.</strong> Plan a food, a recipe, leftovers, or only a note such as "eating out".
	</li>
	<li>
		<strong>Planned meal.</strong> Tap it to change your servings, for how many people you cook and how
		much, to swap it, or to log it once you ate it.
	</li>
</HelpShot>

<h3>Cooking for more than one meal</h3>
<p>
	You cook six servings and eat two? Set <strong>Cooked</strong> to six. What's left over is offered
	as <strong>Leftovers</strong> for the next three days, and the shopping list knows that it has to be
	bought only once.
</p>

<h3>From the plan into your diary</h3>
<p>
	A planned meal isn't logged by itself. On the day, it waits in its meal on Today, and one tap logs
	it.
</p>

<h2>Balance</h2>
<p>
	Tap <strong>Balance</strong> to see the average of the planned days against your goals, and how
	often the week has vegetables and fruit, legumes, meat, fish, nuts and sweets. The targets are the
	Swiss dietary recommendations of 2024. Foods are counted by their labels, names and ingredients,
	so a food that isn't recognized may only need a <a href="/help/food-database">label</a>. The
	source is linked under
	<a href="/help/insights#studies">The studies behind the insights</a>.
</p>

<h2>Fill the gaps</h2>
<p>
	Bissbilanz suggests one dish for each empty meal, out of what you ate in the last 90 days and what
	you rated with 4 or 5 stars. You choose for which meals, and how often a dish may come back. Swap
	a suggestion you don't like or shuffle them all. Nothing is planned until you accept.
</p>

<h2>Shopping list</h2>
<p>
	Create the list from the plan for the days you choose. Bissbilanz adds up the ingredients of all
	meals in that time.
</p>

<HelpShot
	name="shopping-list"
	alt="The shopping list, sorted by department"
	marks={['share', 'add', 'check', 'more']}
>
	<li><strong>Share.</strong> Sends the list as text to whoever goes shopping.</li>
	<li><strong>Add something.</strong> Anything that isn't in the plan, like baking paper.</li>
	<li>
		<strong>Item.</strong> Tick it off once it's in your basket. The line below says which meal it's for.
	</li>
	<li>
		<strong>Options.</strong> Change the item, move it to another department, or say that you still have
		it. The department and what you have at home are remembered for the next list.
	</li>
</HelpShot>

<p>
	You changed the plan? Create the list again. What you added yourself or ticked off stays. The list
	also works without a connection.
</p>
