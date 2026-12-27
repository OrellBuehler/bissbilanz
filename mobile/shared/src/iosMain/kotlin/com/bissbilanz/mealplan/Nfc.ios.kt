package com.bissbilanz.mealplan

import platform.Foundation.NSString
import platform.Foundation.precomposedStringWithCanonicalMapping

@Suppress("CAST_NEVER_SUCCEEDS")
internal actual fun nfc(value: String): String = (value as NSString).precomposedStringWithCanonicalMapping
