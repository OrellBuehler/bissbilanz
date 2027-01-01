import Foundation

/// The files behind photos that wait for the server; tests bring their own.
struct WaitingPhotoFiles: Sendable {
    /// The photo behind a `file://` URL, or nil when it is gone.
    var read: @Sendable (String) -> (filename: String, data: Data)?
    /// The server hosts the photo now: its bytes become the cached copy.
    var adopt: @Sendable (_ localUrl: String, _ hostedUrl: String) -> Void

    static let device = WaitingPhotoFiles(
        read: { LocalImageStore.localPhoto(for: $0) },
        adopt: { LocalImageStore.adoptUploaded($0, as: $1) }
    )
}

/// Photos of foods, recipes and cooking steps picked while the server could not
/// be reached. Rows and queued operations name them by their `file://` URL; the
/// drain uploads one right before the operation that names it and sends the
/// operation with the hosted URL.
@MainActor
final class WaitingPhotos {
    struct Prepared {
        /// Nil when nothing is left to send: its only content was a photo that
        /// is gone or was refused.
        var operation: SyncOperation?
        /// Hosted URL by `file://` URL.
        var hosted: [String: String] = [:]
        /// `file://` URLs of photos that are gone or were refused.
        var lost: Set<String> = []
        var refused = false
    }

    private struct Photo {
        let url: String
        let purpose: String?
    }

    private struct Upload {
        let url: String
        /// When it was uploaded, or nil once a row on the server uses it.
        let unusedSince: Date?
    }

    /// An upload nothing refers to is deleted on the server after a day.
    private static let reuse: TimeInterval = 60 * 60
    private static let localScheme = "file://"

    private let files: WaitingPhotoFiles
    private let upload: @MainActor (_ data: Data, _ filename: String, _ purpose: String?) async throws -> String
    private var uploads: [String: Upload] = [:]

    init(
        files: WaitingPhotoFiles,
        upload: @escaping @MainActor (_ data: Data, _ filename: String, _ purpose: String?) async throws -> String
    ) {
        self.files = files
        self.upload = upload
    }

    /// The operation with the photos it names uploaded. Throws when the server
    /// cannot take them now; a photo it refuses is left out instead.
    func prepare(_ operation: SyncOperation, now: Date = Date()) async throws -> Prepared {
        let photos = Self.photos(in: operation)
        guard !photos.isEmpty else { return Prepared(operation: operation) }
        var prepared = Prepared()
        for photo in photos {
            do {
                if let hosted = try await hostedUrl(of: photo, now: now) {
                    prepared.hosted[photo.url] = hosted
                } else {
                    prepared.lost.insert(photo.url)
                }
            } catch {
                guard Self.refusesPhoto(error) else { throw error }
                ErrorReporter.captureWarning(
                    "Waiting photo refused",
                    context: ["reason": ErrorReporter.reason(for: error), "sync.op": operation.typeName]
                )
                prepared.lost.insert(photo.url)
                prepared.refused = true
            }
        }
        prepared.operation = Self.replacingPhotos(in: operation, with: prepared.hosted)
        return prepared
    }

    /// The operation is through: its uploads are in use from now on.
    func settle(_ prepared: Prepared) {
        for (local, hosted) in prepared.hosted {
            uploads[local] = Upload(url: hosted, unusedSince: nil)
            files.adopt(local, hosted)
        }
    }

    private func hostedUrl(of photo: Photo, now: Date) async throws -> String? {
        if let known = uploads[photo.url],
           known.unusedSince.map({ now.timeIntervalSince($0) < Self.reuse }) ?? true
        {
            return known.url
        }
        guard let file = files.read(photo.url) else { return nil }
        do {
            let hosted = try await upload(file.data, file.filename, photo.purpose)
            uploads[photo.url] = Upload(url: hosted, unusedSince: now)
            return hosted
        } catch let APIError.decodingError(error, _, _) {
            // A reply that names no image is not the server's word on the photo:
            // a captive portal answers every request with its own page.
            throw APIError.networkError(error)
        }
    }

    private static func refusesPhoto(_ error: Error) -> Bool {
        guard let status = Outage.status(of: error) else { return false }
        return (400 ..< 500).contains(status) && !Outage.isOutage(error)
    }

    // MARK: - Photos of an operation

    /// The `file://` URLs an operation names.
    static func urls(in operation: SyncOperation) -> [String] {
        photos(in: operation).map(\.url)
    }

    private static func photos(in operation: SyncOperation) -> [Photo] {
        switch operation {
        case let .setFoodImage(_, imageUrl), let .setRecipeImage(_, imageUrl):
            photos(cover: imageUrl)
        case let .createFood(body, _), let .updateFood(_, body):
            photos(cover: body.imageUrl)
        case let .createRecipe(body, _):
            photos(cover: body.imageUrl, steps: body.steps)
        case let .updateRecipe(_, body):
            photos(cover: body.imageUrl, steps: body.steps)
        default:
            []
        }
    }

    private static func photos(cover: String?, steps: [RecipeStepInput]? = nil) -> [Photo] {
        let named = [Photo(url: cover ?? "", purpose: nil)]
            + (steps ?? []).map { Photo(url: $0.imageUrl ?? "", purpose: PhotoPurpose.recipeStep) }
        return named.filter { $0.url.hasPrefix(localScheme) }
    }

    private static func replacingPhotos(in operation: SyncOperation, with hosted: [String: String]) -> SyncOperation? {
        func replaced(_ url: String?) -> String? {
            guard let url, url.hasPrefix(localScheme) else { return url }
            return hosted[url]
        }

        func replaced(_ steps: [RecipeStepInput]?) -> [RecipeStepInput]? {
            steps?.map { RecipeStepInput(text: $0.text, imageUrl: replaced($0.imageUrl)) }
        }

        switch operation {
        case let .setFoodImage(id, imageUrl):
            return replaced(imageUrl).map { .setFoodImage(id: id, imageUrl: $0) }
        case let .setRecipeImage(id, imageUrl):
            return replaced(imageUrl).map { .setRecipeImage(id: id, imageUrl: $0) }
        case .createFood(var body, let localId):
            body.imageUrl = replaced(body.imageUrl)
            return .createFood(body: body, localId: localId)
        case .updateFood(let id, var body):
            body.imageUrl = replaced(body.imageUrl)
            return .updateFood(id: id, body: body)
        case .createRecipe(var body, let localId):
            body.imageUrl = replaced(body.imageUrl)
            body.steps = replaced(body.steps)
            return .createRecipe(body: body, localId: localId)
        case .updateRecipe(let id, var body):
            body.imageUrl = replaced(body.imageUrl)
            body.steps = replaced(body.steps)
            return .updateRecipe(id: id, body: body)
        default:
            return operation
        }
    }
}
