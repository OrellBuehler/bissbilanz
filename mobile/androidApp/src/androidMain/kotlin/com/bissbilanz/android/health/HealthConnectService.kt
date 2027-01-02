package com.bissbilanz.android.health

import android.content.Context
import androidx.health.connect.client.HealthConnectClient
import androidx.health.connect.client.HealthConnectFeatures
import androidx.health.connect.client.permission.HealthPermission
import androidx.health.connect.client.records.ActiveCaloriesBurnedRecord
import androidx.health.connect.client.records.ExerciseSessionRecord
import androidx.health.connect.client.records.HydrationRecord
import androidx.health.connect.client.records.MealType
import androidx.health.connect.client.records.NutritionRecord
import androidx.health.connect.client.records.Record
import androidx.health.connect.client.records.SleepSessionRecord
import androidx.health.connect.client.records.WeightRecord
import androidx.health.connect.client.records.metadata.DataOrigin
import androidx.health.connect.client.records.metadata.Metadata
import androidx.health.connect.client.request.AggregateGroupByPeriodRequest
import androidx.health.connect.client.request.AggregateRequest
import androidx.health.connect.client.request.ReadRecordsRequest
import androidx.health.connect.client.time.TimeRangeFilter
import androidx.health.connect.client.units.Energy
import androidx.health.connect.client.units.Mass
import androidx.health.connect.client.units.Volume
import com.bissbilanz.health.HealthMeal
import com.bissbilanz.util.Failures
import java.time.Instant
import java.time.LocalDate
import java.time.Period
import java.time.ZoneId
import java.time.temporal.ChronoUnit
import kotlin.coroutines.cancellation.CancellationException
import kotlin.math.roundToInt
import kotlin.reflect.KClass

/** A body-weight sample another app wrote to Health Connect. */
data class WeightSample(
    val date: String,
    val weightKg: Double,
    val time: Instant,
)

/** One night, aggregated from another app's sleep session and its stages. */
data class SleepNight(
    val date: String,
    val durationMinutes: Int,
    val quality: Double,
    val bedtime: Instant,
    val wakeTime: Instant,
    val wakeUps: Int,
)

/**
 * Health Connect access, mirroring the iOS HealthKitService surface: read and
 * write body weight and sleep, and write the meals and the daily water total.
 *
 * Every method degrades to a no-op or empty result when Health Connect is
 * missing or a permission was not granted, so callers never have to guard.
 */
class HealthConnectService(
    private val context: Context,
) {
    private fun report(e: Throwable) {
        if (e is CancellationException) throw e
        if (e is SecurityException) return
        Failures.report(e)
    }

    private fun client(): HealthConnectClient? = runCatching { HealthConnectClient.getOrCreate(context) }.getOrNull()

    val readPermissions =
        setOf(
            HealthPermission.getReadPermission(WeightRecord::class),
            HealthPermission.getReadPermission(SleepSessionRecord::class),
            HealthPermission.getReadPermission(ExerciseSessionRecord::class),
            HealthPermission.getReadPermission(ActiveCaloriesBurnedRecord::class),
        )

    val waterPermission = HealthPermission.getWritePermission(HydrationRecord::class)

    val writePermissions =
        setOf(
            HealthPermission.getWritePermission(WeightRecord::class),
            HealthPermission.getWritePermission(SleepSessionRecord::class),
            HealthPermission.getWritePermission(NutritionRecord::class),
            waterPermission,
        )

    val allPermissions = readPermissions + writePermissions

    /** Asked for on its own, when the user switches the background import on. */
    val backgroundPermission = HealthPermission.PERMISSION_READ_HEALTH_DATA_IN_BACKGROUND

    /** Whether this phone's Health Connect lets an app read while it is closed. */
    fun supportsBackgroundReads(): Boolean =
        client()?.features?.getFeatureStatus(HealthConnectFeatures.FEATURE_READ_HEALTH_DATA_IN_BACKGROUND) ==
            HealthConnectFeatures.FEATURE_STATUS_AVAILABLE

    fun isAvailable(): Boolean = HealthConnectClient.getSdkStatus(context) == HealthConnectClient.SDK_AVAILABLE

    /** True when the SDK is installable but not yet installed — the UI offers a Play link. */
    fun needsProviderUpdate(): Boolean =
        HealthConnectClient.getSdkStatus(context) == HealthConnectClient.SDK_UNAVAILABLE_PROVIDER_UPDATE_REQUIRED

    suspend fun grantedPermissions(): Set<String> = client()?.permissionController?.getGrantedPermissions() ?: emptySet()

    suspend fun has(permission: String): Boolean = permission in grantedPermissions()

    /** Revokes every Health Connect permission this app was granted. */
    suspend fun disconnect() {
        client()?.permissionController?.revokeAllPermissions()
    }

    // MARK: - Weight

    suspend fun readWeights(since: Instant): List<WeightSample> {
        val client = client() ?: return emptyList()
        if (!has(HealthPermission.getReadPermission(WeightRecord::class))) return emptyList()
        val zone = ZoneId.systemDefault()
        return runCatching {
            client
                .readRecords(
                    ReadRecordsRequest(
                        recordType = WeightRecord::class,
                        timeRangeFilter = TimeRangeFilter.after(since),
                    ),
                ).records
                .filterNot { it.isOwn() }
                .map { record ->
                    WeightSample(
                        date =
                            record.time
                                .atZone(zone)
                                .toLocalDate()
                                .toString(),
                        weightKg = record.weight.inKilograms,
                        // As precise as the import ledger keeps it.
                        time = record.time.truncatedTo(ChronoUnit.MILLIS),
                    )
                }
        }.onFailure(::report).getOrDefault(emptyList())
    }

    suspend fun writeWeight(
        weightKg: Double,
        date: String,
    ): Boolean {
        val client = client() ?: return false
        if (!has(HealthPermission.getWritePermission(WeightRecord::class))) return false
        val zone = ZoneId.systemDefault()
        val instant = LocalDate.parse(date).atStartOfDay(zone).toInstant()
        return runCatching {
            client.insertRecords(
                listOf(
                    WeightRecord(
                        weight = Mass.kilograms(weightKg),
                        time = instant,
                        zoneOffset = zone.rules.getOffset(instant),
                        metadata = upsertMetadata(weightRecordId(date)),
                    ),
                ),
            )
        }.onFailure(::report).isSuccess
    }

    /** Whether Health Connect holds a weight the app itself wrote for [date]. */
    suspend fun hasOwnWeight(date: String): Boolean = weightRecordId(date) in ownRecordIds(WeightRecord::class, date).orEmpty()

    suspend fun deleteOwnWeight(date: String): Boolean = deleteOwn(WeightRecord::class, weightRecordId(date))

    private fun weightRecordId(date: String) = "weight-$date"

    // MARK: - Sleep

    suspend fun readSleep(since: Instant): List<SleepNight> {
        val client = client() ?: return emptyList()
        if (!has(HealthPermission.getReadPermission(SleepSessionRecord::class))) return emptyList()
        val zone = ZoneId.systemDefault()
        return runCatching {
            client
                .readRecords(
                    ReadRecordsRequest(
                        recordType = SleepSessionRecord::class,
                        timeRangeFilter = TimeRangeFilter.after(since),
                    ),
                ).records
                .filterNot { it.isOwn() }
                .mapNotNull { session -> session.toNight(zone) }
        }.onFailure(::report).getOrDefault(emptyList())
    }

    suspend fun writeSleep(
        bedtime: Instant,
        wakeTime: Instant,
        date: String,
    ): Boolean {
        val client = client() ?: return false
        if (!has(HealthPermission.getWritePermission(SleepSessionRecord::class))) return false
        val zone = ZoneId.systemDefault()
        return runCatching {
            client.insertRecords(
                listOf(
                    SleepSessionRecord(
                        startTime = bedtime,
                        startZoneOffset = zone.rules.getOffset(bedtime),
                        endTime = wakeTime,
                        endZoneOffset = zone.rules.getOffset(wakeTime),
                        metadata = upsertMetadata(sleepRecordId(date)),
                    ),
                ),
            )
        }.onFailure(::report).isSuccess
    }

    /** Whether Health Connect holds a night the app itself wrote for [date]. */
    suspend fun hasOwnSleep(date: String): Boolean = sleepRecordId(date) in ownRecordIds(SleepSessionRecord::class, date).orEmpty()

    suspend fun deleteOwnSleep(date: String): Boolean = deleteOwn(SleepSessionRecord::class, sleepRecordId(date))

    private fun sleepRecordId(date: String) = "sleep-$date"

    // MARK: - The app's own records

    private fun Record.isOwn() = metadata.dataOrigin.packageName == context.packageName

    /**
     * The client ids of the app's own records around [date], a day more on either side for a
     * night's start and for a phone that changed its time zone. An app may read what it wrote
     * itself without the read permission. Null when they could not be read.
     */
    private suspend fun ownRecordIds(
        recordType: KClass<out Record>,
        date: String,
    ): List<String>? {
        val client = client() ?: return null
        val day = LocalDate.parse(date)
        return runCatching {
            client
                .readRecords(
                    ReadRecordsRequest(
                        recordType = recordType,
                        timeRangeFilter = TimeRangeFilter.between(day.minusDays(1).atStartOfDay(), day.plusDays(2).atStartOfDay()),
                        dataOriginFilter = setOf(DataOrigin(context.packageName)),
                    ),
                ).records
                .mapNotNull { it.metadata.clientRecordId }
        }.onFailure(::report).getOrNull()
    }

    private suspend fun deleteOwn(
        recordType: KClass<out Record>,
        clientRecordId: String,
    ): Boolean {
        val client = client() ?: return false
        return runCatching {
            client.deleteRecords(recordType, recordIdsList = emptyList(), clientRecordIdsList = listOf(clientRecordId))
        }.onFailure(::report).isSuccess
    }

    // MARK: - Activity calories

    /**
     * Active calories burned by workouts in `[start, end)`, summed per local day the
     * workout started on. One aggregate query per exercise session — Health Connect
     * has no per-session energy field on [ExerciseSessionRecord] itself, so the total
     * has to be pulled back out of [ActiveCaloriesBurnedRecord] for that session's
     * exact time window. Null when Health Connect could not be read.
     */
    suspend fun readWorkoutActiveCalories(
        start: Instant,
        end: Instant,
    ): Map<LocalDate, Int>? {
        val client = client() ?: return null
        if (!has(HealthPermission.getReadPermission(ExerciseSessionRecord::class)) ||
            !has(HealthPermission.getReadPermission(ActiveCaloriesBurnedRecord::class))
        ) {
            return null
        }
        val zone = ZoneId.systemDefault()
        return runCatching {
            val sessions = mutableListOf<ExerciseSessionRecord>()
            var pageToken: String? = null
            do {
                val response =
                    client.readRecords(
                        ReadRecordsRequest(
                            recordType = ExerciseSessionRecord::class,
                            timeRangeFilter = TimeRangeFilter.between(start, end),
                            pageToken = pageToken,
                        ),
                    )
                sessions += response.records
                pageToken = response.pageToken.takeUnless { it.isNullOrEmpty() }
            } while (pageToken != null)

            val totals = mutableMapOf<LocalDate, Int>()
            for (session in sessions) {
                val aggregate =
                    client.aggregate(
                        AggregateRequest(
                            metrics = setOf(ActiveCaloriesBurnedRecord.ACTIVE_CALORIES_TOTAL),
                            timeRangeFilter = TimeRangeFilter.between(session.startTime, session.endTime),
                        ),
                    )
                val kcal = aggregate[ActiveCaloriesBurnedRecord.ACTIVE_CALORIES_TOTAL]?.inKilocalories ?: continue
                val date = session.startTime.atZone(zone).toLocalDate()
                totals[date] = (totals[date] ?: 0) + kcal.roundToInt()
            }
            totals
        }.onFailure(::report).getOrNull()
    }

    /**
     * The whole active calories of each day from [firstDay] to [lastDay], as Health
     * Connect totals them: what two apps recorded at once counts once. Days without any
     * are left out. Null when Health Connect could not be read.
     */
    suspend fun readDailyActiveCalories(
        firstDay: LocalDate,
        lastDay: LocalDate,
    ): Map<LocalDate, Int>? {
        val client = client() ?: return null
        if (!has(HealthPermission.getReadPermission(ActiveCaloriesBurnedRecord::class))) return null
        return runCatching {
            client
                .aggregateGroupByPeriod(
                    AggregateGroupByPeriodRequest(
                        metrics = setOf(ActiveCaloriesBurnedRecord.ACTIVE_CALORIES_TOTAL),
                        timeRangeFilter = TimeRangeFilter.between(firstDay.atStartOfDay(), lastDay.plusDays(1).atStartOfDay()),
                        timeRangeSlicer = Period.ofDays(1),
                    ),
                ).mapNotNull { bucket ->
                    bucket.result[ActiveCaloriesBurnedRecord.ACTIVE_CALORIES_TOTAL]?.let { energy ->
                        bucket.startTime.toLocalDate() to energy.inKilocalories.roundToInt()
                    }
                }.filter { (_, kcal) -> kcal > 0 }
                .toMap()
        }.onFailure(::report).getOrNull()
    }

    // MARK: - Nutrition

    /**
     * Writes the day's [meals], and deletes what the app wrote for the day before and is not
     * among them any more: a deleted meal, or the one record a day had in older builds.
     */
    suspend fun writeMeals(
        date: String,
        meals: List<HealthMeal>,
    ): Boolean {
        val client = client() ?: return false
        if (!has(HealthPermission.getWritePermission(NutritionRecord::class))) return false
        val dayId = "nutrition-$date"
        val own = ownRecordIds(NutritionRecord::class, date) ?: return false
        val records = meals.mapIndexed { index, meal -> meal.toRecord(ZoneId.systemDefault(), upsertMetadata("$dayId-$index")) }
        val stale = own.filter { it.startsWith(dayId) } - records.mapNotNull { it.metadata.clientRecordId }.toSet()
        return runCatching {
            if (records.isNotEmpty()) client.insertRecords(records)
            if (stale.isNotEmpty()) {
                client.deleteRecords(NutritionRecord::class, recordIdsList = emptyList(), clientRecordIdsList = stale)
            }
        }.onFailure(::report).isSuccess
    }

    // MARK: - Water

    /**
     * The day's total as one record. Today's ends now, so an app that reads the day so far
     * counts all of it.
     */
    suspend fun writeWater(
        date: String,
        waterMl: Int,
    ): Boolean {
        val client = client() ?: return false
        if (!has(waterPermission)) return false
        val zone = ZoneId.systemDefault()
        val day = LocalDate.parse(date)
        val start = day.atStartOfDay(zone).toInstant()
        val dayEnd = day.plusDays(1).atStartOfDay(zone).toInstant()
        val now = Instant.now()
        val end = if (now.isAfter(start) && now.isBefore(dayEnd)) now else dayEnd
        return runCatching {
            client.insertRecords(
                listOf(
                    HydrationRecord(
                        startTime = start,
                        startZoneOffset = zone.rules.getOffset(start),
                        endTime = end,
                        endZoneOffset = zone.rules.getOffset(end),
                        volume = Volume.milliliters(waterMl.toDouble()),
                        metadata = upsertMetadata(waterRecordId(date)),
                    ),
                ),
            )
        }.onFailure(::report).isSuccess
    }

    suspend fun deleteWater(date: String): Boolean = deleteOwn(HydrationRecord::class, waterRecordId(date))

    private fun waterRecordId(date: String) = "water-$date"

    /**
     * Health Connect has no update call: inserting again would append a second
     * record for the same meal, and a reader sums the two. A stable clientRecordId
     * makes the insert an upsert instead, with the write time as the version so the
     * newest figures always win.
     */
    private fun upsertMetadata(clientRecordId: String): Metadata =
        Metadata.manualEntry(
            clientRecordId = clientRecordId,
            clientRecordVersion = System.currentTimeMillis(),
        )
}

/** A meal as one record. Health Connect wants it to last, so one eaten at once takes a minute. */
internal fun HealthMeal.toRecord(
    zone: ZoneId,
    metadata: Metadata,
): NutritionRecord {
    val start = Instant.ofEpochMilli(startMillis)
    val end = maxOf(Instant.ofEpochMilli(endMillis), start.plus(1, ChronoUnit.MINUTES))
    val type = MEAL_TYPES[mealType.lowercase()]
    return NutritionRecord(
        startTime = start,
        startZoneOffset = zone.rules.getOffset(start),
        endTime = end,
        endZoneOffset = zone.rules.getOffset(end),
        name = if (type == null) mealType else null,
        mealType = type ?: MealType.MEAL_TYPE_UNKNOWN,
        energy = amounts["calories"]?.let(Energy::kilocalories),
        protein = amounts["protein"]?.let(Mass::grams),
        totalCarbohydrate = amounts["carbs"]?.let(Mass::grams),
        totalFat = amounts["fat"]?.let(Mass::grams),
        dietaryFiber = amounts["fiber"]?.let(Mass::grams),
        sugar = amounts.massOf("sugar"),
        saturatedFat = amounts.massOf("saturatedFat"),
        monounsaturatedFat = amounts.massOf("monounsaturatedFat"),
        polyunsaturatedFat = amounts.massOf("polyunsaturatedFat"),
        cholesterol = amounts.massOf("cholesterol"),
        sodium = amounts.massOf("sodium"),
        potassium = amounts.massOf("potassium"),
        calcium = amounts.massOf("calcium"),
        iron = amounts.massOf("iron"),
        magnesium = amounts.massOf("magnesium"),
        phosphorus = amounts.massOf("phosphorus"),
        zinc = amounts.massOf("zinc"),
        copper = amounts.massOf("copper"),
        manganese = amounts.massOf("manganese"),
        chloride = amounts.massOf("chloride"),
        selenium = amounts.massOf("selenium"),
        iodine = amounts.massOf("iodine"),
        chromium = amounts.massOf("chromium"),
        molybdenum = amounts.massOf("molybdenum"),
        vitaminA = amounts.massOf("vitaminA"),
        thiamin = amounts.massOf("vitaminB1"),
        riboflavin = amounts.massOf("vitaminB2"),
        niacin = amounts.massOf("vitaminB3"),
        pantothenicAcid = amounts.massOf("vitaminB5"),
        vitaminB6 = amounts.massOf("vitaminB6"),
        biotin = amounts.massOf("vitaminB7"),
        folate = amounts.massOf("vitaminB9"),
        vitaminB12 = amounts.massOf("vitaminB12"),
        vitaminC = amounts.massOf("vitaminC"),
        vitaminD = amounts.massOf("vitaminD"),
        vitaminE = amounts.massOf("vitaminE"),
        vitaminK = amounts.massOf("vitaminK"),
        caffeine = amounts.massOf("caffeine"),
        metadata = metadata,
    )
}

private val MEAL_TYPES =
    mapOf(
        "breakfast" to MealType.MEAL_TYPE_BREAKFAST,
        "lunch" to MealType.MEAL_TYPE_LUNCH,
        "dinner" to MealType.MEAL_TYPE_DINNER,
        "snacks" to MealType.MEAL_TYPE_SNACK,
    )

/**
 * Folds a sleep session into the app's night shape. The night is filed under the
 * wake-up date, matching how the app (and iOS) attribute a night's sleep.
 */
internal fun SleepSessionRecord.toNight(zone: ZoneId): SleepNight? {
    val totalMinutes =
        java.time.Duration
            .between(startTime, endTime)
            .toMinutes()
            .toInt()
    if (totalMinutes <= 0) return null
    val awakeMinutes =
        stages
            .filter { it.stage == SleepSessionRecord.STAGE_TYPE_AWAKE }
            .sumOf {
                java.time.Duration
                    .between(it.startTime, it.endTime)
                    .toMinutes()
            }.toInt()
    val asleepMinutes = (totalMinutes - awakeMinutes).coerceAtLeast(0)
    return SleepNight(
        date = endTime.atZone(zone).toLocalDate().toString(),
        durationMinutes = asleepMinutes.takeIf { it > 0 } ?: totalMinutes,
        quality = derivedQuality(asleepMinutes, totalMinutes, stages),
        bedtime = startTime,
        wakeTime = endTime,
        wakeUps = stages.count { it.stage == SleepSessionRecord.STAGE_TYPE_AWAKE },
    )
}

/**
 * A 1–10 score standing in for the sleep quality the user would otherwise type.
 * Health Connect exposes no quality field, so this blends efficiency (time asleep
 * over time in bed) with duration against an 8h ideal — the same two signals the
 * iOS derivation leans on.
 */
internal fun derivedQuality(
    asleepMinutes: Int,
    totalMinutes: Int,
    stages: List<SleepSessionRecord.Stage>,
): Double {
    if (totalMinutes <= 0) return 5.0
    val efficiency = (asleepMinutes.toDouble() / totalMinutes).coerceIn(0.0, 1.0)
    val durationScore = (asleepMinutes / 480.0).coerceIn(0.0, 1.0)
    // Deep and REM sleep are the restorative stages; when a device reports them,
    // let them nudge the score rather than dominate it.
    val restorative =
        stages
            .filter {
                it.stage == SleepSessionRecord.STAGE_TYPE_DEEP || it.stage == SleepSessionRecord.STAGE_TYPE_REM
            }.sumOf {
                java.time.Duration
                    .between(it.startTime, it.endTime)
                    .toMinutes()
            }.toInt()
    val restorativeScore =
        if (asleepMinutes > 0 && restorative > 0) {
            (restorative.toDouble() / asleepMinutes / 0.45).coerceIn(0.0, 1.0)
        } else {
            null
        }

    val blended =
        if (restorativeScore != null) {
            0.4 * efficiency + 0.4 * durationScore + 0.2 * restorativeScore
        } else {
            0.5 * efficiency + 0.5 * durationScore
        }
    return ((blended * 9) + 1).roundToInt().coerceIn(1, 10).toDouble()
}
