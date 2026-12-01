package com.bissbilanz.android.ui.components

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.RowScope
import androidx.compose.foundation.layout.padding
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.Text
import androidx.compose.material3.TopAppBar
import androidx.compose.material3.TopAppBarColors
import androidx.compose.material3.TopAppBarDefaults
import androidx.compose.material3.TopAppBarScrollBehavior
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import com.bissbilanz.android.R
import com.bissbilanz.android.ui.theme.Dimens
import com.bissbilanz.android.ui.theme.Ledger

/**
 * The top app bar of every screen, in the Ledger header style: ground colour (also when content
 * scrolls under it), an optional [eyebrow] line (a date, a range, the parent screen) above a
 * 22sp title on the screen padding line, ink icons. [onBack] adds the back arrow for pushed
 * screens.
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun AppTopBar(
    title: String,
    scrollBehavior: TopAppBarScrollBehavior? = null,
    onBack: (() -> Unit)? = null,
    eyebrow: String? = null,
    actions: @Composable RowScope.() -> Unit = {},
) {
    AppTopBar(
        title = { Text(title, maxLines = 1, overflow = TextOverflow.Ellipsis) },
        scrollBehavior = scrollBehavior,
        onBack = onBack,
        eyebrow = eyebrow,
        actions = actions,
    )
}

/** [AppTopBar] for screens whose title is more than a plain string. */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun AppTopBar(
    title: @Composable () -> Unit,
    scrollBehavior: TopAppBarScrollBehavior? = null,
    onBack: (() -> Unit)? = null,
    navigationIcon: (@Composable () -> Unit)? = null,
    eyebrow: String? = null,
    actions: @Composable RowScope.() -> Unit = {},
) {
    val hasNavigation = navigationIcon != null || onBack != null
    TopAppBar(
        title = {
            // Without a navigation icon Material starts the title 16dp in; Ledger's titles sit
            // on the 24dp screen padding line like everything below them.
            Column(
                modifier = Modifier.padding(start = if (hasNavigation) 0.dp else Dimens.ScreenPadding - 16.dp),
                verticalArrangement = Arrangement.spacedBy(2.dp),
            ) {
                eyebrow?.let { Eyebrow(it) }
                title()
            }
        },
        navigationIcon = {
            if (navigationIcon != null) {
                navigationIcon()
            } else if (onBack != null) {
                IconButton(onClick = onBack) {
                    Icon(Icons.AutoMirrored.Filled.ArrowBack, stringResource(R.string.action_back))
                }
            }
        },
        actions = {
            // Material leaves 4dp after the last action; the rest brings it to the screen
            // padding line, and actions sit 4dp apart like the Ledger header's 44dp targets.
            Row(
                modifier = Modifier.padding(end = Dimens.ScreenPadding - 4.dp),
                horizontalArrangement = Arrangement.spacedBy(4.dp),
                verticalAlignment = Alignment.CenterVertically,
                content = actions,
            )
        },
        colors = ledgerTopAppBarColors(),
        expandedHeight = if (eyebrow != null) 68.dp else TopAppBarDefaults.TopAppBarExpandedHeight,
        scrollBehavior = scrollBehavior,
    )
}

/**
 * The "Close" of a screen opened over another (a detail screen, cooking mode, the camera), for
 * a top bar's navigation slot: secondary text that starts on the screen padding line, as the
 * sheets' Close ends on it. Material insets the slot by 4dp and the text button its label by 4dp.
 */
@Composable
fun TopBarCloseAction(
    onClose: () -> Unit,
    modifier: Modifier = Modifier,
    text: String = stringResource(R.string.action_close),
) {
    HeaderTextAction(text, onClose, modifier = modifier.padding(start = Dimens.ScreenPadding - 8.dp), dismiss = true)
}

/** Ground in both states (no tint once content scrolls under it), ink title and icons. */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun ledgerTopAppBarColors(): TopAppBarColors =
    TopAppBarDefaults.topAppBarColors(
        containerColor = Ledger.colors.ground,
        scrolledContainerColor = Ledger.colors.ground,
        navigationIconContentColor = Ledger.colors.ink,
        titleContentColor = Ledger.colors.ink,
        actionIconContentColor = Ledger.colors.ink,
    )
