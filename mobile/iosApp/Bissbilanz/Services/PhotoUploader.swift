import Foundation

/// What the upload route is told a photo is for (`purpose`).
enum PhotoPurpose {
    /// Keeps a cooking-step photo's aspect ratio; a cover is made a square thumbnail.
    static let recipeStep = "recipe_step"
}

/// Puts a freshly cropped photo somewhere a food, a recipe or a step can point
/// at, and returns the URL to store there, or nil when that failed.
///
/// In Local mode there is no server, so the photo is written into
/// `LocalImageStore` and referenced by a `file://` URL: the same shape the
/// account downgrade produces, which is what lets `LocalDataMigrator` re-upload
/// it if the user later signs in. While the server cannot be reached, a
/// signed-in user's photo is kept the same way and the sync queue uploads it
/// with the change that names it (`WaitingPhotos`).
@MainActor
struct PhotoUploader {
    let api: BissbilanzAPI
    let appMode: AppModeManager
    let connectivity: ConnectivityMonitor
    /// How long the form waits for the server before the photo is kept for later.
    var patience: Duration = .seconds(15)
    var keepLocal: (_ data: Data, _ fileExtension: String) -> String? = {
        LocalImageStore.writeLocalPhoto($0, fileExtension: $1)
    }

    var keepWaiting: (_ data: Data, _ fileExtension: String) -> String? = {
        LocalImageStore.writeWaitingPhoto($0, fileExtension: $1)
    }

    func store(_ photo: EncodedPhoto, purpose: String? = nil) async -> String? {
        if appMode.isLocal { return keepLocal(photo.data, photo.fileExtension) }
        guard connectivity.isOnline else { return keepWaiting(photo.data, photo.fileExtension) }
        do {
            return try await upload(photo, purpose: purpose) ?? keepWaiting(photo.data, photo.fileExtension)
        } catch {
            if Outage.isOutage(error) { return keepWaiting(photo.data, photo.fileExtension) }
            ErrorReporter.captureWarning(
                "Photo upload failed",
                context: ["reason": ErrorReporter.reason(for: error), "purpose": purpose ?? "cover"]
            )
            return nil
        }
    }

    /// Nil when the server did not answer in time.
    private func upload(_ photo: EncodedPhoto, purpose: String?) async throws -> String? {
        try await withThrowingTaskGroup(of: String?.self) { group in
            group.addTask { [api] in
                try await api.uploadImage(photo.data, filename: photo.filename, purpose: purpose)
            }
            group.addTask { [patience] in
                try await Task.sleep(for: patience)
                return nil
            }
            defer { group.cancelAll() }
            return try await group.next() ?? nil
        }
    }
}
