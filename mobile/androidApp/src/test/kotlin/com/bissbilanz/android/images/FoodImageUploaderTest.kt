package com.bissbilanz.android.images

import android.app.Application
import android.content.Context
import androidx.test.core.app.ApplicationProvider
import com.bissbilanz.android.util.ImageFormat
import com.bissbilanz.api.ApiException
import com.bissbilanz.api.BissbilanzApi
import com.bissbilanz.mode.AppModeManager
import com.bissbilanz.sync.ConnectivityProvider
import com.bissbilanz.sync.isWaitingPhotoFile
import io.mockk.coEvery
import io.mockk.coVerify
import io.mockk.every
import io.mockk.mockk
import kotlinx.coroutines.awaitCancellation
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.test.runTest
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import java.io.File
import java.io.IOException
import kotlin.test.assertContentEquals
import kotlin.test.assertEquals
import kotlin.test.assertFailsWith
import kotlin.test.assertTrue

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [31], application = FoodImageUploaderTest.TestApp::class)
class FoodImageUploaderTest {
    class TestApp : Application()

    private val context: Context get() = ApplicationProvider.getApplicationContext()
    private val api = mockk<BissbilanzApi>()
    private val appMode = mockk<AppModeManager>()
    private val connectivity = mockk<ConnectivityProvider>()
    private val bytes = byteArrayOf(1, 2, 3)

    private fun uploader(
        local: Boolean,
        online: Boolean = true,
    ): FoodImageUploader {
        every { appMode.isLocal } returns local
        every { connectivity.isOnline } returns MutableStateFlow(online)
        return FoodImageUploader(context, api, appMode, connectivity)
    }

    @Test
    fun `uploads a png with its filename and content type and seeds the cache with the same bytes`() =
        runTest {
            coEvery { api.uploadImage(any(), any(), any(), any()) } returns "/uploads/aaaa-1111.webp"

            val url = uploader(local = false).store(bytes, format = ImageFormat.Png)

            assertEquals("/uploads/aaaa-1111.webp", url)
            coVerify { api.uploadImage("food.png", bytes, "image/png", null) }
            assertContentEquals(bytes, File(LocalImageStore.directory(context), "aaaa-1111.webp").readBytes())
        }

    @Test
    fun `uploads a jpeg by default`() =
        runTest {
            coEvery { api.uploadImage(any(), any(), any(), any()) } returns "/uploads/bbbb-2222.webp"

            uploader(local = false).store(bytes, purpose = "recipe_step")

            coVerify { api.uploadImage("food.jpg", bytes, "image/jpeg", "recipe_step") }
        }

    @Test
    fun `local mode writes a png under a png file name`() =
        runTest {
            val url = uploader(local = true).store(bytes, format = ImageFormat.Png)

            assertTrue(url.startsWith("file://"))
            assertTrue(url.endsWith(".png"))
            val file = LocalImageStore.fileFor(context, url)!!
            assertTrue(file.name.startsWith("local-"))
            assertContentEquals(bytes, file.readBytes())
        }

    @Test
    fun `local mode writes a jpeg under a jpg file name by default`() =
        runTest {
            val url = uploader(local = true).store(bytes)

            assertTrue(url.endsWith(".jpg"))
        }

    private fun assertKept(
        url: String,
        extension: String,
    ) {
        assertTrue(url.startsWith("file://"))
        val file = LocalImageStore.fileFor(context, url)!!
        assertTrue(isWaitingPhotoFile(file.name) && file.name.endsWith(extension))
        assertContentEquals(bytes, file.readBytes())
    }

    @Test
    fun `keeps the photo on the device while offline without asking the server`() =
        runTest {
            assertKept(uploader(local = false, online = false).store(bytes, format = ImageFormat.Png), ".png")
        }

    @Test
    fun `keeps the photo when the server is down or busy`() =
        runTest {
            for (outage in listOf(IOException("no route"), ApiException("bad gateway", 502), ApiException("busy", 429))) {
                coEvery { api.uploadImage(any(), any(), any(), any()) } throws outage

                assertKept(uploader(local = false).store(bytes), ".jpg")
            }
        }

    @Test
    fun `keeps the photo when the server stays silent`() =
        runTest {
            coEvery { api.uploadImage(any(), any(), any(), any()) } coAnswers { awaitCancellation() }

            assertKept(uploader(local = false).store(bytes), ".jpg")
        }

    @Test
    fun `a photo the server refuses is a failure`() =
        runTest {
            coEvery { api.uploadImage(any(), any(), any(), any()) } throws ApiException("too large", 413)

            assertFailsWith<ApiException> { uploader(local = false).store(bytes) }
        }
}
