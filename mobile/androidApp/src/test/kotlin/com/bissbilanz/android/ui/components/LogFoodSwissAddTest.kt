package com.bissbilanz.android.ui.components

import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithContentDescription
import androidx.compose.ui.test.performClick
import com.bissbilanz.android.navigation.AppNavigation
import com.bissbilanz.android.screenshots.PHONE
import com.bissbilanz.android.screenshots.ScreenshotApp
import com.bissbilanz.android.screenshots.SeededApp
import com.bissbilanz.android.screenshots.settle
import com.bissbilanz.android.ui.swissProduct
import com.bissbilanz.android.ui.theme.BissbilanzTheme
import com.bissbilanz.repository.FoodRepository
import com.bissbilanz.userdata.UserDataDatabase
import com.bissbilanz.util.asFood
import io.mockk.coEvery
import io.mockk.spyk
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.koin.core.context.GlobalContext
import org.koin.dsl.module
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode
import kotlin.test.assertEquals

@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [31], application = ScreenshotApp::class, qualifiers = PHONE)
class LogFoodSwissAddTest {
    private val product = swissProduct(id = "1135", name = "Rice, white, cooked", calories = 117.0)
    private val copy = product.asFood().copy(id = "srv-rice", userId = "user-1", servingSize = 150.0)

    @get:Rule(order = 0)
    val seeded =
        SeededApp(
            module {
                single<FoodRepository> {
                    spyk(FoodRepository(get(), get(), get(), get(), get(), get(), get(), get(), get())) {
                        coEvery { searchSwissFoods(any(), "en") } returns listOf(product)
                        coEvery { adoptSwissFood("1135", "en") } returns copy
                    }
                }
            },
        )

    @get:Rule(order = 1)
    val compose = createComposeRule()

    @Test
    fun aCopyWithAnotherServingIsLoggedForTheAmountPicked() {
        seeded.open("log-food", "rice")
        compose.setContent { BissbilanzTheme { AppNavigation() } }
        compose.settle("Rice, white, cooked")

        compose.onNodeWithContentDescription("Add Rice, white, cooked (100 g)").performClick()

        val queries = GlobalContext.get().get<UserDataDatabase>().userDataDatabaseQueries
        val logged = { queries.selectEntriesByFoodId("srv-rice").executeAsList() }
        compose.waitUntil(timeoutMillis = 10_000) { logged().isNotEmpty() }
        assertEquals(100.0 / 150.0, logged().single().servings, 1e-9)
    }
}
