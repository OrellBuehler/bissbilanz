package com.bissbilanz.android.navigation

import org.junit.Test
import org.w3c.dom.Element
import java.io.File
import javax.xml.parsers.DocumentBuilderFactory
import kotlin.test.assertEquals
import kotlin.test.assertTrue

/**
 * Predictive back on Android 13 to 15 needs the manifest opt-in, and with it the system stops
 * delivering `onBackPressed` and `KEYCODE_BACK`: back is only ever taken through the dispatcher's
 * handlers, each enabled only while it has something to go back to.
 */
class PredictiveBackSetupTest {
    private val android = "http://schemas.android.com/apk/res/android"

    @Test
    fun theAppOptsInAndNoActivityOptsOut() {
        val manifest =
            DocumentBuilderFactory
                .newInstance()
                .apply { isNamespaceAware = true }
                .newDocumentBuilder()
                .parse(File(moduleRoot(), "src/androidMain/AndroidManifest.xml"))
                .documentElement
        val application = manifest.getElementsByTagName("application").item(0) as Element
        assertEquals("true", application.getAttributeNS(android, "enableOnBackInvokedCallback"))

        val activities = manifest.getElementsByTagName("activity")
        val optedOut =
            (0 until activities.length)
                .map { activities.item(it) as Element }
                .filter { it.getAttributeNS(android, "enableOnBackInvokedCallback") == "false" }
                .map { it.getAttributeNS(android, "name") }
        assertTrue(optedOut.isEmpty(), "activities without predictive back: $optedOut")
    }

    @Test
    fun backIsOnlyTakenThroughDispatcherHandlers() {
        val legacy = Regex("""fun onBackPressed\(|KEYCODE_BACK|OnBackPressedCallback|OnBackInvokedCallback""")
        assertTrue(offenders(legacy).isEmpty(), "use BackGestureHandler or BackHandler instead:\n${offenders(legacy).joinToString("\n")}")
    }

    /** `enabled` defaults to true, and an always enabled handler takes the back-to-home preview away. */
    @Test
    fun everyBackHandlerSaysWhenItIsEnabled() {
        val call = Regex("""\b(BackHandler|PredictiveBackHandler)\s*(\{|\((?![^)]*\benabled\b))""")
        assertTrue(
            offenders(call).isEmpty(),
            "pass enabled = while there is something to go back to:\n${offenders(call).joinToString("\n")}",
        )
    }

    private fun offenders(pattern: Regex): List<String> {
        val root = moduleRoot()
        return listOf(File(root, "src/androidMain/kotlin"), File(root, "../wearApp/src/main/kotlin"))
            .flatMap { sources ->
                sources
                    .walkTopDown()
                    .filter { it.extension == "kt" }
                    .flatMap { file ->
                        file.readLines().mapIndexedNotNull { index, line ->
                            if (pattern.containsMatchIn(line)) "${file.relativeTo(root)}:${index + 1}: ${line.trim()}" else null
                        }
                    }.toList()
            }
    }

    private fun moduleRoot(): File {
        var dir: File? = File(".").absoluteFile
        while (dir != null) {
            if (File(dir, "src/androidMain/res/values/strings.xml").isFile) return dir
            dir = dir.parentFile
        }
        error("could not locate the androidApp module from ${File(".").absolutePath}")
    }
}
