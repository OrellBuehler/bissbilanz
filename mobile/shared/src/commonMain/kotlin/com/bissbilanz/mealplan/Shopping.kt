package com.bissbilanz.mealplan

import com.bissbilanz.util.UnitDimension
import com.bissbilanz.util.convertQuantityForMacros
import com.bissbilanz.util.unitDimensionOrNull
import kotlinx.serialization.Serializable
import kotlin.math.ceil
import kotlin.math.max

@Serializable
data class ShoppingInput(
    val from: String,
    val to: String,
    /** The planned meals of the period, and the ones that eat their leftovers. */
    val meals: List<PlanMeal>,
    val foods: List<PlanFood> = emptyList(),
    val recipes: List<PlanRecipe> = emptyList(),
    val prefs: List<PlanPref> = emptyList(),
)

@Serializable
data class CookingEater(
    val date: String,
    val mealType: String,
    val servings: Double,
)

@Serializable
data class CookingRow(
    val mealId: String,
    val recipeId: String,
    val name: String,
    val cooked: Double,
    val eaten: List<CookingEater>,
    val rest: Double,
)

@Serializable
data class ShoppingChanges(
    val create: List<PlanItem>,
    /** Only items that differ from what they were. */
    val update: List<PlanItem>,
    val remove: List<String>,
    /** How many items of the plan are open afterwards. */
    val open: Int,
)

@Serializable
data class ShoppingSection(
    val category: String,
    val items: List<PlanItem>,
)

@Serializable
data class AmountParts(
    /** Shown as "2 ×". */
    val count: Double?,
    val value: Double?,
    val unit: String?,
)

@Serializable
data class ParsedShoppingText(
    val name: String,
    val amount: Double?,
    val unit: String?,
    val count: Double?,
)

private const val EPSILON = 1e-6

private fun roundTenth(value: Double) = jsRound(value * 10) / 10

private fun useAmount(value: Double): Double? = roundTenth(value).takeIf { it != 0.0 }

private fun roundUp(value: Double) = ceil(value - EPSILON)

private fun isWhole(value: Double) = value % 1.0 == 0.0

private fun cooksIn(
    from: String,
    to: String,
    meals: List<PlanMeal>,
) = meals.filter { it.date >= from && it.date <= to && !it.logged && it.leftoverOfId == null }

private fun cookedOf(
    meals: List<PlanMeal>,
    cook: PlanMeal,
): Double = max(cook.cookedServings ?: 0.0, eatenServings(meals, cook))

/** The recipes cooked in a period, with who eats what of them. */
fun cookingRows(
    from: String,
    to: String,
    meals: List<PlanMeal>,
): List<CookingRow> =
    cooksIn(from, to, meals).mapNotNull { cook ->
        val recipeId = cook.recipeId ?: return@mapNotNull null
        CookingRow(
            mealId = cook.id,
            recipeId = recipeId,
            name = cook.name,
            cooked = cookedOf(meals, cook),
            eaten =
                meals
                    .filter { it.id == cook.id || it.leftoverOfId == cook.id }
                    .map { CookingEater(it.date, it.mealType, it.servings * it.people) },
            rest = leftoverRest(meals, cook),
        )
    }

private class Piece(
    val food: PlanFood,
    val use: ShoppingUse,
    val unit: String,
)

private fun baseUnit(unit: String) = if (unitDimensionOrNull(unit) == UnitDimension.MASS) "g" else "ml"

private fun pieces(input: ShoppingInput): List<Piece> {
    val foods = input.foods.associateBy { it.id }
    val recipes = input.recipes.associateBy { it.id }
    return cooksIn(input.from, input.to, input.meals).flatMap { cook ->
        val servings = cookedOf(input.meals, cook)
        val food = cook.foodId?.let { foods[it] }
        if (food != null) {
            val unit = baseUnit(food.servingUnit)
            val size = convertQuantityForMacros(food.servingSize, food.servingUnit, unit)
            // A food kept per 100 g or per gram has no pack or piece to count.
            val perPiece = size != 100.0 && size != 1.0 && isWhole(servings)
            val use = ShoppingUse(cook.date, cook.mealType, null, useAmount(servings * size), if (perPiece) servings else null)
            return@flatMap listOf(Piece(food, use, unit))
        }
        val recipe = cook.recipeId?.let { recipes[it] }
        if (recipe == null || recipe.totalServings <= 0) return@flatMap emptyList()
        recipe.ingredients.mapNotNull { ingredient ->
            val ofFood = foods[ingredient.foodId] ?: return@mapNotNull null
            val unit = baseUnit(ingredient.servingUnit)
            val amount =
                convertQuantityForMacros(ingredient.quantity, ingredient.servingUnit, unit) * servings / recipe.totalServings
            Piece(ofFood, ShoppingUse(cook.date, cook.mealType, recipe.name, useAmount(amount), null), unit)
        }
    }
}

private fun pieceSize(use: ShoppingUse): Double? {
    val count = use.count
    val amount = use.amount
    return if (count == null || amount == null || count == 0.0 || amount == 0.0) null else roundTenth(amount / count)
}

/** Totals of the uses: a count only while every use counts the same size. */
private fun totals(uses: List<ShoppingUse>): Pair<Double?, Double?> {
    val sizes = uses.map(::pieceSize).toSet()
    val counted = sizes.size == 1 && null !in sizes
    val amount = uses.fold(0.0) { total, use -> total + (use.amount ?: 0.0) }
    return Pair(
        if (amount > 0) roundUp(amount) else null,
        if (counted) uses.fold(0.0) { total, use -> total + (use.count ?: 0.0) } else null,
    )
}

private fun sameUse(
    a: ShoppingUse,
    b: ShoppingUse,
) = a.date == b.date && a.mealType == b.mealType && a.name == b.name

private fun sameItem(
    a: PlanItem,
    b: PlanItem,
) = a.name == b.name &&
    a.amount == b.amount &&
    a.count == b.count &&
    a.uses.size == b.uses.size &&
    a.uses.indices.all { index ->
        val use = a.uses[index]
        val other = b.uses[index]
        sameUse(use, other) && use.amount == other.amount && use.count == other.count
    }

private fun mergeKey(
    key: String,
    unit: String?,
    category: String,
) = "$key|${unit.orEmpty()}|$category"

private class Need(
    val key: String,
    val name: String,
    val category: String,
    val unit: String,
    var staple: Boolean,
    var pantry: Boolean,
) {
    val uses = mutableListOf<ShoppingUse>()
}

/** Everything a period's plan needs, one row per food name, unit and department. */
fun shoppingNeeds(input: ShoppingInput): List<ShoppingNeed> {
    val prefs = input.prefs.associateBy { it.key }
    val needs = LinkedHashMap<String, Need>()
    for (piece in pieces(input)) {
        val food = piece.food
        val use = piece.use
        val name = shoppingName(food.name, food.brand)
        val pref = prefs[nameKey(name)]
        val category = shoppingCategory(food, prefs)
        val key = normalizeText(name)
        // Only an ingredient is a staple by itself: a food planned as such is the meal.
        val staple = pref?.pantry != null || (use.name != null && isPantryStaple(food.name, food.labels))
        val need =
            needs.getOrPut(mergeKey(key, piece.unit, category)) {
                Need(key, pref?.name ?: name, category, piece.unit, staple, pref?.pantry ?: staple)
            }
        if (!staple) {
            need.staple = false
            need.pantry = false
        }
        val index = need.uses.indexOfFirst { sameUse(it, use) }
        val known = need.uses.getOrNull(index)
        if (known != null && pieceSize(known) == pieceSize(use)) {
            need.uses[index] =
                known.copy(
                    amount = useAmount((known.amount ?: 0.0) + (use.amount ?: 0.0)),
                    count = known.count?.let { it + (use.count ?: 0.0) },
                )
        } else {
            need.uses.add(use)
        }
    }
    return needs.values.map {
        val (amount, count) = totals(it.uses)
        ShoppingNeed(it.key, it.name, it.category, it.unit, amount, count, it.uses.toList(), it.staple, it.pantry)
    }
}

/**
 * What to change so the list holds what the plan needs in a period. The user's own
 * items and ticked ones stay; what was ticked for a meal is not asked for again.
 * Needs of days outside the period stay too, until they are over. Rows for the same
 * thing (two devices built the list offline) become one.
 */
fun rebuildShoppingList(
    input: ShoppingInput,
    today: String,
    items: List<PlanItem>,
    ids: List<String>,
): ShoppingChanges {
    val planned = items.filter { it.fromPlan }
    val ticked = planned.filter { it.checked }
    val unticked = planned.filter { !it.checked }
    val open = unticked.asReversed().associateBy { mergeKey(it.key, it.unit, it.category) }
    val isOver = { use: ShoppingUse -> use.date < today && use.date < input.from }

    val wanted = LinkedHashMap<String, PlanItem>()
    val add = { item: PlanItem, uses: List<ShoppingUse> ->
        if (uses.isNotEmpty()) {
            val id = mergeKey(item.key, item.unit, item.category)
            val known = wanted[id]
            wanted[id] = (known ?: item).copy(uses = known?.uses.orEmpty() + uses)
        }
    }

    for (need in shoppingNeeds(input)) {
        if (need.pantry) continue
        val bought = ticked.filter { it.key == need.key && it.unit == need.unit }.flatMap { it.uses }
        val item =
            PlanItem(
                id = "",
                name = need.name,
                key = need.key,
                unit = need.unit,
                category = need.category,
                fromPlan = true,
            )
        add(
            item,
            need.uses.mapNotNull { use ->
                val had = bought.filter { sameUse(it, use) }
                if (had.isEmpty()) return@mapNotNull use
                val amount = roundTenth((use.amount ?: 0.0) - had.fold(0.0) { total, other -> total + (other.amount ?: 0.0) })
                if (amount <= 0) return@mapNotNull null
                val count = pieceSize(use)?.let { roundTenth(amount / it) }
                use.copy(amount = amount, count = count?.takeIf(::isWhole))
            },
        )
    }
    for (item in unticked) {
        val known = wanted[mergeKey(item.key, item.unit, item.category)]?.uses.orEmpty()
        add(
            item.copy(id = ""),
            item.uses.filter { use ->
                (use.date < input.from || use.date > input.to) && !isOver(use) && known.none { sameUse(it, use) }
            },
        )
    }

    val create = mutableListOf<PlanItem>()
    val update = mutableListOf<PlanItem>()
    for ((key, item) in wanted) {
        val uses = item.uses.sortedBy { it.date }
        val (amount, count) = totals(uses)
        val next = item.copy(uses = uses, amount = amount, count = count)
        val current = open[key]
        if (current == null) {
            create.add(next.copy(id = ids[create.size]))
        } else if (!sameItem(current, next)) {
            update.add(next.copy(id = current.id))
        }
    }
    val remove =
        planned
            .filter { item ->
                val key = mergeKey(item.key, item.unit, item.category)
                if (item.checked) item.uses.all(isOver) else key !in wanted || open[key] !== item
            }.map { it.id }
    return ShoppingChanges(create, update, remove, wanted.size)
}

/** The list by department: orders first, then the way through the shop. */
fun groupShoppingItems(items: List<PlanItem>): List<ShoppingSection> {
    val rank = { category: String -> if (orderBrand(category) != null) -1 else DEPARTMENTS.indexOf(category) }
    return items
        .groupBy { knownCategory(it.category) }
        .map { (category, ofGroup) -> ShoppingSection(category, ofGroup) }
        .sortedWith(compareBy<ShoppingSection> { rank(it.category) }.thenBy { it.category })
}

/** How an amount is written: "2 × 450 g", "2 ×", "700 g", "1.2 kg". */
fun shoppingAmount(
    amount: Double?,
    unit: String?,
    count: Double?,
): AmountParts {
    if (amount == null || unit == null) return AmountParts(count, null, null)
    val single = if (count != null && count != 0.0) amount / count else amount
    if (single < 1000) return AmountParts(count, roundUp(single), unit)
    return AmountParts(count, roundUp(single / 100) / 10, if (unit == "g") "kg" else "l")
}

private val TEXT_UNITS =
    mapOf(
        "g" to ("g" to 1.0),
        "kg" to ("g" to 1000.0),
        "ml" to ("ml" to 1.0),
        "dl" to ("ml" to 100.0),
        "l" to ("ml" to 1000.0),
    )
private val QUANTITY =
    Regex("^([0-9]{1,4}(?:[.,][0-9]{1,2})?) ?(?:(kg|g|ml|dl|l)(?= )|[x×](?= ))? ?([^ ].*)$", RegexOption.IGNORE_CASE)
private val SEPARATED = Regex("^[0-9.,]+ ?[x×]? ", RegexOption.IGNORE_CASE)

/** Reads "500 g Mehl", "2 Zitronen" or "3x Milch" from the add field. */
fun parseShoppingText(text: String): ParsedShoppingText? {
    val input = collapseSpaces(text)
    if (input.isEmpty()) return null
    val match = QUANTITY.find(input)
    val quantity =
        match
            ?.groupValues
            ?.get(1)
            ?.replace(',', '.')
            ?.toDouble() ?: 0.0
    val unitText = match?.groups?.get(2)?.value
    val separated = match != null && (unitText != null || SEPARATED.containsMatchIn(input))
    if (match == null || !separated || quantity <= 0) return ParsedShoppingText(input, null, null, null)
    val name = match.groupValues[3]
    val unit = unitText?.let { TEXT_UNITS.getValue(it.lowercase()) }
    return if (unit != null) {
        ParsedShoppingText(name, roundUp(quantity * unit.second), unit.first, null)
    } else {
        ParsedShoppingText(name, null, null, quantity)
    }
}

/** An item the user types in; what the list knows about the name decides its department. */
fun ownShoppingItem(
    text: String,
    id: String,
    prefs: List<PlanPref>,
): PlanItem? {
    val parsed = parseShoppingText(text) ?: return null
    val food = PlanFood(id = "", name = parsed.name, servingSize = 1.0, servingUnit = "g")
    return PlanItem(
        id = id,
        name = parsed.name,
        key = normalizeText(parsed.name),
        amount = parsed.amount,
        unit = parsed.unit,
        count = parsed.count,
        category = shoppingCategory(food, prefs.associateBy { it.key }),
    )
}
