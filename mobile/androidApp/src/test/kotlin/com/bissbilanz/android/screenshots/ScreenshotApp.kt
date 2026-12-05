package com.bissbilanz.android.screenshots

import android.app.Application
import androidx.work.Configuration

/** The test application: WorkManager starts on demand (the Foods screen reads the bulk import's work). */
class ScreenshotApp :
    Application(),
    Configuration.Provider {
    override val workManagerConfiguration: Configuration get() = Configuration.Builder().build()
}
