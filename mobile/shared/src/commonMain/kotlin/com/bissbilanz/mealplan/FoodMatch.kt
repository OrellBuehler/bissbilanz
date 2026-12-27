package com.bissbilanz.mealplan

private const val ORDER_PREFIX = "order:"

/** The endings a compound may have after its last word: "Kirschtomaten" ends in "tomate". */
private const val MAX_ENDING = 2
private val SWISS_SOURCES = listOf("schweizer nährwertdatenbank, blv", "swiss food composition database, fsvo")
private val RAW_SUFFIX = Regex(",\\s*(roh|raw)$", RegexOption.IGNORE_CASE)

internal expect fun nfc(value: String): String

/** What JavaScript's `\s` and `trim` count as space. */
private fun isSpace(char: Char): Boolean = char.isWhitespace() || char.category == CharCategory.SPACE_SEPARATOR || char == '\uFEFF'

internal fun collapseSpaces(value: String): String =
    buildString {
        var pending = false
        for (char in value) {
            if (isSpace(char)) {
                pending = isNotEmpty()
            } else {
                if (pending) append(' ')
                pending = false
                append(char)
            }
        }
    }

fun normalizeText(value: String): String = collapseSpaces(nfc(value).lowercase())

private fun isWordChar(char: Char): Boolean =
    char.isLetter() ||
        char.category == CharCategory.DECIMAL_DIGIT_NUMBER ||
        char.category == CharCategory.LETTER_NUMBER ||
        char.category == CharCategory.OTHER_NUMBER

private fun words(name: String): List<String> =
    buildList {
        var start = -1
        for (index in 0..name.length) {
            val word = index < name.length && isWordChar(name[index])
            if (word && start < 0) start = index
            if (!word && start >= 0) {
                add(name.substring(start, index))
                start = -1
            }
        }
    }

private fun matchesWord(
    name: String,
    tokens: List<String>,
    term: String,
): Boolean =
    when {
        term.startsWith("=") -> term.substring(1) in tokens
        ' ' in term -> term in name
        term.length <= 3 -> term in tokens
        else ->
            tokens.any { token ->
                if (token.startsWith(term)) return@any true
                val last = token.lastIndexOf(term)
                last > 0 && token.length - term.length - last <= MAX_ENDING
            }
    }

private class FoodMatcher(
    name: String,
    labels: List<String>,
) {
    private val labels = labels.map(::normalizeText)
    private val name = normalizeText(name)
    private val tokens = words(this.name)

    fun byLabel(terms: List<String>) = terms.any { it in labels }

    fun byName(terms: List<String>) = terms.any { matchesWord(name, tokens, it) }
}

/** The name a food has on the list: a generic food without the "raw" of its database. */
fun shoppingName(
    name: String,
    brand: String?,
): String {
    val trimmed = name.trim(::isSpace)
    if (brand.isNullOrEmpty() || normalizeText(brand) !in SWISS_SOURCES) return trimmed
    return trimmed.replace(RAW_SUFFIX, "")
}

fun nameKey(name: String): String = "name:${normalizeText(name)}"

fun brandKey(brand: String): String = "brand:${normalizeText(brand)}"

fun orderBrand(category: String): String? =
    if (category.startsWith(ORDER_PREFIX)) category.substring(ORDER_PREFIX.length).trim(::isSpace).ifEmpty { null } else null

/** The department a stored category is shown in; an unknown one is `other`. */
fun knownCategory(category: String): String = if (orderBrand(category) != null || category in DEPARTMENTS) category else "other"

fun departmentOf(
    name: String,
    labels: List<String>,
): String {
    val matcher = FoodMatcher(name, labels)
    val group =
        SHOPPING_GROUPS.firstOrNull { matcher.byLabel(it.labels) }
            ?: SHOPPING_GROUPS.firstOrNull { matcher.byName(it.words) }
    return group?.department ?: "other"
}

fun isPantryStaple(
    name: String,
    labels: List<String>,
): Boolean {
    val matcher = FoodMatcher(name, labels)
    return matcher.byLabel(PANTRY_STAPLES.labels) || matcher.byName(PANTRY_STAPLES.words)
}

/** Whether a food counts for a group of the Swiss food guide, or is a ready meal (`dish`). */
fun countsAs(
    name: String,
    labels: List<String>,
    group: String,
): Boolean {
    val matcher = FoodMatcher(name, labels)
    val balance = BALANCE_TERMS.getValue(group)
    return (matcher.byLabel(balance.terms.labels) || matcher.byName(balance.terms.words)) &&
        !matcher.byLabel(balance.not.labels) &&
        !matcher.byName(balance.not.words)
}

/** What the user taught the list comes first: about the food, then about its brand. */
fun shoppingCategory(
    food: PlanFood,
    prefs: Map<String, PlanPref>,
): String {
    val taught = prefs[nameKey(shoppingName(food.name, food.brand))]?.category
    if (!taught.isNullOrEmpty()) return taught
    if (!food.brand.isNullOrEmpty()) {
        val ofBrand = prefs[brandKey(food.brand)]?.category
        if (!ofBrand.isNullOrEmpty()) return ofBrand
        val brand = normalizeText(food.brand)
        if (brand in ORDER_BRANDS) return "$ORDER_PREFIX$brand"
    }
    return departmentOf(food.name, food.labels)
}
