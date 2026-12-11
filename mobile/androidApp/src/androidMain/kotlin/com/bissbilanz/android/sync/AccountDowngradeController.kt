package com.bissbilanz.android.sync

import androidx.annotation.StringRes
import com.bissbilanz.ErrorReporter
import com.bissbilanz.android.R
import com.bissbilanz.android.aitasks.McpConnectionStore
import com.bissbilanz.migration.AccountDowngrader
import com.bissbilanz.migration.MovedFromServer
import com.bissbilanz.repository.PreferencesRepository
import com.bissbilanz.server.ServerConfig
import com.bissbilanz.sync.SyncManager
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.launch

/**
 * Drives the "keep my data on this device" downgrade.
 *
 * A singleton on an application-scoped coroutine, deliberately not a ViewModel:
 * the flow downloads the whole account and then deletes it server-side, so it
 * must survive the user leaving the Settings screen. Keeping the state here too
 * means a returning screen sees the run still in progress instead of an Idle
 * dialog it could start a second, concurrent deletion from.
 */
class AccountDowngradeController(
    private val accountDowngrader: AccountDowngrader,
    private val syncManager: SyncManager,
    private val errorReporter: ErrorReporter,
    private val scope: CoroutineScope,
    private val mcpConnectionStore: McpConnectionStore,
    private val preferencesRepository: PreferencesRepository,
    private val movedFromServer: MovedFromServer,
    private val serverConfig: ServerConfig,
) {
    sealed interface State {
        val isInProgress: Boolean get() = this == Syncing || this == Downloading || this == Deleting

        data object Idle : State

        data object Syncing : State

        data object Downloading : State

        data object Deleting : State

        data object Done : State

        data class Failed(
            @StringRes val messageRes: Int,
        ) : State
    }

    /** Why the run was started: leaving for local-only, or moving to another server. */
    enum class Purpose { Downgrade, Move }

    private val _state = MutableStateFlow<State>(State.Idle)
    val state: StateFlow<State> = _state.asStateFlow()

    private val _purpose = MutableStateFlow(Purpose.Downgrade)
    val purpose: StateFlow<Purpose> = _purpose.asStateFlow()

    /** The account downgrade: download everything, delete the account, go local. */
    fun start() = begin(Purpose.Downgrade, deleteAccount = true)

    /**
     * Moving to another server: the same download, then the account is deleted only with
     * [deleteAccount]; otherwise this device just lets go of it. Either way the app ends in Local
     * mode with all data, ready to sign in on the new server.
     */
    fun startMove(deleteAccount: Boolean) = begin(Purpose.Move, deleteAccount)

    private fun begin(
        purpose: Purpose,
        deleteAccount: Boolean,
    ) {
        val current = _state.value
        if (current != State.Idle && current !is State.Failed) return
        _purpose.value = purpose
        _state.value = State.Syncing
        scope.launch {
            try {
                val blocked = drainSyncQueue(purpose)
                if (blocked != null) {
                    _state.value = State.Failed(blocked)
                    return@launch
                }
                _state.value = State.Downloading
                accountDowngrader.downloadAll()
                if (deleteAccount) {
                    _state.value = State.Deleting
                    accountDowngrader.finalize()
                } else {
                    accountDowngrader.detach()
                    movedFromServer.set(serverConfig.host)
                }
                // The account is gone, so its connected assistants are too; the local
                // database stays, which is why this is not left to LocalDataWiper.
                mcpConnectionStore.clear()
                preferencesRepository.clearClaudeCapability()
                _state.value = State.Done
            } catch (e: Exception) {
                if (e is kotlinx.coroutines.CancellationException) throw e
                errorReporter.captureException(e)
                _state.value =
                    State.Failed(
                        if (purpose == Purpose.Move) R.string.settings_move_error_failed else R.string.settings_downgrade_error_failed,
                    )
            }
        }
    }

    fun reset() {
        val current = _state.value
        if (current == State.Done || current is State.Failed) _state.value = State.Idle
    }

    /**
     * Empties the sync queue, or returns the string to show for why it cannot. One pass
     * uploads at most a drain's worth of operations (and skips ops still in backoff), so
     * a device that was offline for a while needs several — but an op that never uploads
     * must not spin here forever, hence "stop as soon as a pass makes no progress".
     * Parked changes are never uploaded and finalize() deletes the queue, so they block
     * the downgrade instead of counting as drained.
     */
    private suspend fun drainSyncQueue(purpose: Purpose): Int? {
        if (accountDowngrader.parkedOps() > 0L) return R.string.settings_downgrade_error_parked
        var pending = accountDowngrader.pendingOps()
        while (pending > 0L) {
            syncManager.syncPendingQueue()
            if (accountDowngrader.parkedOps() > 0L) return R.string.settings_downgrade_error_parked
            val remaining = accountDowngrader.pendingOps()
            if (remaining >= pending) {
                return if (purpose == Purpose.Move) R.string.settings_move_error_pending else R.string.settings_downgrade_error_pending
            }
            pending = remaining
        }
        return null
    }
}
