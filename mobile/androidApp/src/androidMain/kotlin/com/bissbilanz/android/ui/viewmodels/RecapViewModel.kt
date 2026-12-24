package com.bissbilanz.android.ui.viewmodels

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.bissbilanz.ErrorReporter
import com.bissbilanz.android.recap.RecapHostMessage
import com.bissbilanz.android.tips.TipStore
import com.bissbilanz.android.tips.recapTipId
import com.bissbilanz.recap.RecapLoad
import com.bissbilanz.recap.RecapRepository
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Job
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.launch

class RecapViewModel(
    private val repository: RecapRepository,
    private val tipStore: TipStore,
    private val errorReporter: ErrorReporter,
    /** Outlives the screen, so a choice made just before closing it is still saved. */
    private val appScope: CoroutineScope,
) : ViewModel() {
    private val _state = MutableStateFlow<RecapLoad?>(null)
    val state: StateFlow<RecapLoad?> = _state.asStateFlow()

    private var loading: Job? = null

    fun load(year: Int) {
        if (loading?.isActive == true || _state.value is RecapLoad.Ready) return
        _state.value = null
        loading =
            viewModelScope.launch {
                val result = repository.load(year)
                if (result is RecapLoad.Ready && !result.preview) tipStore.dismiss(recapTipId(year))
                _state.value = result
            }
    }

    fun pageFailed(reason: String) {
        errorReporter.captureException(IllegalStateException("The year in review page did not load: $reason"))
        _state.value = RecapLoad.Failed
    }

    /** The messages that only store something; the rest are the screen's. */
    fun onMessage(message: RecapHostMessage) {
        when (message) {
            is RecapHostMessage.Calculated -> appScope.launch { repository.keep(message.year, message.recap) }
            is RecapHostMessage.ShareItems ->
                if ((_state.value as? RecapLoad.Ready)?.preview == false) {
                    appScope.launch { repository.saveShareItems(message.year, message.items) }
                }
            is RecapHostMessage.Failed ->
                errorReporter.captureException(IllegalStateException("The year in review page failed: ${message.message}"))
            else -> Unit
        }
    }
}
