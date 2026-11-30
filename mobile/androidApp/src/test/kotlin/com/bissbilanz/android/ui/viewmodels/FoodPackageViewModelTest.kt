package com.bissbilanz.android.ui.viewmodels

import com.bissbilanz.ErrorReporter
import com.bissbilanz.android.R
import com.bissbilanz.android.bulk.BulkImportScheduler
import com.bissbilanz.android.navigation.FoodPackageEvents
import com.bissbilanz.android.navigation.PendingPackageImport
import com.bissbilanz.android.sync.RefreshManager
import com.bissbilanz.api.BissbilanzApi
import com.bissbilanz.api.FoodPackageDownload
import com.bissbilanz.api.generated.model.FoodPackageConflicts
import com.bissbilanz.api.generated.model.FoodPackageCounts
import com.bissbilanz.api.generated.model.FoodPackageFoodRole
import com.bissbilanz.api.generated.model.FoodPackageImportResult
import com.bissbilanz.api.generated.model.FoodPackageNewFoodItem
import com.bissbilanz.api.generated.model.FoodPackageNewFoods
import com.bissbilanz.api.generated.model.FoodPackageNewRecipes
import com.bissbilanz.api.generated.model.FoodPackagePreviewResponse
import com.bissbilanz.api.generated.model.FoodPackageResolutions
import com.bissbilanz.api.generated.model.FoodPackageSelection
import com.bissbilanz.api.generated.model.FoodPackageSummaryResponse
import com.bissbilanz.api.generated.model.FoodPackageTotals
import com.bissbilanz.foodpackage.BulkManifestInfo
import com.bissbilanz.foodpackage.BulkPackageImporter
import com.bissbilanz.foodpackage.ExportedPackage
import com.bissbilanz.foodpackage.FoodPackageArchive
import com.bissbilanz.foodpackage.FoodPackageException
import com.bissbilanz.foodpackage.LocalFoodPackageService
import com.bissbilanz.foodpackage.MAX_PACKAGE_BYTES
import com.bissbilanz.foodpackage.MappedFood
import com.bissbilanz.mode.AppMode
import com.bissbilanz.mode.AppModeManager
import com.bissbilanz.repository.FoodRepository
import com.bissbilanz.repository.RecipeRepository
import com.bissbilanz.storage.KeyValueStore
import com.bissbilanz.sync.SyncManager
import io.mockk.coEvery
import io.mockk.coVerify
import io.mockk.every
import io.mockk.mockk
import io.mockk.slot
import io.mockk.verify
import kotlinx.coroutines.CoroutineStart
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.launch
import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.test.UnconfinedTestDispatcher
import kotlinx.coroutines.test.resetMain
import kotlinx.coroutines.test.setMain
import kotlinx.coroutines.withTimeout
import java.io.File
import java.io.RandomAccessFile
import kotlin.io.path.createTempDirectory
import kotlin.test.AfterTest
import kotlin.test.BeforeTest
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNotNull
import kotlin.test.assertNull
import kotlin.test.assertTrue

/**
 * Local mode runs the whole package flow on the device; with an account the server does. Either
 * way the screens see the same preview and result types, so these check that the view model picks
 * the right engine, sends the user's mappings, and never uploads a file it could not read.
 *
 * The view model does its file work on the IO dispatcher, so the tests wait on its state flows
 * (in real time) rather than on virtual time.
 */
@OptIn(ExperimentalCoroutinesApi::class)
class FoodPackageViewModelTest {
    private lateinit var api: BissbilanzApi
    private lateinit var refreshManager: RefreshManager
    private lateinit var local: LocalFoodPackageService
    private lateinit var archive: FoodPackageArchive
    private lateinit var foodRepo: FoodRepository
    private lateinit var bulkImporter: BulkPackageImporter
    private lateinit var bulkImports: BulkImportScheduler
    private lateinit var recipeRepo: RecipeRepository
    private lateinit var syncManager: SyncManager
    private lateinit var errorReporter: ErrorReporter
    private lateinit var pkg: File
    private val mainDispatcher = UnconfinedTestDispatcher()

    @BeforeTest
    fun setUp() {
        Dispatchers.setMain(mainDispatcher)
        api = mockk(relaxed = true)
        refreshManager = mockk(relaxed = true)
        local = mockk(relaxed = true)
        archive = mockk(relaxed = true)
        foodRepo = mockk(relaxed = true)
        bulkImporter = mockk(relaxed = true)
        bulkImports = mockk(relaxed = true)
        recipeRepo = mockk(relaxed = true)
        syncManager = mockk(relaxed = true)
        errorReporter = mockk(relaxed = true)
        pkg = File.createTempFile("package", ".pkg").apply { writeBytes(byteArrayOf(1, 2, 3)) }
    }

    @AfterTest
    fun tearDown() {
        Dispatchers.resetMain()
        pkg.delete()
    }

    private fun viewModel(mode: AppMode): FoodPackageViewModel {
        val modeManager = AppModeManager(mockk<KeyValueStore>(relaxed = true))
        modeManager.setMode(mode)
        return FoodPackageViewModel(
            api,
            refreshManager,
            errorReporter,
            modeManager,
            local,
            archive,
            foodRepo,
            bulkImporter,
            bulkImports,
            recipeRepo,
            syncManager,
        )
    }

    private suspend fun <T> awaitState(
        flow: StateFlow<T>,
        predicate: (T) -> Boolean,
    ): T = withTimeout(10_000) { flow.first(predicate) }

    private fun item(ref: String) =
        FoodPackageNewFoodItem(
            ref,
            FoodPackageFoodRole.ingredient,
            "Honig",
            null,
            20.0,
            FoodPackageNewFoodItem.ServingUnit.g,
            61.0,
            emptyList(),
        )

    private fun preview(hash: String = "h".repeat(64)) =
        FoodPackagePreviewResponse(
            packageHash = hash,
            formatVersion = 1,
            exportedAt = null,
            totals = FoodPackageTotals(1, 0, 0),
            newFoods = FoodPackageNewFoods(1, 1, emptyList(), listOf(item("f1"))),
            newRecipes = FoodPackageNewRecipes(0, emptyList()),
            conflicts = FoodPackageConflicts(emptyList(), emptyList()),
            issues = emptyList(),
        )

    private val result =
        FoodPackageImportResult(
            created = FoodPackageCounts(1, 0),
            replaced = FoodPackageCounts(0, 0),
            keptBoth = FoodPackageCounts(0, 0),
            skipped = FoodPackageCounts(0, 0),
            images = 0,
            issues = emptyList(),
        )

    private fun mine() = MappedFood("temp_9", "Blütenhonig", null, 100.0, "g")

    private suspend fun FoodPackageViewModel.analyzed(fileName: String = "a.bissbilanz") {
        analyze(fileName, pkg.path)
        awaitState(importState) { !it.analyzing }
    }

    @Test
    fun localModePreviewsAndImportsOnTheDeviceAndSendsTheMappings() =
        runBlocking<Unit> {
            coEvery { local.preview(pkg.path) } returns preview()
            val sent = slot<FoodPackageResolutions>()
            coEvery { local.commit(pkg.path, capture(sent)) } returns result
            val imported = mutableListOf<Unit>()
            // Subscribed before anything can emit: a shared flow without replay drops what nobody is listening to.
            val listener = launch(start = CoroutineStart.UNDISPATCHED) { FoodPackageEvents.imported.collect { imported.add(it) } }
            val vm = viewModel(AppMode.LOCAL)

            vm.analyzed("Lasagne.bissbilanz")
            assertNotNull(vm.importState.value.preview)
            vm.mapFood("f1", mine())
            vm.commit()
            awaitState(vm.importState) { it.result != null && !it.importing }

            assertEquals(result, vm.importState.value.result)
            assertEquals(listOf("f1" to "temp_9"), sent.captured.mappings?.map { it.ref to it.foodId })
            coVerify(exactly = 0) { api.previewFoodPackage(any(), any()) }
            coVerify(exactly = 0) { api.importFoodPackage(any(), any(), any()) }
            coVerify(exactly = 0) { refreshManager.refreshAll(any()) }
            // Lists that are already loaded reload.
            withTimeout(5_000) { while (imported.isEmpty()) kotlinx.coroutines.yield() }
            listener.cancel()
        }

    @Test
    fun aNewerPackageSupersedesAPreviewStillRunning() =
        runBlocking<Unit> {
            val second = File.createTempFile("package2", ".pkg").apply { writeBytes(byteArrayOf(4, 5, 6)) }
            coEvery { local.preview(pkg.path) } coAnswers {
                kotlinx.coroutines.delay(300)
                preview("1".repeat(64))
            }
            coEvery { local.preview(second.path) } returns preview("2".repeat(64))
            val vm = viewModel(AppMode.LOCAL)

            vm.analyze("a.bissbilanz", pkg.path)
            vm.analyze("b.bissbilanz", second.path)
            awaitState(vm.importState) { !it.analyzing && it.preview != null }
            // Outlast the slow first preview: its late result must not replace the second.
            kotlinx.coroutines.delay(600)

            assertEquals(
                "2".repeat(64),
                vm.importState.value.preview
                    ?.packageHash,
            )
            assertEquals("b.bissbilanz", vm.importState.value.fileName)
            second.delete()
        }

    @Test
    fun undoingAMappingSendsNone() =
        runBlocking<Unit> {
            coEvery { local.preview(pkg.path) } returns preview()
            val sent = slot<FoodPackageResolutions>()
            coEvery { local.commit(pkg.path, capture(sent)) } returns result
            val vm = viewModel(AppMode.LOCAL)

            vm.analyzed()
            vm.mapFood("f1", mine())
            vm.unmapFood("f1")
            vm.commit()
            awaitState(vm.importState) { it.result != null && !it.importing }

            assertTrue(
                sent.captured.mappings
                    .orEmpty()
                    .isEmpty(),
            )
        }

    @Test
    fun aStalePreviewIsReviewedAgain() =
        runBlocking<Unit> {
            val first = preview("1".repeat(64))
            val second = preview("2".repeat(64))
            coEvery { local.preview(pkg.path) } returnsMany listOf(first, second)
            coEvery { local.commit(any(), any()) } throws FoodPackageException(FoodPackageException.Kind.STALE_PREVIEW, "stale_preview")
            val vm = viewModel(AppMode.LOCAL)

            vm.analyzed()
            assertEquals(first, vm.importState.value.preview)
            vm.mapFood("f1", mine())
            vm.commit()
            // The data changed since the preview, so the user reviews a fresh one.
            awaitState(vm.importState) { it.preview == second && !it.analyzing && !it.importing }

            assertEquals(UiMessage(R.string.food_package_stale), vm.snackbarMessage.value)
            assertNull(vm.importState.value.result)
            coVerify(exactly = 2) { local.preview(pkg.path) }
            // The old mapping went with the old preview.
            assertTrue(
                vm.importState.value.mappings
                    .isEmpty(),
            )
        }

    @Test
    fun aSyncedAccountSendsTheFileAndTheMappingsToTheServer() =
        runBlocking<Unit> {
            coEvery { api.previewFoodPackage("a.bissbilanz", any()) } returns preview()
            val sent = slot<FoodPackageResolutions>()
            coEvery { api.importFoodPackage("a.bissbilanz", any(), capture(sent)) } returns result
            val vm = viewModel(AppMode.SYNCED)

            vm.analyzed()
            vm.mapFood("f1", mine())
            vm.commit()
            awaitState(vm.importState) { it.result != null && !it.importing }

            assertEquals(listOf("f1" to "temp_9"), sent.captured.mappings?.map { it.ref to it.foodId })
            coVerify(exactly = 0) { local.preview(any()) }
            coVerify { refreshManager.refreshAll(any()) }
        }

    @Test
    fun aFileThatIsNotAPackageNeverReachesTheServer() =
        runBlocking<Unit> {
            every { archive.read(pkg.path) } throws FoodPackageException(FoodPackageException.Kind.NOT_A_PACKAGE, "nope")
            val vm = viewModel(AppMode.SYNCED)

            vm.analyzed("photo.zip")

            assertEquals(R.string.food_package_error_not_a_package, vm.importState.value.errorRes)
            assertNull(vm.importState.value.preview)
            coVerify(exactly = 0) { api.previewFoodPackage(any(), any()) }
        }

    @Test
    fun explainsWhyAFileCouldNotBeOpened() =
        runBlocking<Unit> {
            coEvery { local.preview(pkg.path) } throws FoodPackageException(FoodPackageException.Kind.ACCOUNT_EXPORT, "x")
            val vm = viewModel(AppMode.LOCAL)

            vm.analyzed("bissbilanz.zip")
            assertEquals(R.string.food_package_error_account_export, vm.importState.value.errorRes)

            vm.openIncoming(PendingPackageImport.Request("big.bissbilanz", null, PendingPackageImport.Problem.TOO_LARGE))
            assertEquals(R.string.food_package_file_too_large, vm.importState.value.errorRes)

            vm.openIncoming(PendingPackageImport.Request("gone.bissbilanz", null, PendingPackageImport.Problem.UNREADABLE))
            assertEquals(R.string.food_package_error_unreadable, vm.importState.value.errorRes)
            assertEquals("gone.bissbilanz", vm.importState.value.fileName)
        }

    @Test
    fun anIncomingFileIsAnalyzedLikeAPickedOne() =
        runBlocking<Unit> {
            coEvery { local.preview(pkg.path) } returns preview()
            val vm = viewModel(AppMode.LOCAL)

            vm.openIncoming(PendingPackageImport.Request("Lasagne.bissbilanz", pkg.path))
            awaitState(vm.importState) { it.preview != null }

            assertEquals("Lasagne.bissbilanz", vm.importState.value.fileName)
        }

    @Test
    fun localExportWritesTheFileUnderItsShareName() =
        runBlocking<Unit> {
            val selection = slot<FoodPackageSelection>()
            coEvery { local.summarize(any()) } returns mockk(relaxed = true)
            coEvery { local.export(capture(selection), any()) } returns ExportedPackage(byteArrayOf(5, 6), "Lasagne.bissbilanz", 0, 1)
            val cache = createTempDirectory().toFile()
            val vm = viewModel(AppMode.LOCAL)

            vm.startExport(recipeIds = listOf("temp_r1"), recipesOnly = true)
            vm.exportPackage(cache)
            val file = awaitState(vm.exportedFile) { it != null }

            assertEquals("Lasagne.bissbilanz", file?.name)
            assertEquals(listOf<Byte>(5, 6), file?.readBytes()?.toList())
            assertEquals(listOf("temp_r1"), selection.captured.recipeIds)
            coVerify(exactly = 0) { api.exportFoodPackage(any()) }
            cache.deleteRecursively()
        }

    @Test
    fun aSyncedExportKeepsTheNameTheServerChose() =
        runBlocking<Unit> {
            coEvery { api.summarizeFoodPackage(any()) } returns mockk(relaxed = true)
            coEvery { api.exportFoodPackage(any()) } returns FoodPackageDownload(byteArrayOf(7), "Käsespätzle.bissbilanz")
            val cache = createTempDirectory().toFile()
            val vm = viewModel(AppMode.SYNCED)

            vm.startExport()
            vm.exportPackage(cache)
            val file = awaitState(vm.exportedFile) { it != null }

            assertEquals("Käsespätzle.bissbilanz", file?.name)
            coVerify(exactly = 0) { local.export(any(), any()) }
            cache.deleteRecursively()
        }

    @Test
    fun aPackageWithTooManyFoodsSkipsThePerItemReviewAndOffersTheBulkImport() =
        runBlocking<Unit> {
            coEvery { bulkImporter.peek(pkg.path) } returns BulkManifestInfo("2026-10-06", 48_000, 3)
            val vm = viewModel(AppMode.SYNCED)

            vm.analyzed("huge.bissbilanz")

            assertEquals(
                48_000,
                vm.importState.value.bulk
                    ?.foodCount,
            )
            assertNull(vm.importState.value.preview)
            coVerify(exactly = 0) { api.previewFoodPackage(any(), any()) }
            coVerify(exactly = 0) { local.preview(any()) }
        }

    @Test
    fun aFileBeyondTheNormalSizeLimitGoesTheBulkWayEvenWithFewFoods() =
        runBlocking<Unit> {
            RandomAccessFile(pkg, "rw").use { it.setLength(MAX_PACKAGE_BYTES + 1) }
            coEvery { bulkImporter.peek(pkg.path) } returns BulkManifestInfo(null, 10, 0)
            val vm = viewModel(AppMode.LOCAL)

            vm.analyzed()

            assertNotNull(vm.importState.value.bulk)
            coVerify(exactly = 0) { local.preview(any()) }
        }

    @Test
    fun startingABulkImportHandsTheFileToTheBackgroundJobAndLetsGoOfIt() =
        runBlocking<Unit> {
            coEvery { bulkImporter.peek(pkg.path) } returns BulkManifestInfo(null, 48_000, 0)
            val vm = viewModel(AppMode.SYNCED)
            vm.analyzed("huge.bissbilanz")

            vm.startBulkImport()

            verify { bulkImports.start(pkg.path, "huge.bissbilanz") }
            assertNull(vm.importState.value.path)
            assertTrue(vm.importState.value.importing)
            assertTrue(pkg.exists())
        }

    @Test
    fun aNormalPackageIsNotOfferedTheBulkImport() =
        runBlocking<Unit> {
            coEvery { bulkImporter.peek(pkg.path) } returns BulkManifestInfo(null, 12, 0)
            coEvery { local.preview(pkg.path) } returns preview()
            val vm = viewModel(AppMode.LOCAL)

            vm.analyzed()

            assertNull(vm.importState.value.bulk)
            assertNotNull(vm.importState.value.preview)
        }

    @Test
    fun bulkFailuresAreExplainedInPlainWords() =
        runBlocking<Unit> {
            val vm = viewModel(AppMode.SYNCED)

            assertEquals(R.string.bulk_import_error_signed_out, vm.bulkErrorRes("SIGNED_OUT"))
            assertEquals(R.string.bulk_import_error_failed, vm.bulkErrorRes("FAILED"))
            assertEquals(R.string.food_package_error_not_a_package, vm.bulkErrorRes("NOT_A_PACKAGE"))
            assertEquals(R.string.food_package_error_invalid, vm.bulkErrorRes("DAMAGED"))
            assertEquals(R.string.bulk_import_error_failed, vm.bulkErrorRes("SOMETHING_NEW"))
        }

    @Test
    fun aPreviewThatFailedForAPassingReasonCanBeRetried() =
        runBlocking<Unit> {
            coEvery { local.preview(pkg.path) } throws IllegalStateException("offline") andThen preview()
            val vm = viewModel(AppMode.LOCAL)

            vm.analyzed()
            assertEquals(R.string.food_package_preview_failed, vm.importState.value.errorRes)
            assertTrue(vm.importState.value.retryable)

            vm.retryPreview()
            awaitState(vm.importState) { it.preview != null && !it.analyzing }
            assertNull(vm.importState.value.errorRes)
        }

    @Test
    fun aCommitResultDoesNotLandOnAPackageOpenedMeanwhile() =
        runBlocking<Unit> {
            val second = File.createTempFile("package2", ".pkg").apply { writeBytes(byteArrayOf(4, 5, 6)) }
            coEvery { local.preview(any()) } returns preview()
            coEvery { local.commit(pkg.path, any()) } coAnswers {
                kotlinx.coroutines.delay(300)
                result
            }
            val vm = viewModel(AppMode.LOCAL)

            vm.analyzed()
            vm.commit()
            vm.analyze("b.bissbilanz", second.path)
            awaitState(vm.importState) { it.preview != null && !it.analyzing }
            kotlinx.coroutines.delay(600)

            assertEquals("b.bissbilanz", vm.importState.value.fileName)
            assertNull(vm.importState.value.result)
            assertFalse(vm.importState.value.importing)
            second.delete()
        }

    @Test
    fun aFailedSummaryOffersARetry() =
        runBlocking<Unit> {
            coEvery { api.summarizeFoodPackage(any()) } throws IllegalStateException("offline") andThen
                mockk<FoodPackageSummaryResponse>(relaxed = true)
            val vm = viewModel(AppMode.SYNCED)

            vm.startExport()
            mainDispatcher.scheduler.advanceUntilIdle()
            assertTrue(vm.exportState.value.summaryFailed)

            vm.retrySummary()
            mainDispatcher.scheduler.advanceUntilIdle()
            assertFalse(vm.exportState.value.summaryFailed)
            assertNotNull(vm.exportState.value.summary)
        }

    private val serverRecipeId = "0b6f1c1e-4d2a-4f6e-9a51-7c3d2e8f9a10"
    private val serverFoodId = "5d1e2f3a-8b7c-4d6e-a5f4-3b2c1d0e9f8a"
    private val existingFoodId = "9e8d7c6b-5a4f-4e3d-b2c1-a0f9e8d7c6b5"

    @Test
    fun aSyncedShareSendsTheServerIdsOfFoodsAndRecipesCreatedOnThisDevice() =
        runBlocking<Unit> {
            coEvery { foodRepo.resolveId(any()) } answers { firstArg() }
            coEvery { foodRepo.resolveId("temp_f1") } returns serverFoodId
            coEvery { recipeRepo.resolveId("temp_r1") } returns serverRecipeId
            val summarized = slot<FoodPackageSelection>()
            coEvery { api.summarizeFoodPackage(capture(summarized)) } returns mockk(relaxed = true)
            val exported = slot<FoodPackageSelection>()
            coEvery { api.exportFoodPackage(capture(exported)) } returns FoodPackageDownload(byteArrayOf(7), "Lasagne.bissbilanz")
            val cache = createTempDirectory().toFile()
            val vm = viewModel(AppMode.SYNCED)

            vm.startExport(foodIds = listOf("temp_f1", existingFoodId), recipeIds = listOf("temp_r1"))
            mainDispatcher.scheduler.advanceUntilIdle()
            vm.exportPackage(cache)
            awaitState(vm.exportedFile) { it != null }

            assertEquals(listOf(serverFoodId, existingFoodId), summarized.captured.foodIds)
            assertEquals(listOf(serverRecipeId), summarized.captured.recipeIds)
            assertEquals(listOf(serverFoodId, existingFoodId), exported.captured.foodIds)
            assertEquals(listOf(serverRecipeId), exported.captured.recipeIds)
            // The sheet keeps the ids it was opened with.
            assertEquals(listOf("temp_r1"), vm.exportState.value.recipeIds)
            coVerify(exactly = 0) { syncManager.syncPendingQueue() }
            cache.deleteRecursively()
        }

    @Test
    fun aRecipeStillWaitingInTheQueueIsUploadedBeforeTheSummary() =
        runBlocking<Unit> {
            coEvery { recipeRepo.resolveId("temp_r1") } returnsMany listOf("temp_r1", serverRecipeId)
            val summarized = slot<FoodPackageSelection>()
            coEvery { api.summarizeFoodPackage(capture(summarized)) } returns mockk(relaxed = true)
            val vm = viewModel(AppMode.SYNCED)

            vm.startExport(recipeIds = listOf("temp_r1"), recipesOnly = true)
            mainDispatcher.scheduler.advanceUntilIdle()

            coVerify { syncManager.syncPendingQueue() }
            assertEquals(listOf(serverRecipeId), summarized.captured.recipeIds)
            assertFalse(vm.exportState.value.notUploaded)
            assertNotNull(vm.exportState.value.summary)
        }

    @Test
    fun aRecipeNotOnTheServerYetIsNeverSentAndCanBeRetriedOnceItIs() =
        runBlocking<Unit> {
            coEvery { recipeRepo.resolveId("temp_r1") } returns "temp_r1"
            coEvery { api.summarizeFoodPackage(any()) } returns mockk(relaxed = true)
            val vm = viewModel(AppMode.SYNCED)

            vm.startExport(recipeIds = listOf("temp_r1"), recipesOnly = true)
            mainDispatcher.scheduler.advanceUntilIdle()

            assertTrue(vm.exportState.value.notUploaded)
            assertFalse(vm.exportState.value.summaryFailed)
            assertNull(vm.exportState.value.summary)
            coVerify(exactly = 0) { api.summarizeFoodPackage(any()) }
            verify(exactly = 0) { errorReporter.captureException(any()) }

            coEvery { recipeRepo.resolveId("temp_r1") } returns serverRecipeId
            vm.retrySummary()
            mainDispatcher.scheduler.advanceUntilIdle()

            assertFalse(vm.exportState.value.notUploaded)
            assertNotNull(vm.exportState.value.summary)
        }

    @Test
    fun exportingARecipeNotOnTheServerYetSaysSoInsteadOfSendingIt() =
        runBlocking<Unit> {
            coEvery { recipeRepo.resolveId("temp_r1") } returns "temp_r1"
            val cache = createTempDirectory().toFile()
            val vm = viewModel(AppMode.SYNCED)

            vm.startExport(recipeIds = listOf("temp_r1"), recipesOnly = true)
            vm.exportPackage(cache)
            mainDispatcher.scheduler.advanceUntilIdle()

            assertEquals(UiMessage(R.string.food_package_not_uploaded), vm.snackbarMessage.value)
            assertFalse(vm.exportState.value.exporting)
            assertNull(vm.exportedFile.value)
            coVerify(exactly = 0) { api.exportFoodPackage(any()) }
            verify(exactly = 0) { errorReporter.captureException(any()) }
            cache.deleteRecursively()
        }

    @Test
    fun startingAnExportDropsAPackageAnEarlierSheetLeftBehind() =
        runBlocking<Unit> {
            coEvery { local.export(any(), any()) } returns ExportedPackage(byteArrayOf(5, 6), "Lasagne.bissbilanz", 0, 1)
            val cache = createTempDirectory().toFile()
            val vm = viewModel(AppMode.LOCAL)

            vm.startExport(recipeIds = listOf("temp_r1"), recipesOnly = true)
            vm.exportPackage(cache)
            awaitState(vm.exportedFile) { it != null }
            vm.startExport(recipeIds = listOf("temp_r2"), recipesOnly = true)

            assertNull(vm.exportedFile.value)
            cache.deleteRecursively()
        }

    @Test
    fun doneOnABulkOutcomeKeepsAPackageOpenedSince() =
        runBlocking<Unit> {
            coEvery { local.preview(pkg.path) } returns preview()
            val vm = viewModel(AppMode.LOCAL)
            vm.analyzed()

            vm.finishBulkImport()

            verify { bulkImports.acknowledge() }
            assertEquals(pkg.path, vm.importState.value.path)
            assertNotNull(vm.importState.value.preview)
            assertTrue(pkg.exists())
        }

    @Test
    fun cancellingABulkImportStopsTheJobAndClearsTheScreen() =
        runBlocking<Unit> {
            coEvery { bulkImporter.peek(pkg.path) } returns BulkManifestInfo(null, 48_000, 0)
            val vm = viewModel(AppMode.SYNCED)
            vm.analyzed("huge.bissbilanz")
            vm.startBulkImport()

            vm.cancelBulkImport()

            coVerify { bulkImports.cancel() }
            assertEquals(FoodPackageViewModel.ImportState(), vm.importState.value)
        }

    @Test
    fun cancellingABulkImportKeepsAPackageOpenedWhileItRan() =
        runBlocking<Unit> {
            coEvery { local.preview(pkg.path) } returns preview()
            val vm = viewModel(AppMode.LOCAL)
            vm.analyzed()

            vm.cancelBulkImport()

            coVerify { bulkImports.cancel() }
            assertEquals(pkg.path, vm.importState.value.path)
            assertNotNull(vm.importState.value.preview)
        }
}
