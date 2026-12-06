package com.bissbilanz.android.appfunctions

import android.app.Application
import android.content.Context
import android.content.Intent
import androidx.test.core.app.ApplicationProvider
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.w3c.dom.Element
import java.io.File
import javax.xml.parsers.DocumentBuilderFactory
import kotlin.test.assertEquals
import kotlin.test.assertNotNull
import kotlin.test.assertTrue

/**
 * App Functions fail silently: a function missing from the generated schema, or a manifest
 * entry naming the wrong file, is simply never offered to an assistant. So pin the generated
 * inventory (the XML KSP writes to assets/) and the service declaration the platform reads.
 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [31], application = AppFunctionInventoryTest.TestApp::class)
class AppFunctionInventoryTest {
    class TestApp : Application()

    private val context: Context get() = ApplicationProvider.getApplicationContext()

    @Test
    fun theGeneratedSchemaDeclaresEveryFunction() {
        assertEquals(EXPECTED.map { "$ENTRY_POINT#$it" }.toSet(), functions().map { it.text("id") }.toSet())
    }

    @Test
    fun theSettingSwitchesEveryDeclaredFunction() {
        assertEquals(functions().map { it.text("id") }.toSet(), appFunctionIds().toSet())
    }

    @Test
    fun everyFunctionAndParameterIsDescribedForTheAssistant() {
        functions().forEach { function ->
            val id = function.text("id")
            assertTrue(function.text("description").isNotBlank(), "$id has no description")
            assertTrue(function.text("enabledByDefault") == "true", "$id is disabled by default")
            function.children("parameters").forEach { parameter ->
                assertTrue(parameter.text("description").isNotBlank(), "$id: ${parameter.text("name")} has no description")
            }
        }
    }

    @Test
    fun onlyTheValuesAnAssistantMustSendAreRequired() {
        val required =
            functions().associate { function ->
                function.text("id").substringAfter('#') to
                    function
                        .children("parameters")
                        .filter { it.text("isRequired") == "true" }
                        .map { it.text("name") }
                        .toSet()
            }

        assertEquals(
            mapOf(
                "getDailyStatus" to emptySet(),
                "searchFoods" to emptySet(),
                "logFood" to emptySet(),
                "quickLogFood" to setOf("name", "calories"),
                "logWater" to setOf("amountMl"),
                "logWeight" to setOf("weightKg"),
                "startFast" to emptySet(),
                "endFast" to emptySet(),
            ),
            required,
        )
    }

    @Test
    fun onlyTheSystemCanBindTheService() {
        val services =
            context.packageManager.queryIntentServices(
                Intent(SERVICE_ACTION).setPackage(context.packageName),
                0,
            )

        val service = assertNotNull(services.singleOrNull()?.serviceInfo, "no service handles $SERVICE_ACTION")
        assertEquals("com.bissbilanz.android.appfunctions.BissbilanzAppFunctionService", service.name)
        assertEquals("android.permission.BIND_APP_FUNCTION_SERVICE", service.permission)
        assertTrue(service.exported)
    }

    @Test
    fun theManifestPointsAtTheGeneratedSchema() {
        val manifest = File("src/androidMain/AndroidManifest.xml").readText()

        assertTrue(
            "android:value=\"$SCHEMA_FILE\"" in manifest,
            "the service's android.app.appfunctions.v2 property must name $SCHEMA_FILE",
        )
        assertTrue("@xml/app_functions_metadata" in manifest, "the app metadata property is missing")
    }

    private fun functions(): List<Element> {
        val stream = assertNotNull(javaClass.classLoader?.getResourceAsStream("assets/$SCHEMA_FILE"), "KSP did not generate $SCHEMA_FILE")
        val document = stream.use { DocumentBuilderFactory.newInstance().newDocumentBuilder().parse(it) }
        return document.documentElement.children("appfunction")
    }

    private fun Element.children(tag: String): List<Element> =
        (0 until childNodes.length).map { childNodes.item(it) }.filterIsInstance<Element>().filter { it.tagName == tag }

    private fun Element.text(tag: String): String = children(tag).firstOrNull()?.textContent.orEmpty()

    companion object {
        private const val ENTRY_POINT = "com.bissbilanz.android.appfunctions.BaseBissbilanzAppFunctionService"
        private const val SCHEMA_FILE = "bissbilanz_app_functions.xml"
        private const val SERVICE_ACTION = "android.app.appfunctions.AppFunctionService"
        private val EXPECTED =
            listOf("getDailyStatus", "searchFoods", "logFood", "quickLogFood", "logWater", "logWeight", "startFast", "endFast")
    }
}
