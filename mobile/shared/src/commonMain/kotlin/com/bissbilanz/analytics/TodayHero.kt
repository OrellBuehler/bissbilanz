package com.bissbilanz.analytics

import com.bissbilanz.api.generated.model.PreferencesUpdate
import kotlin.math.abs
import kotlin.math.roundToInt

fun todayHeroFigure(value: String?): PreferencesUpdate.TodayHeroFigure =
    PreferencesUpdate.TodayHeroFigure.entries.firstOrNull { it.value == value } ?: PreferencesUpdate.TodayHeroFigure.remaining

enum class TodayHeroLabel { LEFT, OVER, EATEN, BUDGET, KCAL }

enum class TodayHeroTone { ACCENT, DESTRUCTIVE }

enum class TodayHeroCaptionKind { EATEN, LEFT, OVER, GOAL }

data class TodayHeroCaption(
    val kind: TodayHeroCaptionKind,
    val value: Int,
)

data class TodayHero(
    val eaten: Int,
    val goal: Int?,
    val figure: Int,
    val label: TodayHeroLabel,
    val tone: TodayHeroTone,
    val over: Boolean,
    val progress: Double?,
    val leftCaption: TodayHeroCaption?,
    val rightCaption: TodayHeroCaption?,
    val activityNote: Int?,
)

/** Calories left of [goal] the way Today counts them: both rounded half up first, negative when over. */
fun caloriesLeft(
    eaten: Double,
    goal: Double,
): Int = goal.roundToInt() - eaten.roundToInt()

/** Mirrors todayHero in src/lib/utils/today-hero.ts; pinned by tests/fixtures/shared/today-hero.json. */
fun todayHero(
    mode: String?,
    eaten: Double,
    goal: Double?,
    activityBonus: Int,
): TodayHero {
    val roundedEaten = eaten.roundToInt()
    val roundedGoal =
        goal?.roundToInt()?.takeIf { it > 0 }
            ?: return TodayHero(
                eaten = roundedEaten,
                goal = null,
                figure = roundedEaten,
                label = TodayHeroLabel.KCAL,
                tone = TodayHeroTone.ACCENT,
                over = false,
                progress = null,
                leftCaption = null,
                rightCaption = null,
                activityNote = null,
            )

    val left = roundedGoal - roundedEaten
    val over = left < 0
    val balance = TodayHeroCaption(if (over) TodayHeroCaptionKind.OVER else TodayHeroCaptionKind.LEFT, abs(left))
    val remaining =
        TodayHero(
            eaten = roundedEaten,
            goal = roundedGoal,
            figure = abs(left),
            label = if (over) TodayHeroLabel.OVER else TodayHeroLabel.LEFT,
            tone = if (over) TodayHeroTone.DESTRUCTIVE else TodayHeroTone.ACCENT,
            over = over,
            progress = roundedEaten.toDouble() / roundedGoal,
            leftCaption = TodayHeroCaption(TodayHeroCaptionKind.EATEN, roundedEaten),
            rightCaption = TodayHeroCaption(TodayHeroCaptionKind.GOAL, roundedGoal),
            activityNote = activityBonus.takeIf { it > 0 },
        )

    return when (todayHeroFigure(mode)) {
        PreferencesUpdate.TodayHeroFigure.remaining -> remaining

        PreferencesUpdate.TodayHeroFigure.eaten ->
            remaining.copy(figure = roundedEaten, label = TodayHeroLabel.EATEN, leftCaption = balance)

        PreferencesUpdate.TodayHeroFigure.budget ->
            remaining.copy(figure = roundedGoal, label = TodayHeroLabel.BUDGET, tone = TodayHeroTone.ACCENT, rightCaption = balance)
    }
}
