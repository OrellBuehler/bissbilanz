package com.bissbilanz.android.training

import android.content.Context
import com.bissbilanz.training.LocalizedText
import com.bissbilanz.training.TrainingCatalog
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withContext

/** The exercises, activities, rules and instructions shipped with the app, read once. */
class TrainingAssets(
    context: Context,
) {
    private val assets = context.assets
    private val mutex = Mutex()
    private var catalog: TrainingCatalog? = null
    private var howTo: Map<String, LocalizedText>? = null

    suspend fun catalog(): TrainingCatalog =
        mutex.withLock {
            catalog ?: withContext(Dispatchers.IO) {
                TrainingCatalog.parse(read("catalog"), read("activities"), read("rules"))
            }.also { catalog = it }
        }

    suspend fun howTo(): Map<String, LocalizedText> =
        mutex.withLock {
            howTo ?: withContext(Dispatchers.IO) { TrainingCatalog.parseHowTo(read("texts")) }.also { howTo = it }
        }

    private fun read(name: String): String = assets.open("training/$name.json").bufferedReader().use { it.readText() }
}
