package com.bissbilanz.mealplan

import java.text.Normalizer

internal actual fun nfc(value: String): String = Normalizer.normalize(value, Normalizer.Form.NFC)
