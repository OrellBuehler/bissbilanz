package com.bissbilanz.sync

import app.cash.sqldelight.driver.jdbc.sqlite.JdbcSqliteDriver
import com.bissbilanz.api.ApiException
import com.bissbilanz.api.BissbilanzApi
import com.bissbilanz.api.generated.model.FoodCreate
import com.bissbilanz.api.generated.model.RecipeCreate
import com.bissbilanz.api.generated.model.RecipeDetail
import com.bissbilanz.api.generated.model.RecipeIngredientInput
import com.bissbilanz.api.generated.model.RecipeStepInput
import com.bissbilanz.api.generated.model.ServingUnit
import com.bissbilanz.cache.BissbilanzDatabase
import com.bissbilanz.foodpackage.PackageImageStore
import com.bissbilanz.model.Food
import com.bissbilanz.repository.FoodRepository
import com.bissbilanz.test.NoopErrorReporter
import com.bissbilanz.test.TestFixtures
import com.bissbilanz.test.appModeManager
import com.bissbilanz.test.inMemoryUserDataDatabase
import com.bissbilanz.userdata.UserDataDatabase
import io.mockk.coEvery
import io.mockk.coVerify
import io.mockk.every
import io.mockk.mockk
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.test.runTest
import kotlinx.serialization.encodeToString
import kotlinx.serialization.json.Json
import java.io.IOException
import kotlin.test.BeforeTest
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNotEquals
import kotlin.test.assertNull
import kotlin.test.assertTrue

private const val PHOTO = "file:///images/waiting-1.jpg"
private const val STEP_PHOTO = "file:///images/waiting-2.webp"
private const val HOSTED = "/uploads/aaaaaaaa-1111.webp"
private const val HOSTED_STEP = "/uploads/bbbbbbbb-2222.webp"

private class FakePhotos : PackageImageStore {
    val files = mutableMapOf(PHOTO to byteArrayOf(1, 2), STEP_PHOTO to byteArrayOf(3))
    val adopted = mutableListOf<Pair<String, String>>()

    override suspend fun read(imageUrl: String) = files[imageUrl]

    override suspend fun size(imageUrl: String) = files[imageUrl]?.size?.toLong()

    override suspend fun thumbnail(bytes: ByteArray) = null

    override suspend fun saveImported(bytes: ByteArray): String? = null

    override suspend fun adoptUploaded(
        localUrl: String,
        serverUrl: String,
    ) {
        adopted.add(localUrl to serverUrl)
    }

    override suspend fun discard(imageUrl: String) = Unit
}

class WaitingPhotosTest {
    private val json = Json { ignoreUnknownKeys = true }
    private val api: BissbilanzApi = mockk()
    private val photos = FakePhotos()
    private lateinit var userDb: UserDataDatabase
    private lateinit var syncQueue: SyncQueue
    private lateinit var foods: FoodRepository
    private lateinit var manager: SyncManager

    @BeforeTest
    fun setup() {
        val driver = JdbcSqliteDriver(JdbcSqliteDriver.IN_MEMORY)
        BissbilanzDatabase.Schema.create(driver)
        userDb = inMemoryUserDataDatabase()
        syncQueue = SyncQueue(BissbilanzDatabase(driver), json, appModeManager())
        val connectivity = mockk<ConnectivityProvider>()
        every { connectivity.isOnline } returns MutableStateFlow(true)
        foods =
            FoodRepository(
                api,
                userDb,
                BissbilanzDatabase(driver),
                syncQueue,
                json,
                NoopErrorReporter(),
                appModeManager(),
                mockk(),
                connectivity,
            )
        manager = SyncManager(syncQueue, connectivity, api, userDb, json, NoopErrorReporter(), appModeManager())
        manager.photoStore = photos
        coEvery { api.uploadImage(match { it.startsWith("waiting-1") }, any(), any(), any()) } returns HOSTED
        coEvery { api.uploadImage(match { it.startsWith("waiting-2") }, any(), any(), any()) } returns HOSTED_STEP
    }

    private fun food(imageUrl: String?) =
        FoodCreate(
            name = "Rice",
            servingSize = 100.0,
            servingUnit = ServingUnit.g,
            calories = 130.0,
            protein = 2.7,
            carbs = 28.0,
            fat = 0.3,
            fiber = 0.4,
            imageUrl = imageUrl,
        )

    private fun imageOf(id: String): String? =
        json
            .decodeFromString<Food>(
                userDb.userDataDatabaseQueries
                    .selectFoodById(id)
                    .executeAsOne()
                    .jsonData,
            ).imageUrl

    @Test
    fun aNewFoodBringsItsPhotoAlong() =
        runTest {
            val created = foods.createFood(food(PHOTO))
            assertEquals(PHOTO, imageOf(created.id))
            coEvery { api.createFood(any(), any(), any()) } returns TestFixtures.food(id = "srv").copy(imageUrl = HOSTED)

            manager.syncPendingQueue()

            coVerify(exactly = 1) { api.uploadImage("waiting-1.jpg", byteArrayOf(1, 2), "image/jpeg", null) }
            coVerify(exactly = 1) { api.createFood(match { it.imageUrl == HOSTED && it.name == "Rice" }, any(), any()) }
            assertEquals(HOSTED, imageOf("srv"))
            assertEquals(listOf(PHOTO to HOSTED), photos.adopted)
            assertEquals(0, syncQueue.pendingCount())
        }

    @Test
    fun aRecipeSendsItsCoverAndItsStepPhotosForWhatTheyAre() =
        runTest {
            val recipe =
                RecipeCreate(
                    name = "Soup",
                    totalServings = 2.0,
                    ingredients = listOf(RecipeIngredientInput("f1", 1.0, ServingUnit.g)),
                    imageUrl = PHOTO,
                    steps = listOf(RecipeStepInput("Chop", STEP_PHOTO), RecipeStepInput("Serve")),
                )
            syncQueue.enqueue(SyncOperation.CreateRecipe(json.encodeToString(recipe)))
            coEvery { api.createRecipe(any(), any(), any()) } returns mockk<RecipeDetail>()

            manager.syncPendingQueue()

            coVerify { api.uploadImage("waiting-1.jpg", any(), any(), null) }
            coVerify { api.uploadImage("waiting-2.webp", any(), any(), "recipe_step") }
            coVerify {
                api.createRecipe(
                    match { it.imageUrl == HOSTED && it.steps?.map { step -> step.imageUrl } == listOf(HOSTED_STEP, null) },
                    any(),
                    any(),
                )
            }
        }

    @Test
    fun aReplacedPhotoReachesTheServerAndTheRowOnTheDevice() =
        runTest {
            cacheFood("f1", imageUrl = "/uploads/cccccccc-3333.webp")
            foods.setImage("f1", PHOTO)
            coEvery { api.setFoodImage(any(), any(), any(), any()) } returns TestFixtures.food(id = "f1")

            manager.syncPendingQueue()

            coVerify { api.setFoodImage("f1", HOSTED, any(), any()) }
            assertEquals(HOSTED, imageOf("f1"))
        }

    @Test
    fun withoutTheServerPhotoAndChangeStayAndGoOutLater() =
        runTest {
            foods.createFood(food(PHOTO))
            coEvery { api.uploadImage(any(), any(), any(), any()) } throws IOException("no route")

            manager.syncPendingQueue()

            coVerify(exactly = 0) { api.createFood(any(), any(), any()) }
            assertEquals(1, syncQueue.pendingCount())
            assertTrue(
                syncQueue
                    .all()
                    .single()
                    .operation
                    .let { PHOTO in (it as SyncOperation.CreateFood).body },
            )
        }

    @Test
    fun aBusyServerKeepsThePhotoWaiting() =
        runTest {
            foods.createFood(food(PHOTO))
            coEvery { api.uploadImage(any(), any(), any(), any()) } throws ApiException("busy", 429)

            manager.syncPendingQueue()

            assertEquals(1, syncQueue.pendingCount())
            assertEquals(0, syncQueue.failedCount())
        }

    @Test
    fun aChangeTheServerTurnsAwayForNowUploadsItsPhotoOnce() =
        runTest {
            foods.createFood(food(PHOTO))
            coEvery { api.createFood(any(), any(), any()) } throws ApiException("busy", 503)
            manager.syncPendingQueue()
            syncQueue.all().forEach { syncQueue.setNextAttemptAt(it.id, 0) }
            coEvery { api.createFood(any(), any(), any()) } returns TestFixtures.food(id = "srv").copy(imageUrl = HOSTED)

            manager.syncPendingQueue()

            coVerify(exactly = 1) { api.uploadImage(any(), any(), any(), any()) }
            assertEquals(0, syncQueue.pendingCount())
        }

    @Test
    fun aRefusedPhotoIsLeftOutAndTheFoodGoesThrough() =
        runTest {
            foods.createFood(food(PHOTO))
            coEvery { api.uploadImage(any(), any(), any(), any()) } throws ApiException("not an image", 400)
            coEvery { api.createFood(any(), any(), any()) } returns TestFixtures.food(id = "srv").copy(imageUrl = null)
            var refreshes = 0
            manager.onConflictResolved = { refreshes++ }

            manager.syncPendingQueue()

            coVerify { api.createFood(match { it.imageUrl == null }, any(), any()) }
            assertNull(imageOf("srv"))
            assertEquals(1, manager.state.value.conflictNotices.size)
            assertEquals(1, refreshes)
            assertEquals(0, syncQueue.failedCount())
        }

    @Test
    fun aPhotoThatIsGoneLeavesNothingToSend() =
        runTest {
            cacheFood("f1", imageUrl = null)
            foods.setImage("f1", PHOTO)
            photos.files.clear()

            manager.syncPendingQueue()

            coVerify(exactly = 0) { api.setFoodImage(any(), any(), any(), any()) }
            assertEquals(0, syncQueue.pendingCount())
            assertTrue(
                manager.state.value.conflictNotices
                    .isEmpty(),
            )
        }

    @Test
    fun aHostedPhotoIsSentAsItIs() =
        runTest {
            foods.createFood(food(HOSTED))
            coEvery { api.createFood(any(), any(), any()) } returns TestFixtures.food(id = "srv")

            manager.syncPendingQueue()

            coVerify(exactly = 0) { api.uploadImage(any(), any(), any(), any()) }
            coVerify { api.createFood(match { it.imageUrl == HOSTED }, any(), any()) }
        }

    @Test
    fun aWaitingPhotoHasAFileNameOfItsOwn() {
        val name = waitingPhotoFileName("webp")

        assertTrue(isWaitingPhotoFile(name) && name.endsWith(".webp"))
        assertFalse(isWaitingPhotoFile("local-1.jpg"))
        assertNotEquals(name, waitingPhotoFileName("webp"))
    }

    private fun cacheFood(
        id: String,
        imageUrl: String?,
    ) {
        val food = TestFixtures.food(id = id).copy(imageUrl = imageUrl)
        userDb.userDataDatabaseQueries.insertFood(
            id = id,
            name = food.name,
            brand = null,
            calories = food.calories,
            protein = food.protein,
            carbs = food.carbs,
            fat = food.fat,
            fiber = food.fiber,
            isFavorite = 0L,
            barcode = null,
            jsonData = json.encodeToString(food),
            rating = null,
        )
    }
}
