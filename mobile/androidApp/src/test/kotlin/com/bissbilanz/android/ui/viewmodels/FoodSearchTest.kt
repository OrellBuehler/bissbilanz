package com.bissbilanz.android.ui.viewmodels

import com.bissbilanz.ErrorReporter
import com.bissbilanz.android.R
import com.bissbilanz.android.ui.swissProduct
import com.bissbilanz.api.generated.model.Food
import com.bissbilanz.api.generated.model.OpenFoodFactsProduct
import com.bissbilanz.api.generated.model.OpenFoodFactsSearchResponse
import com.bissbilanz.api.generated.model.SwissFoodProduct
import com.bissbilanz.repository.FoodRepository
import io.mockk.coEvery
import io.mockk.coVerify
import io.mockk.mockk
import io.mockk.verify
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.NonCancellable
import kotlinx.coroutines.test.TestScope
import kotlinx.coroutines.test.advanceUntilIdle
import kotlinx.coroutines.test.runTest
import kotlinx.coroutines.withContext
import kotlin.test.BeforeTest
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertNull

@OptIn(ExperimentalCoroutinesApi::class)
class FoodSearchTest {
    private lateinit var foodRepo: FoodRepository
    private lateinit var errorReporter: ErrorReporter
    private val messages = mutableListOf<UiMessage>()

    @BeforeTest
    fun setup() {
        foodRepo = mockk(relaxed = true)
        errorReporter = mockk(relaxed = true)
    }

    private fun TestScope.search(language: String = "en") =
        FoodSearch(this, foodRepo, errorReporter, language = { language }) { messages += it }

    private fun food(
        id: String,
        name: String = "Food $id",
    ) = Food(
        id = id,
        userId = "user-1",
        name = name,
        brand = null,
        servingSize = 100.0,
        servingUnit = Food.ServingUnit.g,
        calories = 52.0,
        protein = 0.3,
        carbs = 11.4,
        fat = 0.2,
        fiber = 2.3,
        barcode = null,
        nutriScore = null,
        novaGroup = null,
        additives = null,
        ingredientsText = null,
        imageUrl = null,
    )

    private fun offProduct() =
        OpenFoodFactsProduct(
            id = "4000000000001",
            name = "Apple juice",
            brand = null,
            barcode = "4000000000001",
            imageUrl = null,
            nutriScore = null,
            novaGroup = null,
            servingSize = 100.0,
            servingUnit = "g",
            calories = 45.0,
            protein = 0.1,
            carbs = 10.0,
            fat = 0.0,
            fiber = 0.2,
            additives = null,
            ingredientsText = null,
        )

    @Test
    fun ownFoodsAndOpenFoodFactsDoNotWaitForTheSwissDatabase() =
        runTest {
            val swiss = CompletableDeferred<List<SwissFoodProduct>>()
            coEvery { foodRepo.searchFoods("apple") } returns listOf(food("a"))
            coEvery { foodRepo.searchSwissFoods("apple", "en") } coAnswers { swiss.await() }
            coEvery { foodRepo.searchOpenFoodFacts("apple") } returns OpenFoodFactsSearchResponse(listOf(offProduct()))
            val search = search()

            search.update("apple")
            advanceUntilIdle()

            assertEquals(listOf("a"), search.results.value.map { it.id })
            assertEquals(false, search.isSearching.value)
            assertEquals(1, search.offResults.value.size)
            assertEquals(true, search.isSearchingSwiss.value)
            assertEquals(emptyList(), search.swissResults.value)

            swiss.complete(listOf(swissProduct()))
            advanceUntilIdle()

            assertEquals(listOf("290"), search.swissResults.value.map { it.id })
            assertEquals(false, search.isSearchingSwiss.value)
        }

    @Test
    fun theSwissDatabaseDoesNotWaitForTheOwnFoodSearch() =
        runTest {
            val own = CompletableDeferred<List<Food>>()
            coEvery { foodRepo.searchFoods("apple") } coAnswers { own.await() }
            coEvery { foodRepo.searchSwissFoods("apple", "en") } returns listOf(swissProduct())
            val search = search()

            search.update("apple")
            advanceUntilIdle()

            assertEquals(listOf("290"), search.swissResults.value.map { it.id })
            assertEquals(true, search.isSearching.value)

            own.complete(listOf(food("a")))
            advanceUntilIdle()

            assertEquals(listOf("a"), search.results.value.map { it.id })
            assertEquals(listOf("290"), search.swissResults.value.map { it.id })
        }

    @Test
    fun theSwissDatabaseIsAskedInTheAppLanguageWithTheTrimmedQuery() =
        runTest {
            val search = search(language = "de")

            search.update(" apfel  ")
            advanceUntilIdle()

            coVerify(exactly = 1) { foodRepo.searchSwissFoods("apfel", "de") }
        }

    @Test
    fun aQueryOfOneLetterAndSpacesDoesNotAskTheSwissDatabase() =
        runTest {
            val search = search()

            search.update(" a ")
            advanceUntilIdle()

            coVerify(exactly = 0) { foodRepo.searchSwissFoods(any(), any()) }
        }

    @Test
    fun alwaysAsksTheSwissDatabaseEvenWhenOwnFoodsAreMany() =
        runTest {
            coEvery { foodRepo.searchFoods("apple") } returns (1..6).map { food("$it") }
            coEvery { foodRepo.searchSwissFoods("apple", "en") } returns listOf(swissProduct())
            val search = search()

            search.update("apple", swiss = SwissSearch.ALWAYS)
            advanceUntilIdle()

            assertEquals(1, search.swissResults.value.size)
            coVerify(exactly = 0) { foodRepo.searchOpenFoodFacts(any()) }
        }

    @Test
    fun whenSparseAsksTheSwissDatabaseOnlyBelowFiveOwnFoods() =
        runTest {
            coEvery { foodRepo.searchFoods("apple") } returns (1..5).map { food("$it") }
            coEvery { foodRepo.searchFoods("apples") } returns listOf(food("1"))
            coEvery { foodRepo.searchSwissFoods(any(), any()) } returns listOf(swissProduct())
            val search = search()

            search.update("apple", swiss = SwissSearch.WHEN_SPARSE)
            advanceUntilIdle()

            assertEquals(emptyList(), search.swissResults.value)
            coVerify(exactly = 0) { foodRepo.searchSwissFoods(any(), any()) }

            search.update("apples", swiss = SwissSearch.WHEN_SPARSE)
            advanceUntilIdle()

            assertEquals(1, search.swissResults.value.size)
            coVerify(exactly = 1) { foodRepo.searchSwissFoods("apples", "en") }
        }

    @Test
    fun anAnswerForAnEarlierQueryIsDropped() =
        runTest {
            val stale = CompletableDeferred<List<SwissFoodProduct>>()
            coEvery { foodRepo.searchSwissFoods("ap", any()) } coAnswers { stale.await() }
            coEvery { foodRepo.searchSwissFoods("apfel", any()) } returns listOf(swissProduct(id = "new", name = "Apfel"))
            val search = search()

            search.update("ap")
            advanceUntilIdle()
            search.update("apfel")
            advanceUntilIdle()
            stale.complete(listOf(swissProduct(id = "old")))
            advanceUntilIdle()

            assertEquals(listOf("new"), search.swissResults.value.map { it.id })
            assertEquals(false, search.isSearchingSwiss.value)
        }

    @Test
    fun anAnswerThatOutlivesItsSearchDoesNotReplaceTheNewQuerysGroup() =
        runTest {
            val stale = CompletableDeferred<List<SwissFoodProduct>>()
            coEvery { foodRepo.searchSwissFoods("ap", any()) } coAnswers { withContext(NonCancellable) { stale.await() } }
            val newer = CompletableDeferred<List<SwissFoodProduct>>()
            coEvery { foodRepo.searchSwissFoods("apfel", any()) } coAnswers { newer.await() }
            val search = search()

            search.update("ap")
            advanceUntilIdle()
            search.update("apfel")
            advanceUntilIdle()
            stale.complete(listOf(swissProduct(id = "old")))
            advanceUntilIdle()

            assertEquals(emptyList(), search.swissResults.value)
            assertEquals(true, search.isSearchingSwiss.value)

            newer.complete(listOf(swissProduct(id = "new", name = "Apfel")))
            advanceUntilIdle()

            assertEquals(listOf("new"), search.swissResults.value.map { it.id })
            assertEquals(false, search.isSearchingSwiss.value)
        }

    @Test
    fun withoutExternalSourcesTheSwissGroupIsEmptyAndNeverAsked() =
        runTest {
            coEvery { foodRepo.searchSwissFoods("apple", any()) } returns listOf(swissProduct())
            val search = search()
            search.update("apple")
            advanceUntilIdle()
            assertEquals(1, search.swissResults.value.size)
            assertEquals(true, search.swissConsidered("apple"))

            search.update("apples", openFoodFacts = false, swiss = SwissSearch.NONE)
            advanceUntilIdle()

            assertEquals(emptyList(), search.swissResults.value)
            assertEquals(false, search.isSearchingSwiss.value)
            assertEquals(false, search.swissConsidered("apples"))
            coVerify(exactly = 0) { foodRepo.searchSwissFoods("apples", any()) }
        }

    @Test
    fun aShortQueryAndAResetClearTheSwissGroup() =
        runTest {
            coEvery { foodRepo.searchSwissFoods(any(), any()) } returns listOf(swissProduct())
            val search = search()
            search.update("apple")
            advanceUntilIdle()

            search.update("a")
            advanceUntilIdle()
            assertEquals(emptyList(), search.swissResults.value)

            search.update("apple")
            advanceUntilIdle()
            search.reset()
            assertEquals(emptyList(), search.swissResults.value)
            assertEquals(false, search.isSearchingSwiss.value)
            assertEquals(false, search.swissConsidered("apple"))
        }

    @Test
    fun adoptingAHitTurnsItIntoAnOwnFood() =
        runTest {
            coEvery { foodRepo.searchSwissFoods(any(), any()) } returns
                listOf(swissProduct(), swissProduct(id = "291", name = "Apple, dried"))
            val adopted = food("food-swiss", name = "Apple, raw")
            coEvery { foodRepo.adoptSwissFood("290", "de") } returns adopted
            val search = search()
            search.update("apple")
            advanceUntilIdle()

            var resolved: Food? = null
            search.selectSwissProduct(swissProduct(language = "de")) { resolved = it }
            advanceUntilIdle()

            assertEquals(adopted, resolved)
            assertEquals(listOf("291"), search.swissResults.value.map { it.id })
            assertEquals(listOf("food-swiss"), search.results.value.map { it.id })
            assertNull(search.resolvingSwissId.value)
            assertEquals(emptyList(), messages)
        }

    @Test
    fun aHitTheDatabaseCannotHandOverSaysSo() =
        runTest {
            coEvery { foodRepo.adoptSwissFood(any(), any()) } returns null
            val search = search()

            var resolved: Food? = null
            search.selectSwissProduct(swissProduct()) { resolved = it }
            advanceUntilIdle()

            assertNull(resolved)
            assertEquals(listOf(UiMessage(R.string.food_search_swiss_add_failed)), messages)
            verify(exactly = 0) { errorReporter.captureException(any()) }
        }

    @Test
    fun aFailedAdoptionIsReportedAndSaysSo() =
        runTest {
            val failure = RuntimeException("boom")
            coEvery { foodRepo.adoptSwissFood(any(), any()) } throws failure
            val search = search()

            search.selectSwissProduct(swissProduct()) {}
            advanceUntilIdle()

            verify { errorReporter.captureException(match { it.message == "boom" }) }
            assertEquals(listOf(UiMessage(R.string.food_search_swiss_add_failed)), messages)
            assertNull(search.resolvingSwissId.value)
        }

    @Test
    fun aSecondTapWhileAdoptingIsIgnored() =
        runTest {
            val gate = CompletableDeferred<Food?>()
            coEvery { foodRepo.adoptSwissFood(any(), any()) } coAnswers { gate.await() }
            val search = search()

            search.selectSwissProduct(swissProduct()) {}
            advanceUntilIdle()
            assertEquals("290", search.resolvingSwissId.value)
            search.selectSwissProduct(swissProduct()) {}
            gate.complete(food("food-swiss"))
            advanceUntilIdle()

            coVerify(exactly = 1) { foodRepo.adoptSwissFood(any(), any()) }
        }
}
