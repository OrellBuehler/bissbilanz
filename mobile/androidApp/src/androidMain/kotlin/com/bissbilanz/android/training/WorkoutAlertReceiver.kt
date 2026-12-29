package com.bissbilanz.android.training

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import com.bissbilanz.ErrorReporter
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import org.koin.java.KoinJavaComponent

/** The end of a rest or a timed set, from the alarm [WorkoutAlerts] keeps on it. */
class WorkoutAlertReceiver : BroadcastReceiver() {
    override fun onReceive(
        context: Context,
        intent: Intent,
    ) {
        val pendingResult = goAsync()
        // On the main thread, like every tap that changes the workout.
        CoroutineScope(Dispatchers.Main).launch {
            val koin = KoinJavaComponent.getKoin()
            try {
                koin.get<WorkoutAlerts>().announce(koin.get())
            } catch (e: Exception) {
                if (e is CancellationException) throw e
                koin.get<ErrorReporter>().captureException(e)
            } finally {
                pendingResult.finish()
            }
        }
    }
}
