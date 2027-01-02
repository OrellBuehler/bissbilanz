package com.bissbilanz.android.outbox

import com.bissbilanz.repository.AiTaskRepository

/** Well within the day after which the server deletes an upload nothing refers to. */
private const val UPLOADS_KEPT_MS = 3_600_000L

/** The names of [photos] on the server, uploaded now unless an earlier attempt just did that. */
suspend fun AiTaskRepository.photoNames(
    photos: List<DevicePhoto>,
    uploaded: UploadedPhotos?,
    now: Long,
    keep: suspend (UploadedPhotos) -> Unit,
): List<String> {
    if (photos.isEmpty()) return emptyList()
    if (uploaded != null && now - uploaded.at < UPLOADS_KEPT_MS) return uploaded.names
    val names = uploadPhotos(photos.mapIndexed { index, photo -> "photo_$index.jpg" to photo.jpeg })
    keep(UploadedPhotos(names, now))
    return names
}
