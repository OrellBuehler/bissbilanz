package com.bissbilanz.android.ui.viewmodels

import com.bissbilanz.ErrorReporter
import com.bissbilanz.android.R
import com.bissbilanz.api.generated.model.OpenFoodFactsProduct
import com.bissbilanz.api.generated.model.SwissFoodProduct
import com.bissbilanz.model.Food
import com.bissbilanz.repository.FoodRepository
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Job
import kotlinx.coroutines.async
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch

/** When a search asks the Swiss Food Composition Database. */
internal enum class SwissSearch {
    NONE,

    /** Only when the user's own foods are few, like Open Food Facts (the web's Foods page). */
    WHEN_SPARSE,

    /** Beside the user's own foods, never waiting for them (the web's Log food). */
    ALWAYS,
}

/**
 * The debounced food search of the food pickers' view models, in the order the lists show it:
 * the user's own foods, the Swiss Food Composition Database (never holding them or Open Food
 * Facts up), then Open Food Facts when the own foods are few. Open Food Facts limits searches and
 * bars search-as-you-type, so it is asked only after a second without typing, for three characters
 * or more. Also the copy-on-use of an Open Food Facts or Swiss hit.
 */
internal class FoodSearch(
    private val scope: CoroutineScope,
    private val foodRepo: FoodRepository,
    private val errorReporter: ErrorReporter,
    private val language: () -> String,
    private val showMessage: (UiMessage) -> Unit,
) {
    private val _query = MutableStateFlow("")
    val query: StateFlow<String> = _query.asStateFlow()

    private val _results = MutableStateFlow<List<Food>>(emptyList())
    val results: StateFlow<List<Food>> = _results.asStateFlow()

    private val _isSearching = MutableStateFlow(false)
    val isSearching: StateFlow<Boolean> = _isSearching.asStateFlow()

    private val _swissResults = MutableStateFlow<List<SwissFoodProduct>>(emptyList())
    val swissResults: StateFlow<List<SwissFoodProduct>> = _swissResults.asStateFlow()

    private val _isSearchingSwiss = MutableStateFlow(false)
    val isSearchingSwiss: StateFlow<Boolean> = _isSearchingSwiss.asStateFlow()

    private val _resolvingSwissId = MutableStateFlow<String?>(null)

    /** The Swiss hit being copied into the user's foods, if any; every other one waits. */
    val resolvingSwissId: StateFlow<String?> = _resolvingSwissId.asStateFlow()

    private val _offResults = MutableStateFlow<List<OpenFoodFactsProduct>>(emptyList())
    val offResults: StateFlow<List<OpenFoodFactsProduct>> = _offResults.asStateFlow()

    /** True from when Open Food Facts is due to be asked, the wait for it included. */
    private val _isSearchingOff = MutableStateFlow(false)
    val isSearchingOff: StateFlow<Boolean> = _isSearchingOff.asStateFlow()

    private val _offUnavailable = MutableStateFlow(false)

    /** Open Food Facts could not be asked, so its group must not read as "nothing found". */
    val offUnavailable: StateFlow<Boolean> = _offUnavailable.asStateFlow()

    private val _isResolvingOff = MutableStateFlow(false)
    val isResolvingOff: StateFlow<Boolean> = _isResolvingOff.asStateFlow()

    private var searchJob: Job? = null
    private var swissAskedFor: String? = null

    /**
     * [alsoSearch] runs after the food search, before the spinner stops; [clear] runs
     * for a query too short to search, so the caller can empty what [alsoSearch] filled.
     */
    fun update(
        newQuery: String,
        openFoodFacts: Boolean = true,
        swiss: SwissSearch = SwissSearch.ALWAYS,
        alsoSearch: suspend (String) -> Unit = {},
        clear: () -> Unit = {},
    ) {
        _query.value = newQuery
        swissAskedFor = newQuery.takeIf { swiss != SwissSearch.NONE }
        searchJob?.cancel()
        searchJob =
            scope.launch {
                if (newQuery.length < 2) {
                    _isSearching.value = false
                    _results.value = emptyList()
                    clear()
                    _swissResults.value = emptyList()
                    _isSearchingSwiss.value = false
                    clearOff()
                    return@launch
                }
                // Searching from the first keystroke, so the debounce never shows the previous
                // query's "no results". The previous results stay until the new ones arrive, so
                // the list does not blink per keystroke.
                _isSearching.value = true
                // Runs from the keystroke beside the debounce, so only Open Food Facts waits for it.
                val offWait = async { delay(OFF_DEBOUNCE_MS) }
                delay(DEBOUNCE_MS)
                val term = newQuery.trim()
                val swissTerm = term.length >= 2
                coroutineScope {
                    if (swiss == SwissSearch.ALWAYS && swissTerm) launch { searchSwiss(newQuery, term) }
                    val results =
                        try {
                            foodRepo.searchFoods(newQuery)
                        } catch (e: Exception) {
                            if (e is kotlinx.coroutines.CancellationException) throw e
                            errorReporter.captureException(e)
                            showMessage(UiMessage(R.string.food_search_failed))
                            emptyList()
                        }
                    _results.value = results
                    alsoSearch(newQuery)
                    // Mirrors the web FoodPicker: only fall back to Open Food Facts
                    // when the user's own database has few matches.
                    val sparse = results.size < OFF_FALLBACK_THRESHOLD
                    val askOff = openFoodFacts && sparse && term.length >= OFF_MIN_CHARS && !foodRepo.isOffline
                    // Before the spinner stops, so the wait never shows as "no results".
                    if (askOff) _isSearchingOff.value = true else clearOff()
                    _isSearching.value = false
                    when {
                        swiss == SwissSearch.ALWAYS && swissTerm -> Unit
                        swiss == SwissSearch.WHEN_SPARSE && swissTerm && sparse -> launch { searchSwiss(newQuery, term) }
                        else -> {
                            _swissResults.value = emptyList()
                            _isSearchingSwiss.value = false
                        }
                    }
                    if (askOff) {
                        try {
                            // Not join(): a keystroke can cancel the wait before this coroutine hears
                            // of it, and only await() then throws instead of sending the old query.
                            offWait.await()
                            val found = foodRepo.searchOpenFoodFacts(term)
                            _offResults.value = found.results
                            _offUnavailable.value = found.unavailable == true
                        } finally {
                            _isSearchingOff.value = false
                        }
                    } else {
                        offWait.cancel()
                    }
                }
            }
    }

    /** Whether the last search considered the Swiss group for [query]; a list that starts showing it asks again otherwise. */
    fun swissConsidered(query: String) = swissAskedFor == query

    private suspend fun searchSwiss(
        query: String,
        term: String,
    ) {
        _isSearchingSwiss.value = true
        try {
            val hits = foodRepo.searchSwissFoods(term, language())
            if (_query.value == query) _swissResults.value = hits
        } finally {
            if (_query.value == query) _isSearchingSwiss.value = false
        }
    }

    fun reset() {
        searchJob?.cancel()
        swissAskedFor = null
        _query.value = ""
        _results.value = emptyList()
        _swissResults.value = emptyList()
        _isSearching.value = false
        _isSearchingSwiss.value = false
        clearOff()
    }

    /** The text of a list that filters itself: nothing is searched. */
    fun setQuery(newQuery: String) {
        reset()
        _query.value = newQuery
    }

    private fun clearOff() {
        _offResults.value = emptyList()
        _offUnavailable.value = false
        _isSearchingOff.value = false
    }

    fun updateResults(transform: (List<Food>) -> List<Food>) {
        _results.value = transform(_results.value)
    }

    /**
     * Copy-on-use: an Open Food Facts hit becomes a food in the user's database
     * (or resolves to the one already carrying that barcode) before it can be
     * logged or opened.
     */
    fun selectOffProduct(
        product: OpenFoodFactsProduct,
        onResolved: (Food) -> Unit,
    ) {
        if (_isResolvingOff.value) return
        _isResolvingOff.value = true
        scope.launch {
            try {
                val food = foodRepo.findOrCreateByBarcode(product.barcode)
                if (food != null) {
                    onResolved(food)
                } else {
                    showMessage(UiMessage(R.string.food_search_off_add_failed))
                }
            } catch (e: Exception) {
                if (e is kotlinx.coroutines.CancellationException) throw e
                errorReporter.captureException(e)
                showMessage(UiMessage(R.string.food_search_off_add_failed))
            } finally {
                _isResolvingOff.value = false
            }
        }
    }

    /**
     * Copy-on-use of a Swiss hit with one request: the food the server saved (or the copy the user
     * already had) joins the own results in place of the hit, then goes to [onResolved].
     */
    fun selectSwissProduct(
        product: SwissFoodProduct,
        onResolved: (Food) -> Unit,
    ) {
        if (_resolvingSwissId.value != null) return
        _resolvingSwissId.value = product.id
        scope.launch {
            try {
                val food = foodRepo.adoptSwissFood(product.id, product.language)
                if (food != null) {
                    _swissResults.update { hits -> hits.filterNot { it.id == product.id } }
                    updateResults { foods -> if (foods.any { it.id == food.id }) foods else foods + food }
                    onResolved(food)
                } else {
                    showMessage(UiMessage(R.string.food_search_swiss_add_failed))
                }
            } catch (e: Exception) {
                if (e is kotlinx.coroutines.CancellationException) throw e
                errorReporter.captureException(e)
                showMessage(UiMessage(R.string.food_search_swiss_add_failed))
            } finally {
                _resolvingSwissId.value = null
            }
        }
    }

    private companion object {
        const val DEBOUNCE_MS = 300L
        const val OFF_DEBOUNCE_MS = 1_000L
        const val OFF_MIN_CHARS = 3
        const val OFF_FALLBACK_THRESHOLD = 5
    }
}
