package com.bissbilanz.android.navigation

import android.content.Context
import android.content.SharedPreferences

/** The device-local bottom bar setup: which tabs, in what order, and where the app opens. */
class NavTabPrefs(
    context: Context,
) {
    val prefs: SharedPreferences = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)

    data class Config(
        val tabs: List<String>,
        val landing: String?,
        /** Training is switched on, so it can be a tab. */
        val training: Boolean = false,
    )

    fun read(): Config {
        val training = prefs.getBoolean(KEY_TRAINING, false)
        return Config(NavTabs.offered(tabs(), training), prefs.getString(KEY_LANDING, null), training)
    }

    /** Migrates the old unordered set into the ordered list the first time it is read. */
    fun tabs(): List<String> {
        val stored = prefs.getString(KEY_TABS, null)
        val legacy = prefs.getStringSet(KEY_LEGACY_TABS, null)
        val tabs = NavTabs.load(stored, legacy)
        if (stored == null && legacy != null) setTabs(tabs)
        return tabs
    }

    fun setTabs(ids: List<String>) {
        prefs.edit().putString(KEY_TABS, NavTabs.serialize(ids)).apply()
    }

    fun setLanding(id: String) {
        prefs.edit().putString(KEY_LANDING, id).apply()
    }

    /** What the account says, kept here so the bar is right from the first frame. */
    fun setTraining(enabled: Boolean) {
        if (prefs.getBoolean(KEY_TRAINING, false) != enabled) prefs.edit().putBoolean(KEY_TRAINING, enabled).apply()
    }

    /** Puts Training on the bar, in the place of [replaced] when it is full. */
    fun addTraining(replaced: String? = null) {
        val tabs = tabs()
        if (NavTabs.TRAINING in tabs) return
        prefs
            .edit()
            .putString(KEY_TABS, NavTabs.serialize(NavTabs.withTraining(tabs, replaced)))
            .putString(KEY_TRAINING_REPLACED, replaced)
            .apply()
    }

    /** Takes Training off the bar again and gives the tab it replaced its place back. */
    fun removeTraining() {
        prefs
            .edit()
            .putString(KEY_TABS, NavTabs.serialize(NavTabs.withoutTraining(tabs(), prefs.getString(KEY_TRAINING_REPLACED, null))))
            .remove(KEY_TRAINING_REPLACED)
            .apply()
    }

    companion object {
        const val PREFS_NAME = "nav_tabs"
        const val KEY_TABS = "tab_order"
        const val KEY_LEGACY_TABS = "selected_tabs"
        const val KEY_LANDING = "landing_tab"
        const val KEY_TRAINING = "training_enabled"
        const val KEY_TRAINING_REPLACED = "training_replaced"
    }
}
