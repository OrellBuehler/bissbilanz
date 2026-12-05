package com.bissbilanz.android

import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow

/**
 * Debug-only stand-in for the camera: the workflow tests hand the barcode scanner a barcode
 * here, and the scanner screen treats it exactly like one ML Kit read from a frame. The
 * screen only collects it behind `BuildConfig.DEBUG`, a compile-time constant, so release
 * builds drop the whole thing.
 */
object ScannerTestSeam {
    private val _barcode = MutableStateFlow<String?>(null)

    /** A barcode the scanner on screen should look up as if it had just been read, once. */
    val barcode: StateFlow<String?> = _barcode.asStateFlow()

    fun scan(barcode: String) {
        _barcode.value = barcode
    }

    fun consume() {
        _barcode.value = null
    }
}
