package com.bissbilanz.android.appfunctions

import android.app.Application
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import androidx.test.core.app.ApplicationProvider
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.w3c.dom.Element
import java.io.File
import javax.xml.parsers.DocumentBuilderFactory
import kotlin.test.assertEquals
import kotlin.test.assertFalse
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
            assertTrue(function.text("enabledByDefault") == "false", "$id is offered before AppFunctionsAccess enabled it")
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
    fun onlyTheSystemCanBindTheServiceAndOnlyFromAndroid16() {
        val intent = Intent(SERVICE_ACTION).setPackage(context.packageName)
        val services = context.packageManager.queryIntentServices(intent, PackageManager.MATCH_DISABLED_COMPONENTS)

        val service = assertNotNull(services.singleOrNull()?.serviceInfo, "no service handles $SERVICE_ACTION")
        assertEquals("com.bissbilanz.android.appfunctions.BissbilanzAppFunctionService", service.name)
        assertEquals("android.permission.BIND_APP_FUNCTION_SERVICE", service.permission)
        assertTrue(service.exported)
        assertFalse(service.enabled, "below API 36 its base class and the bind permission don't exist")
        assertTrue(context.packageManager.queryIntentServices(intent, 0).isEmpty())
        assertTrue(
            "<bool name=\"app_functions_service_enabled\">true</bool>" in File("src/androidMain/res/values-v36/bools.xml").readText(),
            "the service must be enabled from API 36 on",
        )
    }

    /**
     * The names and types the assistant calls with and gets back. An assistant that learned the
     * old ones fails on a renamed function, parameter or field, so a change shows up here first.
     */
    @Test
    fun theFunctionSignaturesMatchTheGolden() {
        val actual = signatures()
        File("build/appfunctions-schema.txt").writeText(actual)

        assertEquals(
            File(GOLDEN).readText(),
            actual,
            "The generated App Functions changed. If that is intended, copy build/appfunctions-schema.txt to $GOLDEN.",
        )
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

    private fun schema(): Element {
        val stream = assertNotNull(javaClass.classLoader?.getResourceAsStream("assets/$SCHEMA_FILE"), "KSP did not generate $SCHEMA_FILE")
        return stream.use { DocumentBuilderFactory.newInstance().newDocumentBuilder().parse(it) }.documentElement
    }

    private fun functions(): List<Element> = schema().children("appfunction")

    private fun signatures(): String {
        val functions =
            functions().map { function ->
                val parameters =
                    function.children("parameters").joinToString { parameter ->
                        val optional = if (parameter.text("isRequired") == "true") "" else " = omitted"
                        "${parameter.text("name")}: ${type(parameter.children("dataTypeMetadata").single())}$optional"
                    }
                val response =
                    type(
                        function
                            .children("response")
                            .single()
                            .children("valueType")
                            .single(),
                    )
                "fun ${function.text("id").substringAfter('#')}($parameters): $response"
            }
        val types =
            schema()
                .children("AppFunctionComponentMetadataDocument")
                .flatMap { it.children("dataTypes") }
                .flatMap { it.children("dataTypeMetadata") }
                .map { type ->
                    val properties =
                        type.children("properties").joinToString("\n") { property ->
                            "    ${property.text("name")}: ${type(property.children("dataTypeMetadata").single())}"
                        }
                    "class ${type.text("objectQualifiedName").substringAfterLast('.')} {\n$properties\n}"
                }.sorted()
        return (functions + types).joinToString("\n") + "\n"
    }

    private fun type(metadata: Element): String {
        val name =
            metadata.text("dataTypeReference").ifEmpty { null }?.substringAfterLast('.')
                ?: metadata.children("itemType").singleOrNull()?.let { "List<${type(it)}>" }
                ?: TYPES[metadata.text("type")]
                ?: "type ${metadata.text("type")}"
        return if (metadata.text("isNullable") == "true") "$name?" else name
    }

    private fun Element.children(tag: String): List<Element> =
        (0 until childNodes.length).map { childNodes.item(it) }.filterIsInstance<Element>().filter { it.tagName == tag }

    private fun Element.text(tag: String): String = children(tag).firstOrNull()?.textContent.orEmpty()

    companion object {
        private const val ENTRY_POINT = "com.bissbilanz.android.appfunctions.BaseBissbilanzAppFunctionService"
        private const val SCHEMA_FILE = "bissbilanz_app_functions.xml"
        private const val SERVICE_ACTION = "android.app.appfunctions.AppFunctionService"
        private const val GOLDEN = "src/test/appfunctions/schema.txt"
        private val TYPES = mapOf("1" to "Boolean", "4" to "Double", "6" to "Long", "7" to "Int", "8" to "String")
        private val EXPECTED =
            listOf("getDailyStatus", "searchFoods", "logFood", "quickLogFood", "logWater", "logWeight", "startFast", "endFast")
    }
}
