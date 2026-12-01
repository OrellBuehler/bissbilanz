package com.bissbilanz.android.ui.theme

import androidx.compose.ui.unit.dp

object Dimens {
    /** Horizontal screen padding: every block, header and rule starts and ends here. */
    val ScreenPadding = 24.dp
    val CardPadding = 16.dp
    val CardPaddingCompact = 12.dp

    /** Vertical gap between blocks on a screen. */
    val CardGap = 20.dp
    val ListGap = 8.dp
    val FabClearance = 88.dp
    val SheetHorizontalPadding = 24.dp
    val SheetBottomPadding = 24.dp
    val ThumbCompact = 28.dp
    val ThumbList = 40.dp
    val ThumbCard = 56.dp

    /** Gap between a screen header and the first block. */
    val HeaderGap = 18.dp

    /** Space between a bottom sheet's top edge and its header. */
    val SheetTopPadding = 20.dp

    /** Dense ledger rows (a day's entries, nutrient groups). */
    val RowHeight = 40.dp
    val RowHeightCompact = 36.dp

    /** Two-line picker rows (Log food). */
    val PickerRowHeight = 60.dp
    val TouchTarget = 44.dp

    /** Space between a section header's text and its rule. */
    val SectionRuleGap = 8.dp

    val ControlRadius = 10.dp
    val LargeRadius = 12.dp
    val BarRadius = 2.dp

    /** Outlined controls (fields, steppers, segmented ranges) and the rule under a section header. */
    val StrongRule = 1.5.dp
    val Hairline = 1.dp

    val ButtonHeight = 44.dp
    val BarButtonHeight = 52.dp
    val FieldHeight = 48.dp
    val SegmentHeight = 36.dp
    val TabHeight = 40.dp
    val TabGap = 22.dp
    val TabBarItemHeight = 52.dp
    val TabBarPlusSize = 52.dp
    val StepperButtonWidth = 44.dp

    /** How far the expanded Log food row bleeds past the list edges. */
    val ExpandedRowBleed = 16.dp

    val HeroBarHeight = 6.dp
    val MacroBarHeight = 4.dp
    val SplitBarHeight = 10.dp
    val SplitBarGap = 3.dp
}
