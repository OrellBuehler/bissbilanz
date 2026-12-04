package com.bissbilanz.android.navigation

import android.app.Application
import android.content.ClipData
import android.content.Intent
import android.net.Uri
import kotlinx.coroutines.CancellationException
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import kotlin.test.AfterTest
import kotlin.test.assertEquals
import kotlin.test.assertFailsWith
import kotlin.test.assertFalse
import kotlin.test.assertNull
import kotlin.test.assertTrue

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [31], application = IncomingShareTest.TestApp::class)
class IncomingShareTest {
    class TestApp : Application()

    private val a = Uri.parse("content://media/external/images/1")
    private val b = Uri.parse("content://media/external/images/2")
    private val zip = Uri.parse("content://provider/downloads/Lasagne.bissbilanz")

    @AfterTest
    fun clear() {
        PendingChatShare.request.value?.let { PendingChatShare.consume(it) }
    }

    @Test
    fun oneSharedImageGoesToTheChat() {
        assertEquals(IncomingShare.Images(listOf(a)), classifyShare(Intent.ACTION_SEND, "image/jpeg", listOf(a)))
    }

    @Test
    fun severalSharedImagesGoToTheChat() {
        assertEquals(IncomingShare.Images(listOf(a, b)), classifyShare(Intent.ACTION_SEND_MULTIPLE, "image/*", listOf(a, b)))
    }

    @Test
    fun anImageTypeIsNeverAFoodPackage() {
        assertEquals(IncomingShare.Images(listOf(zip)), classifyShare(Intent.ACTION_SEND, "IMAGE/PNG", listOf(zip)))
        assertEquals(IncomingShare.None, classifyShare(Intent.ACTION_VIEW, "image/png", emptyList(), data = a))
    }

    @Test
    fun aSharedZipOrUntypedFileIsAFoodPackageNeverChat() {
        assertEquals(IncomingShare.FoodPackage(zip), classifyShare(Intent.ACTION_SEND, "application/zip", listOf(zip)))
        assertEquals(IncomingShare.FoodPackage(zip), classifyShare(Intent.ACTION_SEND, null, listOf(zip, a)))
    }

    @Test
    fun anOpenedFileIsAFoodPackageOnlyWhenItIsAContentOrFileUri() {
        assertEquals(IncomingShare.FoodPackage(zip), classifyShare(Intent.ACTION_VIEW, "application/zip", emptyList(), data = zip))
        assertEquals(
            IncomingShare.None,
            classifyShare(Intent.ACTION_VIEW, null, emptyList(), data = Uri.parse("bissbilanz://oauth/callback")),
        )
        assertEquals(IncomingShare.None, classifyShare(Intent.ACTION_VIEW, null, emptyList(), data = null))
    }

    @Test
    fun severalNonImageFilesAndOtherActionsAreNotTaken() {
        assertEquals(IncomingShare.None, classifyShare(Intent.ACTION_SEND_MULTIPLE, "application/zip", listOf(zip, a)))
        assertEquals(IncomingShare.None, classifyShare(Intent.ACTION_SEND_MULTIPLE, null, listOf(a)))
        assertEquals(IncomingShare.None, classifyShare(Intent.ACTION_SEND, "text/plain", emptyList()))
        assertEquals(IncomingShare.None, classifyShare(Intent.ACTION_MAIN, "image/png", listOf(a)))
        assertEquals(IncomingShare.None, classifyShare(null, null, emptyList()))
    }

    @Test
    fun anImageShareWithoutFilesIsStillAnImageShare() {
        assertEquals(IncomingShare.Images(emptyList()), classifyShare(Intent.ACTION_SEND, "image/png", emptyList()))
    }

    @Test
    fun streamsComeFromTheExtraOfASingleShare() {
        val intent = Intent(Intent.ACTION_SEND).setType("image/png").putExtra(Intent.EXTRA_STREAM, a)
        assertEquals(listOf(a), intent.sharedStreams())
        assertEquals(IncomingShare.Images(listOf(a)), intent.incomingShare())
    }

    @Test
    fun streamsComeFromTheListOfAMultipleShare() {
        val intent =
            Intent(Intent.ACTION_SEND_MULTIPLE)
                .setType("image/*")
                .putParcelableArrayListExtra(Intent.EXTRA_STREAM, arrayListOf(a, b, a))
        assertEquals(listOf(a, b), intent.sharedStreams())
    }

    @Test
    fun streamsFallBackToTheClipData() {
        val clip = ClipData.newRawUri("images", a).apply { addItem(ClipData.Item(b)) }
        val intent = Intent(Intent.ACTION_SEND_MULTIPLE).setType("image/*").apply { clipData = clip }
        assertEquals(listOf(a, b), intent.sharedStreams())

        val single = Intent(Intent.ACTION_SEND).setType("image/*").apply { clipData = ClipData.newRawUri("image", a) }
        assertEquals(listOf(a), single.sharedStreams())
    }

    @Test
    fun anIntentWithoutFilesHasNoStreams() {
        assertEquals(emptyList(), Intent(Intent.ACTION_SEND).setType("image/png").sharedStreams())
        assertEquals(emptyList(), Intent(Intent.ACTION_MAIN).sharedStreams())
        assertEquals(IncomingShare.None, Intent(Intent.ACTION_MAIN).incomingShare())
    }

    @Test
    fun aViewIntentWithAFileIsAFoodPackage() {
        val intent = Intent(Intent.ACTION_VIEW).setDataAndType(zip, "application/zip")
        assertEquals(IncomingShare.FoodPackage(zip), intent.incomingShare())
    }

    @Test
    fun onlyTheFirstImagesUpToTheLimitAreRead() {
        val uris = (1..8).map { Uri.parse("content://media/$it") }
        val read = mutableListOf<Uri>()

        val request =
            PendingChatShare.readPhotos(
                uris,
                {
                    read += it
                    byteArrayOf(1)
                },
                { error("unexpected") },
            )

        assertEquals(5, request.photos.size)
        assertEquals(uris.take(5), read)
        assertTrue(request.leftOut)
        assertEquals(0, request.unreadable)
    }

    @Test
    fun anUnreadableImageIsReportedAndReplacedByTheNextOne() {
        val reported = mutableListOf<Exception>()

        val request =
            PendingChatShare.readPhotos(
                listOf(a, b, zip),
                { if (it == a) throw IllegalStateException("gone") else byteArrayOf(1) },
                { reported += it },
                limit = 2,
            )

        assertEquals(2, request.photos.size)
        assertEquals(1, request.unreadable)
        assertEquals(1, reported.size)
        assertFalse(request.leftOut)
    }

    @Test
    fun whenNothingCanBeReadThereAreNoPhotos() {
        val request = PendingChatShare.readPhotos(listOf(a, b), { throw IllegalStateException("gone") }, {})
        assertEquals(emptyList(), request.photos)
        assertEquals(2, request.unreadable)
    }

    @Test
    fun cancellationIsNotSwallowedWhileReading() {
        assertFailsWith<CancellationException> {
            PendingChatShare.readPhotos(listOf(a), { throw CancellationException("stop") }, {})
        }
    }

    @Test
    fun aChatShareStaysUntilClaimedAndANewerOneIsNotDropped() {
        val first = PendingChatShare.Request(listOf(byteArrayOf(1)))
        PendingChatShare.request(first)
        assertEquals(first, PendingChatShare.request.value)

        val newer = PendingChatShare.Request(listOf(byteArrayOf(2)))
        PendingChatShare.request(newer)
        PendingChatShare.consume(first)
        assertEquals(newer, PendingChatShare.request.value)

        PendingChatShare.consume(newer)
        assertNull(PendingChatShare.request.value)
    }
}
