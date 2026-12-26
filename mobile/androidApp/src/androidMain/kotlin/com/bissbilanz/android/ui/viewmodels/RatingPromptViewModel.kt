package com.bissbilanz.android.ui.viewmodels

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.bissbilanz.ErrorReporter
import com.bissbilanz.android.ratings.RatingPromptAsked
import com.bissbilanz.android.ratings.RatingPromptStore
import com.bissbilanz.model.Entry
import com.bissbilanz.model.Food
import com.bissbilanz.model.Recipe
import com.bissbilanz.repository.EntryRepository
import com.bissbilanz.repository.FoodRepository
import com.bissbilanz.repository.RecipeRepository
import com.bissbilanz.util.RatingEdit
import com.bissbilanz.util.RatingPromptEntry
import com.bissbilanz.util.RatingPromptInput
import com.bissbilanz.util.ratingOrNull
import com.bissbilanz.util.ratingPrompt
import com.bissbilanz.util.resolvedCalories
import com.bissbilanz.util.resolvedName
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.SharingStarted
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.combine
import kotlinx.coroutines.flow.filterNotNull
import kotlinx.coroutines.flow.flatMapLatest
import kotlinx.coroutines.flow.stateIn
import kotlinx.coroutines.launch
import kotlinx.datetime.DateTimeUnit
import kotlinx.datetime.LocalDate
import kotlinx.datetime.minus

/** The food or recipe Today asks "How was it?" about. */
data class RatingQuestion(
    val itemId: String,
    val isRecipe: Boolean,
    val name: String,
    val brand: String?,
    val mealType: String,
) {
    val route: String get() = if (isRecipe) "recipe/$itemId" else "food/$itemId"
}

/** What was just rated from Today, for the confirmation that offers a note; null [stars] when saving failed. */
data class RatingAnswer(
    val question: RatingQuestion,
    val stars: Int?,
)

@OptIn(ExperimentalCoroutinesApi::class)
class RatingPromptViewModel(
    private val entryRepo: EntryRepository,
    private val foodRepo: FoodRepository,
    private val recipeRepo: RecipeRepository,
    private val store: RatingPromptStore,
    private val errorReporter: ErrorReporter,
) : ViewModel() {
    private val today = MutableStateFlow<LocalDate?>(null)

    val question: StateFlow<RatingQuestion?> =
        today
            .filterNotNull()
            .flatMapLatest { day ->
                combine(
                    entryRepo.entriesByDate(day.minus(1, DateTimeUnit.DAY).toString()),
                    foodRepo.ratedFoods(),
                    recipeRepo.allRecipes(),
                    store.asked,
                ) { yesterday, ratedFoods, recipes, asked -> question(day, yesterday, ratedFoods, recipes, asked) }
            }.stateIn(viewModelScope, SharingStarted.WhileSubscribed(5000), null)

    private val _answer = MutableStateFlow<RatingAnswer?>(null)
    val answer: StateFlow<RatingAnswer?> = _answer.asStateFlow()

    /** Today shows [day]; yesterday's entries are read once for it, since only the viewed day is refreshed. */
    fun show(day: LocalDate) {
        if (today.value == day) return
        today.value = day
        if (store.asked.value.answeredOn == day.toString()) return
        viewModelScope.launch {
            try {
                entryRepo.refreshWithoutViewing(day.minus(1, DateTimeUnit.DAY).toString())
            } catch (e: Exception) {
                if (e is CancellationException) throw e
                errorReporter.captureException(e)
            }
        }
    }

    fun rate(
        question: RatingQuestion,
        stars: Int,
    ) {
        settle(question)
        viewModelScope.launch {
            val saved =
                try {
                    val edit = RatingEdit.Stars(stars)
                    if (question.isRecipe) recipeRepo.rateRecipe(question.itemId, edit) else foodRepo.rateFood(question.itemId, edit)
                    true
                } catch (e: Exception) {
                    if (e is CancellationException) throw e
                    errorReporter.captureException(e)
                    false
                }
            _answer.value = RatingAnswer(question, stars.takeIf { saved })
        }
    }

    fun dismiss(question: RatingQuestion) = settle(question)

    fun clearAnswer() {
        _answer.value = null
    }

    private fun settle(question: RatingQuestion) {
        today.value?.let { store.settle(question.itemId, it.toString()) }
    }

    private fun question(
        day: LocalDate,
        yesterday: List<Entry>,
        ratedFoods: List<Food>,
        recipes: List<Recipe>,
        asked: RatingPromptAsked,
    ): RatingQuestion? {
        val rated =
            ratedFoods.map { it.id }.toSet() + recipes.filter { ratingOrNull(it.rating) != null }.map { it.id }
        val recipeIds = recipes.map { it.id }.toSet()
        val eaten = yesterday.filter { it.supplementId == null }
        val entryId =
            ratingPrompt(
                RatingPromptInput(
                    today = day.toString(),
                    answeredOn = asked.answeredOn,
                    asked = asked.items,
                    hasRatings = rated.isNotEmpty(),
                    unrated = eaten.mapNotNull { it.foodId ?: it.recipeId?.takeIf(recipeIds::contains) }.toSet() - rated,
                    yesterday = eaten.map { RatingPromptEntry(it.id, it.foodId ?: it.recipeId, it.resolvedCalories()) },
                ),
            ) ?: return null
        val entry = eaten.first { it.id == entryId }
        val itemId = entry.foodId ?: entry.recipeId ?: return null
        return RatingQuestion(
            itemId = itemId,
            isRecipe = entry.foodId == null,
            name = entry.resolvedName(),
            brand = entry.foodId?.let { foodRepo.getFoodCached(it) }?.brand,
            mealType = entry.mealType,
        )
    }
}
