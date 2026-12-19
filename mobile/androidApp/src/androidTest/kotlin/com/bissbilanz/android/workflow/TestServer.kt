package com.bissbilanz.android.workflow

import com.bissbilanz.android.BuildConfig
import org.json.JSONArray
import org.json.JSONObject
import java.net.HttpURLConnection
import java.net.URL
import java.net.URLEncoder

/**
 * The e2e server (`TEST_MODE`, see mobile-android-e2e.yml) seen directly over HTTP with the
 * test token, independent of the app's own API client: what a test seeds before it drives the
 * UI, and the ground truth it checks the app's writes against afterwards.
 */
object TestServer {
    private val baseUrl = BuildConfig.BASE_URL
    val token: String = BuildConfig.TEST_AUTH_TOKEN

    /** False while the emulator's network is still coming back, which the app may report as online already. */
    fun isReachable(): Boolean = runCatching { call("GET", "/api/health") }.isSuccess

    fun createFood(food: TestFood): String {
        val body =
            JSONObject()
                .put("name", food.name)
                .put("servingSize", food.servingSize)
                .put("servingUnit", "g")
                .put("calories", food.calories)
                .put("protein", food.protein)
                .put("carbs", food.carbs)
                .put("fat", food.fat)
                .put("fiber", food.fiber)
        food.barcode?.let { body.put("barcode", it) }
        return JSONObject(call("POST", "/api/foods", body)).getJSONObject("food").getString("id")
    }

    fun foodsNamed(name: String): List<JSONObject> =
        JSONObject(call("GET", "/api/foods?q=${encode(name)}"))
            .getJSONArray("foods")
            .objects()
            .filter { it.getString("name") == name }

    fun deleteFood(id: String) {
        call("DELETE", "/api/foods/$id?force=true")
    }

    fun entries(date: String): List<JSONObject> =
        JSONObject(call("GET", "/api/entries?date=$date&limit=100")).getJSONArray("entries").objects()

    fun createEntry(
        foodId: String,
        meal: String,
        servings: Double,
        date: String,
    ) {
        val body =
            JSONObject()
                .put("foodId", foodId)
                .put("mealType", meal)
                .put("servings", servings)
                .put("date", date)
        call("POST", "/api/entries", body)
    }

    fun deleteEntry(id: String) {
        call("DELETE", "/api/entries/$id")
    }

    fun recipesNamed(name: String): List<JSONObject> =
        JSONObject(call("GET", "/api/recipes?q=${encode(name)}"))
            .getJSONArray("recipes")
            .objects()
            .filter { it.getString("name") == name }

    /** One serving of [grams] of the food [foodId], with one cooking step, [step]. */
    fun createRecipe(
        name: String,
        foodId: String,
        grams: Double,
        step: String,
    ): String {
        val ingredient = JSONObject().put("foodId", foodId).put("quantity", grams).put("servingUnit", "g")
        val body =
            JSONObject()
                .put("name", name)
                .put("totalServings", 1)
                .put("ingredients", JSONArray().put(ingredient))
                .put("steps", JSONArray().put(JSONObject().put("text", step)))
        return JSONObject(call("POST", "/api/recipes", body)).getJSONObject("recipe").getString("id")
    }

    fun deleteRecipe(id: String) {
        call("DELETE", "/api/recipes/$id?force=true")
    }

    fun weightsOn(date: String): List<JSONObject> =
        JSONObject(call("GET", "/api/weight")).getJSONArray("entries").objects().filter { it.getString("entryDate") == date }

    fun deleteWeight(id: String) {
        call("DELETE", "/api/weight/$id")
    }

    fun fasts(): List<JSONObject> = JSONObject(call("GET", "/api/fasts?limit=200")).getJSONArray("sessions").objects()

    fun deleteFast(id: String) {
        call("DELETE", "/api/fasts/$id")
    }

    fun deleteDayProperties(date: String) {
        call("DELETE", "/api/day-properties/$date")
    }

    fun goals(): Goals {
        val goals = JSONObject(call("GET", "/api/goals")).getJSONObject("goals")
        return Goals(
            protein = goals.getDouble("proteinGoal"),
            carbs = goals.getDouble("carbGoal"),
            fat = goals.getDouble("fatGoal"),
            fiber = goals.getDouble("fiberGoal"),
        )
    }

    /** What Today shows for [date]: every entry's macros times its servings. */
    fun dayTotals(date: String): Totals =
        entries(date).fold(Totals.ZERO) { sum, entry ->
            val servings = entry.optDouble("servings", 1.0)
            sum +
                Totals(
                    calories = entry.number("calories") * servings,
                    protein = entry.number("protein") * servings,
                    carbs = entry.number("carbs") * servings,
                    fat = entry.number("fat") * servings,
                    fiber = entry.number("fiber") * servings,
                )
        }

    private fun JSONObject.number(key: String): Double = if (isNull(key)) 0.0 else getDouble(key)

    private fun call(
        method: String,
        path: String,
        body: JSONObject? = null,
    ): String {
        val connection = URL(baseUrl + path).openConnection() as HttpURLConnection
        try {
            connection.requestMethod = method
            connection.connectTimeout = 15_000
            connection.readTimeout = 30_000
            connection.setRequestProperty("Authorization", "Bearer $token")
            connection.setRequestProperty("Accept", "application/json")
            if (body != null) {
                connection.doOutput = true
                connection.setRequestProperty("Content-Type", "application/json")
                connection.outputStream.use { it.write(body.toString().toByteArray()) }
            }
            val status = connection.responseCode
            val stream = if (status < 400) connection.inputStream else connection.errorStream
            val text = stream?.bufferedReader()?.use { it.readText() }.orEmpty()
            check(status in 200..299) { "$method $path answered $status: $text" }
            return text
        } finally {
            connection.disconnect()
        }
    }

    private fun encode(value: String) = URLEncoder.encode(value, "UTF-8")

    private fun JSONArray.objects(): List<JSONObject> = (0 until length()).map { getJSONObject(it) }
}

data class TestFood(
    val name: String,
    val calories: Double,
    val protein: Double,
    val carbs: Double,
    val fat: Double,
    val fiber: Double,
    val servingSize: Double = 100.0,
    val barcode: String? = null,
) {
    fun totals(servings: Double) = Totals(calories * servings, protein * servings, carbs * servings, fat * servings, fiber * servings)
}

data class Totals(
    val calories: Double,
    val protein: Double,
    val carbs: Double,
    val fat: Double,
    val fiber: Double,
) {
    operator fun plus(other: Totals) =
        Totals(calories + other.calories, protein + other.protein, carbs + other.carbs, fat + other.fat, fiber + other.fiber)

    operator fun div(divisor: Double) = Totals(calories / divisor, protein / divisor, carbs / divisor, fat / divisor, fiber / divisor)

    companion object {
        val ZERO = Totals(0.0, 0.0, 0.0, 0.0, 0.0)
    }
}

data class Goals(
    val protein: Double,
    val carbs: Double,
    val fat: Double,
    val fiber: Double,
)
