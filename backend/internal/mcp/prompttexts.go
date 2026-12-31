package mcp

import (
	"math"
	"slices"

	"github.com/OrellBuehler/bissbilanz/backend/internal/js"
)

// The texts are those of src/lib/server/mcp/prompts.ts.

func logMeal(a promptArgs) []string {
	when := " for today"
	if a.value("date") != "" {
		when = " for " + a.value("date")
	}
	return []string{
		"Log the following meal to my Bissbilanz diary" + a.when("mealType", ` under "`, `"`) + when + ":",
		"",
		"\"\"\"",
		a.value("description"),
		"\"\"\"",
		"",
		"Steps:",
		"1. Split the description into individual foods and drinks with estimated quantities.",
		"2. For each item call search_foods first. If nothing matches, try find_food_by_barcode or search_openfoodfacts for packaged products. Create a food with create_food only when I gave you a nutrition-label photo, a specific product description with nutrition facts, or a web link carrying them; for a plain meal description never create a food.",
		"3. Log each item with log_food (foodId + servings). When nothing matches, log a quick entry (quickName/quickCalories and the macros you can estimate) and state your assumptions.",
		"4. Finish with a short summary: what you logged, the meal total in kcal and protein, and my remaining daily budget from the returned dailyStatus.",
		"",
		"Ask me before logging only if a quantity is genuinely ambiguous.",
	}
}

func dailyReview(a promptArgs) []string {
	return []string{
		"Review my Bissbilanz diary for " + a.or("date", "today") + ".",
		"",
		"1. Call get_daily_status with includeEntries=true, and get_supplement_status for the same date.",
		"2. Compare totals with my goals: which macros are on track, which are short or over, and by how much.",
		"3. Point out anything notable: missing meals, unusually large entries, untaken supplements.",
		"4. If I still have budget left, suggest one or two foods from my own database (list_recent_foods or search_foods) that would close the biggest gap.",
		"",
		"Keep it brief: five to eight lines, numbers first.",
	}
}

func labelFoods(a promptArgs) []string {
	threshold := 1.0
	if v := a.value("minLabels"); v != "" {
		threshold = math.Min(math.Max(js.ParseNumber(v), 1), 20)
	}
	limit := a.value("limit")
	scope := "unlabelled Bissbilanz foods"
	below, extend, page, done := "", "", " (page it with limit/offset)", "."
	if threshold > 1 {
		n := js.NumberString(threshold)
		scope = "Bissbilanz foods that carry fewer than " + n + " labels"
		below = " with minLabels=" + n
		extend = " and"
	} else {
		extend = " with"
	}
	first := "Label all of my " + scope + "."
	if limit != "" {
		first = "Label up to " + limit + " of my " + scope + "."
		page = extend + " limit=" + js.NumberString(math.Min(js.ParseNumber(limit), 200))
		done = " or you have labelled the requested number."
	}
	return []string{
		first,
		"",
		"Labels let me search my foods in English whatever language they are named in, and let my phone find a food when I point the camera at it, so they must describe what the food physically IS, not what it is called.",
		"",
		"Rules for every label:",
		"- 3 to 8 general English (en_US) nouns per food, singular and lowercase: banana, bread, cheese, bottle, salad.",
		"- Always English, whatever language the food is named in. A food called \"Banane\" is still labelled \"banana\" — a German label can never match.",
		"- No brand names, product names, nutrition terms, cuisines or adjectives.",
		"- Prefer the concrete object, but include one broader term where it is natural (banana, fruit).",
		"",
		"Steps:",
		"1. Call list_labels once and reuse the nouns already in play rather than inventing near-synonyms.",
		"2. Call list_unlabeled_foods" + below + page + ". Use the name, brand, ingredient snippet and any labels it already has to work out what each food is.",
		"3. Write the labels back with set_food_labels_batch, up to 100 foods per call. It extends by default, so only send labels the food does not have yet; anything past 20 per food comes back as dropped.",
		"4. Repeat until list_unlabeled_foods comes back empty" + done,
		"5. Then do the same for my recipes, which carry labels exactly like foods: call list_unlabeled_recipes" + below +
			" (it returns each recipe name with its ingredient names; label the dish, not an ingredient) and write the labels back with set_recipe_labels_batch, repeating until list_unlabeled_recipes comes back empty. Reuse the nouns from list_labels, which covers foods and recipes alike.",
		"6. Finish with one line: how many foods and how many recipes you labelled, and any you skipped because the name was too vague to tell what it is.",
		"",
		"Do not ask me about individual foods or recipes — skip anything you cannot identify and list those at the end.",
	}
}

func processAITasks(promptArgs) []string {
	return []string{
		"Process all pending AI tasks in Bissbilanz (meal-logging tasks the user queued).",
		"",
		"Steps:",
		"1. Call list_ai_tasks (status: pending). If there are none, stop and report that there was nothing to process.",
		"2. For each pending task, call get_ai_task to load its details and all attached photos.",
		"3. Identify every food and drink in the photos and estimate quantities. Read all photos on a task — they may show parts of the same meal, packaging, or a nutrition label.",
		"4. Create a food only when the task includes a nutrition-label photo, a specific product description with nutrition facts, or a web link with the facts — always pass barcode when one is visible, and try find_food_by_barcode first. For a plain meal description, log a matched existing foodId or a quick entry, never create a food.",
		"5. Log entries with log_food using the task's date, mealType and eatenAt. If eatenAt is null, pass an eatenAt on the task's date at a plausible clock time for that meal type — do not let it default to now. Use foodId + servings for matched foods, and quickName/quickCalories/quickProtein/quickCarbs/quickFat/quickFiber for unmatched estimates. Amounts are in servings of the food's own serving size, not grams.",
		"6. Close out every task you pick up: call complete_ai_task with the created entry IDs and a short resultSummary addressed to the user naming the foods and amounts logged. If a task cannot be logged, call dismiss_ai_task with a reason addressed to the user saying what would be needed. Never leave a task you opened unresolved and never resolve one silently.",
		"",
		"Be conservative with estimates and state assumptions in the summary. Do not modify or delete existing diary entries. Finish with a short report of how many tasks were completed and how many dismissed.",
	}
}

func weeklyReview(a promptArgs) []string {
	first := "1. Call get_daily_status without a date to learn today's date, then use startDate = six days before it and endDate = today."
	if end := a.value("endDate"); end != "" {
		first = "1. Use startDate = six days before " + end + " and endDate = " + end + "."
	}
	return []string{
		"Give me a weekly review of my Bissbilanz data for the seven days ending " + a.or("endDate", "today") + ".",
		"",
		first,
		"2. Gather: get_weekly_stats (startDate/endDate) for averages, get_daily_breakdown for the per-day picture, get_weight with the same from/to range, get_streaks, and get_top_foods with days=7.",
		"3. Summarise: average intake vs goals, consistency (days logged, biggest deviation), weight trend, top foods.",
		"4. Name one thing that went well and one specific, actionable change for next week.",
		"",
		"Keep it under 200 words. Use the numbers; do not pad.",
	}
}

func mealPlan(a promptArgs) []string {
	// The empty lines go, the blank ones between paragraphs with them.
	return slices.DeleteFunc([]string{
		"Build me a " + a.or("days", "seven") + "-day Bissbilanz meal plan starting " + a.or("startDate", "tomorrow") + ".",
		a.when("focus", "Focus on: ", "."),
		"",
		"Steps:",
		"1. Call get_meal_plan_context first. It carries my goals, maintenance calories, priority nutrient gaps, eating patterns, meal-slot split, favourites, top foods and recipes.",
		"2. Call get_nutrient_gaps for the detail, including which nutrients are unmeasured.",
		"3. For the two or three worst gaps, call find_nutrient_sources. Prefer foods I already eat; use each candidate’s servingsToCloseGap and practical flag rather than the raw score.",
		"4. Build the plan around my actual habits: use the mealSlots calorie split and avgFirstMealTime/avgLastMealTime rather than inventing a schedule. Hit my calorie and protein goals each day.",
		"5. Present it as a day-by-day table with per-day totals for calories, protein and the nutrients we are targeting, then a short shopping list.",
		"",
		"You may propose foods that are not in my database yet. Check search_foods first, then search_openfoodfacts for packaged products, and state your assumptions for anything you estimate.",
		"Do not log anything and do not create foods — this is a plan, not a diary write. Tell me what is unmeasured rather than assuming it is adequate.",
	}, func(line string) bool { return line == "" })
}
