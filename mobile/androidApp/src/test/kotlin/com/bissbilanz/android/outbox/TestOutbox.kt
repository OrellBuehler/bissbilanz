package com.bissbilanz.android.outbox

import com.bissbilanz.ErrorReporter
import io.mockk.mockk
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.test.StandardTestDispatcher
import kotlinx.coroutines.test.TestDispatcher
import kotlinx.coroutines.test.TestScope
import kotlinx.coroutines.test.runTest
import java.io.File
import java.nio.file.Files

/** The real outbox, in a folder of its own and on the test's clock, which starts at [START]. */
@OptIn(ExperimentalCoroutinesApi::class)
class TestOutbox(
    private val dispatcher: TestDispatcher,
    val online: MutableStateFlow<Boolean> = MutableStateFlow(true),
    val errorReporter: ErrorReporter = mockk(relaxed = true),
    val folder: File = Files.createTempDirectory("outbox").toFile(),
    syncFirst: suspend (Long) -> Unit = {},
) {
    val scope = CoroutineScope(SupervisorJob() + dispatcher)

    /** Whether the server answers its health check. */
    var serverUp = true
    var pendingAnnounced = 0
    val store = OutboxStore(folder)

    fun now(): Long = START + dispatcher.scheduler.currentTime

    val outbox =
        Outbox(
            store = store,
            isOnline = online,
            syncFirst = syncFirst,
            serverAnswers = { serverUp },
            errorReporter = errorReporter,
            scope = scope,
            io = dispatcher,
            now = ::now,
            onPending = { pendingAnnounced++ },
        )

    /**
     * Runs [body] on the outbox's clock and ends the app with it: [runTest] runs every task that
     * is left, and something that waits for the server is tried again forever.
     */
    fun test(body: suspend TestScope.() -> Unit) =
        runTest(StandardTestDispatcher(dispatcher.scheduler)) {
            try {
                body()
            } finally {
                stop()
            }
        }

    /** The app ends; what is on the disk stays for the next [TestOutbox] on [folder]. */
    fun stop() = scope.cancel()

    fun close() {
        stop()
        folder.deleteRecursively()
    }

    companion object {
        /** 2026-11-19T12:00:00Z */
        const val START = 1_795_089_600_000L
    }
}
