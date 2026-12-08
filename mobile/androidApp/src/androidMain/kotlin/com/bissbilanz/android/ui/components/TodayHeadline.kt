package com.bissbilanz.android.ui.components

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.dp
import com.bissbilanz.analytics.TodayHero
import com.bissbilanz.analytics.TodayHeroCaption
import com.bissbilanz.analytics.TodayHeroCaptionKind
import com.bissbilanz.analytics.TodayHeroLabel
import com.bissbilanz.analytics.TodayHeroTone
import com.bissbilanz.android.R
import com.bissbilanz.android.ui.theme.Ledger

@Composable
fun TodayHeadline(
    hero: TodayHero,
    onSetGoal: () -> Unit,
    modifier: Modifier = Modifier,
) {
    val unit = stringResource(hero.label.unitRes())
    val goal = hero.goal
    if (goal == null) {
        Column(modifier = modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(12.dp)) {
            HeroFigure(value = hero.figure.toString(), unit = unit, modifier = Modifier.semantics(mergeDescendants = true) {})
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.spacedBy(12.dp),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Text(
                    stringResource(R.string.dashboard_kcal_no_goal),
                    style = Ledger.type.label,
                    color = Ledger.colors.secondary,
                    modifier = Modifier.weight(1f),
                )
                LinkAction(stringResource(R.string.dashboard_set_goal), onSetGoal)
            }
        }
        return
    }
    val accent = Ledger.colors.accent
    val destructive = Ledger.colors.destructive
    HeroNumberBlock(
        value = hero.figure.toString(),
        unit = unit,
        progress = (hero.progress ?: 0.0).toFloat(),
        leftCaption = captionText(hero.leftCaption),
        rightCaption = captionText(hero.rightCaption),
        modifier = modifier,
        valueColor = if (hero.tone == TodayHeroTone.DESTRUCTIVE) destructive else accent,
        barColor = if (hero.over) destructive else accent,
        progressLabel = stringResource(R.string.dashboard_calories_progress),
        progressText = stringResource(R.string.dashboard_calories_progress_text, hero.eaten, goal),
    )
}

@Composable
private fun captionText(caption: TodayHeroCaption?): String {
    if (caption == null) return ""
    val format =
        when (caption.kind) {
            TodayHeroCaptionKind.EATEN -> R.string.dashboard_kcal_eaten
            TodayHeroCaptionKind.LEFT -> R.string.dashboard_kcal_left_caption
            TodayHeroCaptionKind.OVER -> R.string.dashboard_kcal_over_caption
            TodayHeroCaptionKind.GOAL -> R.string.dashboard_kcal_goal
        }
    return stringResource(format, caption.value.toString())
}

private fun TodayHeroLabel.unitRes(): Int =
    when (this) {
        TodayHeroLabel.LEFT -> R.string.dashboard_kcal_left
        TodayHeroLabel.OVER -> R.string.dashboard_kcal_over
        TodayHeroLabel.EATEN -> R.string.dashboard_kcal_eaten_unit
        TodayHeroLabel.BUDGET -> R.string.dashboard_kcal_budget
        TodayHeroLabel.KCAL -> R.string.unit_kcal
    }
