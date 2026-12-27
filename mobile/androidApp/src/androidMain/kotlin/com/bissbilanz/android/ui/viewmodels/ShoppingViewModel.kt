package com.bissbilanz.android.ui.viewmodels

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.bissbilanz.ErrorReporter
import com.bissbilanz.android.R
import com.bissbilanz.mealplan.PlanItem
import com.bissbilanz.mealplan.ShoppingSection
import com.bissbilanz.mealplan.groupShoppingItems
import com.bissbilanz.repository.ShoppingRepository
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.SharingStarted
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.map
import kotlinx.coroutines.flow.stateIn
import kotlinx.coroutines.launch

data class ShoppingState(
    val sections: List<ShoppingSection>,
    val open: Int,
    val done: Int,
    /** First and last day the open items of the plan are needed on. */
    val period: Pair<String, String>?,
)

internal fun shoppingState(items: List<PlanItem>): ShoppingState {
    val dates = items.filter { it.fromPlan && !it.checked }.flatMap { item -> item.uses.map { it.date } }
    return ShoppingState(
        sections = groupShoppingItems(items.sortedBy { it.name.lowercase() }),
        open = items.count { !it.checked },
        done = items.count { it.checked },
        period = if (dates.isEmpty()) null else dates.min() to dates.max(),
    )
}

class ShoppingViewModel(
    private val shoppingRepo: ShoppingRepository,
    private val errorReporter: ErrorReporter,
) : ViewModel() {
    val state: StateFlow<ShoppingState?> =
        shoppingRepo.items().map(::shoppingState).stateIn(viewModelScope, SharingStarted.WhileSubscribed(5000), null)

    private val _message = MutableStateFlow<UiMessage?>(null)
    val message: StateFlow<UiMessage?> = _message

    fun refresh() = run(null) { shoppingRepo.refresh() }

    fun add(text: String) = run { shoppingRepo.addOwn(text) }

    fun setChecked(
        ids: List<String>,
        checked: Boolean,
    ) = run { shoppingRepo.setChecked(ids, checked) }

    fun edit(
        item: PlanItem,
        name: String,
        amount: Double?,
        unit: String?,
        count: Double?,
        category: String,
    ) = run { shoppingRepo.edit(item.id, name, amount, unit, count, category) }

    fun stillHave(id: String) = run { shoppingRepo.stillHave(id) }

    fun delete(ids: List<String>) = run { shoppingRepo.delete(ids) }

    fun removeDone() =
        run {
            shoppingRepo.delete(shoppingRepo.itemsOnce().filter { it.checked }.map { it.id })
        }

    fun clearList() = run { shoppingRepo.delete(shoppingRepo.itemsOnce().map { it.id }) }

    fun announce(message: Int) {
        _message.value = UiMessage(message)
    }

    fun clearMessage() {
        _message.value = null
    }

    private fun run(
        failure: Int? = R.string.meal_plan_save_failed,
        block: suspend () -> Unit,
    ) {
        viewModelScope.launch {
            try {
                block()
            } catch (e: Exception) {
                if (e is CancellationException) throw e
                errorReporter.captureException(e)
                failure?.let { _message.value = UiMessage(it) }
            }
        }
    }
}
