package com.bissbilanz.fixtures

import com.bissbilanz.api.generated.model.TrainingItem
import com.bissbilanz.api.generated.model.TrainingSessionDoc
import com.bissbilanz.api.generated.model.TrainingSet
import com.bissbilanz.api.generated.model.TrainingSetActual
import com.bissbilanz.api.generated.model.TrainingSetTarget
import com.bissbilanz.training.ACTIVITY_STRENGTH
import com.bissbilanz.training.EffortPrompt
import com.bissbilanz.training.EffortScale
import com.bissbilanz.training.LastSet
import com.bissbilanz.training.PrefillInput
import com.bissbilanz.training.SetField
import com.bissbilanz.training.TrainingCatalog
import com.bissbilanz.training.WorkoutEvent
import com.bissbilanz.training.WorkoutHold
import com.bissbilanz.training.WorkoutState
import com.bissbilanz.training.applyEvent
import com.bissbilanz.training.cardioMinutes
import com.bissbilanz.training.effortFromInput
import com.bissbilanz.training.effortLabel
import com.bissbilanz.training.emptyTrainingDoc
import com.bissbilanz.training.isoInstant
import com.bissbilanz.training.nextSetId
import com.bissbilanz.training.phaseAt
import com.bissbilanz.training.prefill
import com.bissbilanz.training.sessionEnergy
import com.bissbilanz.training.settle
import com.bissbilanz.training.suggestedEnd
import com.bissbilanz.training.unansweredEffort
import kotlinx.serialization.builtins.ListSerializer
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.booleanOrNull
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.decodeFromJsonElement
import kotlinx.serialization.json.doubleOrNull
import kotlinx.serialization.json.encodeToJsonElement
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import kotlinx.serialization.json.put
import java.io.File
import java.time.Instant
import kotlin.test.Test

/** The training rules against the cases the web and iOS suites assert too. */
class SharedTrainingFixturesTest {
    private val catalog: TrainingCatalog =
        TrainingCatalog.parse(dist("catalog.json"), dist("activities.json"), dist("rules.json"))

    private val workouts =
        fixtureJson
            .parseToJsonElement(File("../../tests/fixtures/shared/workout-session.json").readText())
            .jsonObject
            .getValue("workouts")
            .jsonObject
            .mapValues { fixtureJson.decodeFromJsonElement(ListSerializer(TrainingItem.serializer()), it.value) }

    @Test
    fun workoutSession() =
        runFixture("workout-session.json") { case ->
            when (case.fn) {
                "workoutSession" -> workout(case.input)
                "prefill" -> prefilled(case.input)
                else -> error("no Kotlin harness for fn ${case.fn}")
            }
        }

    @Test
    fun cardio() =
        runFixture("training-cardio.json") { case ->
            val minutes = case.input["minutes"]?.jsonPrimitive?.doubleOrNull
            val endedAt = minutes?.let { isoInstant(START + (it * 60_000).toLong()) }
            val doc = cardioDoc(case.input)
            when (case.fn) {
                "cardioMinutes" -> {
                    cardioMinutes(isoInstant(START), endedAt, doc, catalog)?.let { fixtureJson.encodeToJsonElement(it) } ?: JsonNull
                }

                "sessionEnergy" -> {
                    sessionEnergy(isoInstant(START), endedAt, doc, catalog)?.let {
                        buildJsonObject {
                            put("netKcal", it.netKcal)
                            put("met", it.met)
                        }
                    } ?: JsonNull
                }

                else -> {
                    error("no Kotlin harness for fn ${case.fn}")
                }
            }
        }

    @Test
    fun effort() =
        runFixture("training-effort.json") { case ->
            val scale = EffortScale.of(case.input.text("scale"))
            when (case.fn) {
                "effortFromInput" -> JsonPrimitive(effortFromInput(case.input.number("value")!!, scale))
                "effortLabel" -> JsonPrimitive(effortLabel(case.input.number("effort")!!, scale))
                else -> error("no Kotlin harness for fn ${case.fn}")
            }
        }

    private fun workout(input: JsonObject): JsonElement {
        var state =
            WorkoutState(
                id = "w",
                date = "2026-03-02",
                startedAt = isoInstant(START),
                doc = emptyTrainingDoc(ACTIVITY_STRENGTH).copy(items = workouts.getValue(input.text("workout")!!)),
            )
        var now = START
        for (step in input.getValue("steps").jsonArray.map { it.jsonObject }) {
            now = at(step.number("at")!!)
            state = state.applyEvent(event(step.getValue("event").jsonObject), now)
        }
        input.number("now")?.let { now = at(it) }
        return view(state.settle(now), now)
    }

    private fun view(
        state: WorkoutState,
        now: Long,
    ): JsonObject {
        val doc = state.doc
        return buildJsonObject {
            put("phase", state.phaseAt(now).name.lowercase())
            put("next", state.nextSetId())
            put("rev", doc.rev)
            put("endedAt", seconds(state.endedAt))
            put("picked", state.pickedItemId)
            put(
                "rest",
                state.rest?.let {
                    buildJsonObject {
                        put("setId", it.setId)
                        put("startedAt", seconds(it.startedAt))
                        put("endsAt", seconds(it.endsAt))
                    }
                } ?: JsonNull,
            )
            put("hold", state.hold?.let(::holdView) ?: JsonNull)
            put("leftDone", state.leftDone?.let { fixtureJson.encodeToJsonElement(it) } ?: JsonNull)
            put("effortAskedFor", state.effortAskedFor)
            put("suggestedEnd", seconds(state.suggestedEnd()))
            put("unanswered", JsonArray(state.unansweredEffort(EffortPrompt.LAST).map(::JsonPrimitive)))
            put(
                "items",
                JsonArray(
                    doc.items.map { item ->
                        JsonObject(
                            fixtureJson.encodeToJsonElement(item).jsonObject +
                                ("sets" to JsonArray(item.sets.map { JsonPrimitive(it.id) })),
                        )
                    },
                ),
            )
            put("sets", JsonObject(doc.items.flatMap { it.sets }.associate { it.id to setView(it) }))
        }
    }

    private fun holdView(hold: WorkoutHold) =
        buildJsonObject {
            put("setId", hold.setId)
            put("side", hold.side?.name?.lowercase())
            put("startedAt", seconds(hold.startedAt))
            put("endsAt", seconds(hold.endsAt))
        }

    private fun setView(set: TrainingSet): JsonObject {
        val row = fixtureJson.encodeToJsonElement(set).jsonObject
        val actual = set.actual?.let { fixtureJson.encodeToJsonElement(it).jsonObject }.orEmpty()
        return JsonObject(
            row + actual + mapOf("startedAt" to JsonPrimitive(seconds(set.startedAt)), "doneAt" to JsonPrimitive(seconds(set.doneAt))),
        )
    }

    private fun event(event: JsonObject): WorkoutEvent {
        fun id(key: String) = event.text(key)!!
        return when (val type = id("type")) {
            "done" -> {
                WorkoutEvent.Done(
                    id("setId"),
                    needsWeight = event.flag("needsWeight"),
                    effortPrompt = EffortPrompt.of(event.text("effortPrompt")),
                    remote = event.flag("remote"),
                )
            }

            "adjust" -> {
                WorkoutEvent.Adjust(id("setId"), field(id("field")), event.number("delta")!!, event.flag("signed"))
            }

            "edit" -> {
                WorkoutEvent.Edit(
                    id("setId"),
                    event.getValue("patch").jsonObject.entries.associate { (key, value) ->
                        field(key) to value.jsonPrimitive.doubleOrNull
                    },
                )
            }

            "skipSet" -> WorkoutEvent.SkipSet(id("setId"))
            "skipItem" -> WorkoutEvent.SkipItem(id("itemId"))
            "undo" -> WorkoutEvent.Undo(id("setId"))
            "addSet" -> WorkoutEvent.AddSet(id("itemId"), id("setId"), event.text("kind"))
            "removeSet" -> WorkoutEvent.RemoveSet(id("setId"))
            "addItem" -> WorkoutEvent.AddItem(item(event))
            "removeItem" -> WorkoutEvent.RemoveItem(id("itemId"))
            "moveItem" -> WorkoutEvent.MoveItem(id("itemId"), event.number("toIndex")!!.toInt())
            "swapItem" -> WorkoutEvent.SwapItem(id("itemId"), item(event))
            "setGroup" -> WorkoutEvent.SetGroup(id("itemId"), event.text("group"))

            "configureItem" -> {
                when {
                    "restSec" in event -> WorkoutEvent.SetRest(id("itemId"), event.number("restSec")!!.toInt())
                    "note" in event -> WorkoutEvent.SetNote(id("itemId"), event.text("note"))
                    else -> WorkoutEvent.SetWeightStep(id("itemId"), event.number("weightStepKg"))
                }
            }

            "pick" -> WorkoutEvent.Pick(id("itemId"))
            "extendRest" -> WorkoutEvent.ExtendRest(event.number("seconds")!!.toInt())
            "skipRest" -> WorkoutEvent.SkipRest
            "startHold" -> WorkoutEvent.StartHold(id("setId"))
            "stopHold" -> WorkoutEvent.StopHold
            "effort" -> WorkoutEvent.Effort(id("setId"), event.number("value"))
            "finish" -> WorkoutEvent.Finish(event.number("at")?.let { isoInstant(at(it)) })
            else -> error("no Kotlin event for $type")
        }
    }

    private fun item(event: JsonObject) = fixtureJson.decodeFromJsonElement<TrainingItem>(event.getValue("item"))

    private fun prefilled(input: JsonObject): JsonElement {
        val values =
            prefill(
                PrefillInput(
                    index = input.number("index")!!.toInt(),
                    kind = input.text("kind")!!,
                    range = (input["range"] as? JsonArray)?.map { it.jsonPrimitive.content.toInt() },
                    plannedKg = input.number("plannedKg"),
                    plannedSeconds = input.number("plannedSeconds")?.toInt(),
                    suggestedKg = input.number("suggestedKg"),
                    last =
                        (input["last"] as? JsonArray).orEmpty().map { it.jsonObject }.map {
                            LastSet(it.text("kind")!!, fixtureJson.decodeFromJsonElement(it.getValue("actual")))
                        },
                ),
            )
        return buildJsonObject {
            put("kg", values.kg)
            put("reps", values.reps)
            put("seconds", values.seconds)
        }
    }

    private fun cardioDoc(input: JsonObject): TrainingSessionDoc =
        emptyTrainingDoc(input.text("activity")!!).copy(
            distanceM = input.number("distanceM"),
            workoutEffort = input.number("workoutEffort"),
            bodyWeightKg = input.number("bodyWeightKg"),
            items =
                input.getValue("items").jsonArray.map { it.jsonObject }.mapIndexed { index, item ->
                    TrainingItem(
                        id = "$index",
                        exerciseId = item.text("exerciseId")!!,
                        name = item.text("exerciseId")!!,
                        group = null,
                        mode = item.text("mode")!!,
                        perSide = false,
                        restSec = 0,
                        note = null,
                        pain = null,
                        sets = item.getValue("sets").jsonArray.map { cardioSet(it.jsonObject) },
                    )
                },
        )

    private fun cardioSet(set: JsonObject) =
        TrainingSet(
            id = "s",
            kind = "work",
            target = TrainingSetTarget(intensity = set.text("intensity")),
            actual = TrainingSetActual(seconds = set.number("seconds")?.toInt(), meters = set.number("meters")),
            effort = null,
            status = set.text("status")!!,
            startedAt = null,
            doneAt = null,
            heart = null,
        )

    private fun field(name: String) =
        when (name) {
            "kg" -> SetField.KG
            "reps" -> SetField.REPS
            "seconds" -> SetField.SECONDS
            "secondsRight" -> SetField.SECONDS_RIGHT
            "meters" -> SetField.METERS
            else -> error("no set field $name")
        }

    private fun JsonObject.text(key: String) = (get(key) as? JsonPrimitive)?.takeIf { it.isString }?.content

    private fun JsonObject.number(key: String) = (get(key) as? JsonPrimitive)?.doubleOrNull

    private fun JsonObject.flag(key: String) = (get(key) as? JsonPrimitive)?.booleanOrNull == true

    private companion object {
        val START = Instant.parse("2026-03-02T17:00:00.000Z").toEpochMilli()

        fun dist(file: String) = File("../../training-data/dist/$file").readText()

        fun at(seconds: Double) = START + (seconds * 1000).toLong()

        fun seconds(iso: String?): Double? = iso?.let { (Instant.parse(it).toEpochMilli() - START) / 1000.0 }
    }
}
