package com.bissbilanz.android.ui.viewmodels

import com.bissbilanz.ErrorReporter
import com.bissbilanz.android.R
import com.bissbilanz.android.ui.AppLanguage
import com.bissbilanz.api.generated.model.OpenFoodFactsProduct
import com.bissbilanz.api.generated.model.SwissFoodProduct
import com.bissbilanz.model.Food
import com.bissbilanz.repository.FoodRepository
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Job
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch

/**
 * The debounced food search of the food pickers' view models, in the order the lists show it:
 * the user's own foods from the device's copy at once, the Swiss Food Composition Database
 * beside them (never holding them or Open Food Facts up), then Open Food Facts when the own foods
 * are few. Also the copy-on-use of an Open Food Facts or Swiss hit.
 */
internal class FoodSearch(
    private val scope: CoroutineScope,
    private val foodRepo: FoodRepository,
    private val errorReporter: ErrorReporter,
    private val language: () -> String = { AppLanguage.contentLanguage() },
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

    private val _isResolvingSwiss = MutableStateFlow(false)
    val isResolvingSwiss: StateFlow<Boolean> = _isResolvingSwiss.asStateFlow()

    private val _offResults = MutableStateFlow<List<OpenFoodFactsProduct>>(emptyList())
    val offResults: StateFlow<List<OpenFoodFactsProduct>> = _offResults.asStateFlow()

    private val _isSearchingOff = MutableStateFlow(false)
    val isSearchingOff: StateFlow<Boolean> = _isSearchingOff.asStateFlow()

    private val _isResolvingOff = MutableStateFlow(false)
    val isResolvingOff: StateFlow<Boolean> = _isResolvingOff.asStateFlow()

    private var searchJob: Job? = null

    /**
     * [alsoSearch] runs after the food search, before the spinner stops; [clear] runs
     * for a query too short to search, so the caller can empty what [alsoSearch] filled.
     */
    fun update(
        newQuery: String,
        openFoodFacts: Boolean = true,
        swiss: Boolean = true,
        alsoSearch: suspend (String) -> Unit = {},
        clear: () -> Unit = {},
    ) {
        _query.value = newQuery
        searchJob?.cancel()
        searchJob =
            scope.launch {
                if (newQuery.length < 2) {
                    _isSearching.value = false
                    _results.value = emptyList()
                    clear()
                    _swissResults.value = emptyList()
                    _isSearchingSwiss.value = false
                    _offResults.value = emptyList()
                    return@launch
                }
                // Searching from the first keystroke, so the debounce never shows the previous
                // query's "no results". The previous results stay until the new ones arrive, so
                // the list does not blink per keystroke.
                _isSearching.value = true
                delay(DEBOUNCE_MS)
                coroutineScope {
                    if (swiss) {
                        launch { searchSwiss(newQuery) }
                    } else {
                        _swissResults.value = emptyList()
                        _isSearchingSwiss.value = false
                    }
                    val results =
                        try {
                            foodRepo.searchFoodsLocal(newQuery)
                        } catch (e: Exception) {
                            if (e is kotlinx.coroutines.CancellationException) throw e
                            errorReporter.captureException(e)
                            showMessage(UiMessage(R.string.food_search_failed))
                            emptyList()
                        }
                    _results.value = results
                    alsoSearch(newQuery)
                    _isSearching.value = false
                    // Mirrors the web FoodPicker: only fall back to Open Food Facts
                    // when the user's own database has few matches.
                    if (openFoodFacts && results.size < OFF_FALLBACK_THRESHOLD) {
                        _isSearchingOff.value = true
                        try {
                            _offResults.value = foodRepo.searchOpenFoodFacts(newQuery)
                        } finally {
                            _isSearchingOff.value = false
                        }
                    } else {
                        _offResults.value = emptyList()
                    }
                }
            }
    }

    private suspend fun searchSwiss(query: String) {
        _isSearchingSwiss.value = true
        try {
            val hits = foodRepo.searchSwissFoods(query, language())
            if (_query.value == query) _swissResults.value = hits
        } finally {
            if (_query.value == query) _isSearchingSwiss.value = false
        }
    }

    fun reset() {
        searchJob?.cancel()
        _query.value = ""
        _results.value = emptyList()
        _swissResults.value = emptyList()
        _offResults.value = emptyList()
        _isSearching.value = false
        _isSearchingSwiss.value = false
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
        if (_isResolvingSwiss.value) return
        _isResolvingSwiss.value = true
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
                _isResolvingSwiss.value = false
            }
        }
    }

    private companion object {
        const val DEBOUNCE_MS = 300L
        const val OFF_FALLBACK_THRESHOLD = 5
    }
}
