package com.bissbilanz.training

import com.bissbilanz.api.generated.model.TrainingExercise

/** One exercise or activity a screen can name, search and add. */
data class LibraryEntry(
    val info: ExerciseInfo,
    /** Muscle ids with their share, 1 or 0.5. */
    val muscles: Map<String, Double> = emptyMap(),
    val alsoInvolved: List<String> = emptyList(),
    val archived: Boolean = false,
    /** Names to search in, folded: the shown one first, then the other language and aliases. */
    val terms: List<String>,
)

/** The shipped exercises and activities with the user's own ones, in the language of the app. */
class TrainingLibrary(
    val catalog: TrainingCatalog,
    own: List<TrainingExercise>,
    val language: String,
) {
    /** Own exercises first, archived ones included. */
    val exercises: List<LibraryEntry> =
        own.map {
            LibraryEntry(
                info = ExerciseInfo.of(it, catalog.rules),
                muscles = it.doc.contributions,
                alsoInvolved = it.doc.alsoInvolved,
                archived = it.archived,
                terms = listOf(fold(it.name)),
            )
        } +
            catalog.exercises.map {
                LibraryEntry(
                    info = ExerciseInfo.of(it, it.name.text(language), catalog.rules),
                    muscles = it.muscles,
                    alsoInvolved = it.alsoInvolved,
                    terms = terms(it.name, it.aka),
                )
            }

    val activities: List<LibraryEntry> =
        catalog.activities.map {
            LibraryEntry(info = ExerciseInfo.of(it, it.name.text(language)), terms = terms(it.name, it.aka))
        }

    private val byId = (activities + exercises).associateBy { it.info.id }

    operator fun get(id: String): LibraryEntry? = byId[id]

    /** The name in the app language, the one stored with the workout when it is unknown. */
    fun nameOf(
        id: String,
        fallback: String,
    ): String = byId[id]?.info?.name ?: fallback

    fun muscleName(id: String): String = catalog.muscleById[id]?.name?.text(language) ?: id

    /** Muscle names in a row; a part is left out next to its whole. */
    fun muscleNames(ids: Collection<String>): String =
        ids.filter { catalog.muscleById[it]?.parent !in ids }.joinToString(", ") { muscleName(it) }

    private fun terms(
        name: LocalizedText,
        aka: List<String>,
    ) = (listOf(name.text(language), name.en, name.de) + aka).map(::fold)
}

/** Best matches first; everything by name without a query. */
fun List<LibraryEntry>.matching(query: String): List<LibraryEntry> {
    val wanted = fold(query.trim())
    val byName = compareBy<LibraryEntry> { fold(it.info.name) }
    if (wanted.isEmpty()) return sortedWith(byName)
    return mapNotNull { entry -> entry.rank(wanted)?.let { it to entry } }
        .sortedWith(compareBy<Pair<Int, LibraryEntry>> { it.first }.thenBy(byName) { it.second })
        .map { it.second }
}

private val WORD_BREAK = Regex("[\\s-]+")

/** 0 for the best match, null for none. */
private fun LibraryEntry.rank(query: String): Int? {
    val name = terms.first()
    val others = terms.drop(1)
    val words = query.split(WORD_BREAK).filter { it.isNotEmpty() }
    return when {
        name.startsWith(query) -> 0
        name.split(WORD_BREAK).any { it.startsWith(query) } -> 1
        query in name -> 2
        others.any { it.startsWith(query) } -> 3
        others.any { query in it } -> 4
        words.size > 1 && words.all { word -> terms.any { word in it } } -> 5
        else -> null
    }
}

private val FOLDED =
    mapOf(
        'ä' to "a",
        'ö' to "o",
        'ü' to "u",
        'à' to "a",
        'â' to "a",
        'é' to "e",
        'è' to "e",
        'ê' to "e",
        'ë' to "e",
        'î' to "i",
        'ï' to "i",
        'ô' to "o",
        'û' to "u",
        'ç' to "c",
        'ñ' to "n",
        'ß' to "ss",
    )

private fun fold(text: String): String = buildString { text.lowercase().forEach { append(FOLDED[it] ?: it) } }
