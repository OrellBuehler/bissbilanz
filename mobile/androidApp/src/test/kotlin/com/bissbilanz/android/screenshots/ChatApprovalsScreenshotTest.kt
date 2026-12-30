package com.bissbilanz.android.screenshots

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import com.bissbilanz.android.ui.components.ChatApprovalSwitches
import com.bissbilanz.android.ui.theme.BissbilanzTheme
import com.bissbilanz.android.ui.theme.Dimens
import com.bissbilanz.android.ui.theme.Ledger
import com.bissbilanz.android.ui.viewmodels.ChatTestFixtures.preferences
import com.github.takahirom.roborazzi.captureRoboImage
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode

@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [31], application = ScreenshotApp::class, qualifiers = TALL)
class ChatApprovalsScreenshotTest {
    private fun capture(
        name: String,
        dark: Boolean,
        approveAll: Boolean,
    ) {
        captureRoboImage("screens/$name.png") {
            BissbilanzTheme(darkTheme = dark) {
                Column(
                    Modifier
                        .fillMaxWidth()
                        .background(Ledger.colors.ground)
                        .padding(horizontal = Dimens.ScreenPadding, vertical = 20.dp),
                ) {
                    ChatApprovalSwitches(preferences(approveAll)) { _, _ -> }
                }
            }
        }
    }

    @Test
    fun oneKindApproved() = capture("chat_approvals_light", dark = false, approveAll = false)

    @Test
    @Config(qualifiers = "+de")
    fun everythingApproved() = capture("chat_approvals_all_de_dark", dark = true, approveAll = true)
}
