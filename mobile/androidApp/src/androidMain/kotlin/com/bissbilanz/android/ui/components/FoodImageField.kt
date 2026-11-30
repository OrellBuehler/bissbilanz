package com.bissbilanz.android.ui.components

import android.graphics.Bitmap
import android.net.Uri
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.PickVisualMediaRequest
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.Image
import androidx.compose.material.icons.outlined.PhotoCamera
import androidx.compose.material.icons.outlined.PhotoLibrary
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Icon
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.lifecycle.ViewModel
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewModelScope
import androidx.lifecycle.viewmodel.compose.viewModel
import com.bissbilanz.ErrorReporter
import com.bissbilanz.android.R
import com.bissbilanz.android.images.FoodImageUploader
import com.bissbilanz.android.ui.theme.Dimens
import com.bissbilanz.android.ui.theme.Ledger
import com.bissbilanz.android.util.createImageUri
import com.bissbilanz.android.util.rememberCameraCaptureLauncher
import com.bissbilanz.android.util.requireUprightBitmap
import com.bissbilanz.android.util.toUploadBytes
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import org.koin.compose.koinInject
import java.util.UUID

/**
 * The server thumbnails to 512×512, so 800 px leaves headroom for a future
 * retina bump while roughly quartering the upload against the AI-task path
 * (which needs 1600 px only because a model has to read a label).
 */
private const val MAX_UPLOAD_DIMENSION = 800
private const val UPLOAD_QUALITY = 85

/**
 * Runs [FoodImageField] and [RecipeStepPhotoField] uploads outside composition, so
 * rotating the screen (or any other recreation of the form) neither cancels one nor loses
 * the URL it produces. One instance per screen holds every field's upload by the field's
 * saved key, and drops it once the URL has reached the form, so opening a form again and
 * again does not pile up state.
 */
internal class FoodImageUploadViewModel(
    private val uploader: FoodImageUploader,
    private val errorReporter: ErrorReporter,
) : ViewModel() {
    data class Upload(
        val inFlight: Boolean = false,
        /** The finished upload's URL, until the field has handed it to the form. */
        val url: String? = null,
        val failed: Boolean = false,
    ) {
        /** Still "uploading" until the URL has reached the form, so Save never runs without it. */
        val isUploading: Boolean get() = inFlight || url != null
    }

    private val _uploads = MutableStateFlow<Map<String, Upload>>(emptyMap())
    val uploads: StateFlow<Map<String, Upload>> = _uploads.asStateFlow()

    fun upload(
        key: String,
        cropped: Bitmap,
        transparent: Boolean,
        maxDimension: Int = MAX_UPLOAD_DIMENSION,
        quality: Int = UPLOAD_QUALITY,
        purpose: String? = null,
    ) {
        if (_uploads.value[key]?.inFlight == true) return
        _uploads.update { it + (key to Upload(inFlight = true)) }
        viewModelScope.launch {
            val result =
                try {
                    val encoded =
                        withContext(Dispatchers.IO) {
                            cropped.toUploadBytes(maxDimension, quality, transparent)
                        }
                    Upload(url = uploader.store(encoded.bytes, purpose = purpose, format = encoded.format))
                } catch (e: CancellationException) {
                    throw e
                } catch (e: Exception) {
                    errorReporter.captureException(e)
                    Upload(failed = true)
                }
            _uploads.update { it + (key to result) }
        }
    }

    fun consumeUploadedUrl(key: String) {
        _uploads.update { it - key }
    }
}

/** The view model behind every image field of the current screen, and this field's upload in it. */
@Composable
internal fun rememberImageUpload(): Pair<FoodImageUploadViewModel, String> {
    val uploader: FoodImageUploader = koinInject()
    val errorReporter: ErrorReporter = koinInject()
    // Saved, so the field finds its upload again after recreation.
    val key = rememberSaveable { UUID.randomUUID().toString() }
    val uploads = viewModel { FoodImageUploadViewModel(uploader, errorReporter) }
    return uploads to key
}

/**
 * The image row of a food or recipe form: shows the current photo, and offers
 * camera, library and removal. Everything from capture through square crop,
 * downscale and upload happens here; [onImageUrlChange] receives the URL to store
 * on the row (null when the user removes the image). [onUploadingChange] reports an
 * upload in flight, so the form can hold Save (and its own dismissal) until the URL
 * has arrived.
 */
@Composable
fun FoodImageField(
    imageUrl: String?,
    onImageUrlChange: (String?) -> Unit,
    modifier: Modifier = Modifier,
    label: String = stringResource(R.string.food_image_label),
    onUploadingChange: (Boolean) -> Unit = {},
) {
    val context = LocalContext.current
    val errorReporter: ErrorReporter = koinInject()
    val scope = rememberCoroutineScope()

    val (uploads, uploadKey) = rememberImageUpload()
    val allUploads by uploads.uploads.collectAsStateWithLifecycle()
    val upload = allUploads[uploadKey] ?: FoodImageUploadViewModel.Upload()
    val uploadedUrl = upload.url
    val isUploading = upload.isUploading

    // Saveable: the camera app can outlive this process, and the result must still
    // know where the photo went.
    var cameraUri by rememberSaveable { mutableStateOf<Uri?>(null) }
    var cropCandidate by remember { mutableStateOf<Bitmap?>(null) }
    var readFailedFlag by remember { mutableStateOf(false) }
    val currentOnUploadingChange by rememberUpdatedState(onUploadingChange)
    val currentOnImageUrlChange by rememberUpdatedState(onImageUrlChange)

    LaunchedEffect(isUploading) { currentOnUploadingChange(isUploading) }
    LaunchedEffect(uploadedUrl) {
        uploadedUrl?.let {
            currentOnImageUrlChange(it)
            uploads.consumeUploadedUrl(uploadKey)
        }
    }

    val errorMessage =
        when {
            readFailedFlag -> stringResource(R.string.photo_read_failed)
            upload.failed -> stringResource(R.string.food_image_upload_failed)
            else -> null
        }

    fun load(uri: Uri) {
        readFailedFlag = false
        scope.launch {
            try {
                cropCandidate = withContext(Dispatchers.IO) { requireUprightBitmap(context, uri) }
            } catch (e: CancellationException) {
                throw e
            } catch (e: Exception) {
                errorReporter.captureException(e)
                readFailedFlag = true
            }
        }
    }

    val pickMedia =
        rememberLauncherForActivityResult(ActivityResultContracts.PickVisualMedia()) { uri ->
            if (uri != null) load(uri)
        }
    val takePicture =
        rememberCameraCaptureLauncher { success ->
            cameraUri?.takeIf { success }?.let { load(it) }
        }

    fun upload(
        cropped: Bitmap,
        transparent: Boolean,
    ) {
        cropCandidate = null
        readFailedFlag = false
        uploads.upload(uploadKey, cropped, transparent)
    }

    LedgerPhotoRow(
        label = label,
        imageUrl = imageUrl,
        imageDescription = label,
        isUploading = isUploading,
        errorMessage = errorMessage,
        cameraDescription = stringResource(R.string.food_image_take_photo),
        libraryDescription = stringResource(R.string.food_image_choose_photo),
        onCamera = {
            val uri = createImageUri(context, "food-photo")
            cameraUri = uri
            takePicture.launch(uri)
        },
        onLibrary = {
            pickMedia.launch(PickVisualMediaRequest(ActivityResultContracts.PickVisualMedia.ImageOnly))
        },
        removeLabel = stringResource(R.string.food_image_remove),
        onRemove = { onImageUrlChange(null) },
        modifier = modifier,
    )

    cropCandidate?.let { bitmap ->
        ImageCropDialog(
            bitmap = bitmap,
            onCancel = { cropCandidate = null },
            onCropped = { cropped, transparent -> upload(cropped, transparent) },
        )
    }
}

/**
 * A photo field as a Ledger row: the thumbnail (or a hairline placeholder) beside its
 * [label], the outlined camera and library buttons and, once there is a photo, a
 * destructive "remove" text action. Shared by the food, recipe and step photo fields.
 */
@Composable
internal fun LedgerPhotoRow(
    label: String,
    imageUrl: String?,
    imageDescription: String,
    isUploading: Boolean,
    errorMessage: String?,
    cameraDescription: String,
    libraryDescription: String,
    onCamera: () -> Unit,
    onLibrary: () -> Unit,
    removeLabel: String,
    onRemove: () -> Unit,
    modifier: Modifier = Modifier,
    thumbSize: Dp = 64.dp,
) {
    val shape = RoundedCornerShape(Dimens.ControlRadius)
    Column(modifier = modifier, verticalArrangement = Arrangement.spacedBy(6.dp)) {
        Row(
            horizontalArrangement = Arrangement.spacedBy(14.dp),
            verticalAlignment = Alignment.CenterVertically,
            modifier = Modifier.fillMaxWidth(),
        ) {
            Box(
                modifier =
                    Modifier
                        .size(thumbSize)
                        .clip(shape)
                        .then(
                            if (imageUrl == null ||
                                isUploading
                            ) {
                                Modifier.border(Dimens.Hairline, Ledger.colors.hairline, shape)
                            } else {
                                Modifier
                            },
                        ),
                contentAlignment = Alignment.Center,
            ) {
                when {
                    isUploading ->
                        CircularProgressIndicator(modifier = Modifier.size(22.dp), color = Ledger.colors.ink, strokeWidth = 2.dp)
                    imageUrl != null ->
                        FoodImage(imageUrl = imageUrl, contentDescription = imageDescription, modifier = Modifier.size(thumbSize))
                    else ->
                        Icon(
                            Icons.Outlined.Image,
                            contentDescription = null,
                            tint = Ledger.colors.tertiary,
                            modifier = Modifier.size(22.dp),
                        )
                }
            }
            Column(modifier = Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                Text(label, style = Ledger.type.bodyDense, color = Ledger.colors.ink, maxLines = 1, overflow = TextOverflow.Ellipsis)
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
                    LedgerOutlinedIconButton(Icons.Outlined.PhotoCamera, cameraDescription, onCamera, enabled = !isUploading)
                    LedgerOutlinedIconButton(Icons.Outlined.PhotoLibrary, libraryDescription, onLibrary, enabled = !isUploading)
                    if (imageUrl != null && !isUploading) {
                        TertiaryButton(text = removeLabel, onClick = onRemove, color = Ledger.colors.destructive)
                    }
                }
            }
        }
        errorMessage?.let { FormNote(it, isError = true) }
    }
}
