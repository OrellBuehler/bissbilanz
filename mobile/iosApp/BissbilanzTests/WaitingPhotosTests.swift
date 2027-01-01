@testable import Bissbilanz
import Foundation
import Testing

private let photo = "file:///images/waiting-1.jpg"
private let stepPhoto = "file:///images/waiting-2.png"
private let hosted = "/uploads/aaaaaaaa-1111.webp"
private let hostedStep = "/uploads/bbbbbbbb-2222.webp"

/// What a fake server was sent, and what it answers.
@MainActor
private final class FakeUploads {
    var answers: [String: Result<String, APIError>] = [
        "waiting-1.jpg": .success(hosted), "waiting-2.png": .success(hostedStep),
    ]
    private(set) var sent: [(filename: String, purpose: String?)] = []

    func upload(filename: String, purpose: String?) throws -> String {
        sent.append((filename, purpose))
        return try (answers[filename] ?? .failure(.notFound)).get()
    }
}

/// The adopted URLs, readable from the `@Sendable` file closures.
private final class AdoptedPhotos: @unchecked Sendable {
    private let lock = NSLock()
    private var urls: [String: String] = [:]

    func adopt(_ local: String, _ hosted: String) {
        lock.withLock { urls[local] = hosted }
    }

    var all: [String: String] { lock.withLock { urls } }
}

@Suite("Photos waiting for the server")
@MainActor
struct WaitingPhotosTests {
    private let server = FakeUploads()
    private let adopted = AdoptedPhotos()

    private func makePhotos(files: [String] = [photo, stepPhoto]) -> WaitingPhotos {
        let store = WaitingPhotoFiles(
            read: { url in
                files.contains(url) ? (String(url.split(separator: "/").last ?? ""), Data("jpeg".utf8)) : nil
            },
            adopt: { [adopted] in adopted.adopt($0, $1) }
        )
        return WaitingPhotos(files: store) { [server] _, filename, purpose in
            try server.upload(filename: filename, purpose: purpose)
        }
    }

    private var recipe: RecipeCreate {
        RecipeCreate(
            name: "Soup",
            totalServings: 2,
            ingredients: [RecipeIngredientInput(foodId: "f1", quantity: 1, servingUnit: .g)],
            imageUrl: photo,
            steps: [
                RecipeStepInput(text: "Chop", imageUrl: stepPhoto),
                RecipeStepInput(text: "Stir", imageUrl: "/uploads/cccccccc-3333.webp"),
                RecipeStepInput(text: "Serve"),
            ]
        )
    }

    @Test("A food is sent with the hosted URL of its photo")
    func foodPhoto() async throws {
        var body = FoodCreate(
            name: "Skyr", servingSize: 150, servingUnit: .g, calories: 98, protein: 16, carbs: 6, fat: 0.2, fiber: 0
        )
        body.imageUrl = photo
        let photos = makePhotos()

        let prepared = try await photos.prepare(.createFood(body: body, localId: "temp_1"))

        guard case let .createFood(sent, localId) = try #require(prepared.operation) else {
            Issue.record("Expected a create")
            return
        }
        #expect(sent.imageUrl == hosted)
        #expect(sent.name == "Skyr")
        #expect(localId == "temp_1")
        #expect(server.sent.map(\.filename) == ["waiting-1.jpg"])
        #expect(server.sent.first?.purpose == nil)
    }

    @Test("A recipe's cover and step photos are uploaded for what they are")
    func recipePhotos() async throws {
        let photos = makePhotos()

        let prepared = try await photos.prepare(.createRecipe(body: recipe, localId: "temp_1"))

        guard case let .createRecipe(sent, _) = try #require(prepared.operation) else {
            Issue.record("Expected a create")
            return
        }
        #expect(sent.imageUrl == hosted)
        #expect(sent.steps?.map(\.imageUrl) == [hostedStep, "/uploads/cccccccc-3333.webp", nil])
        #expect(sent.steps?.map(\.text) == ["Chop", "Stir", "Serve"])
        #expect(server.sent.map(\.purpose) == [nil, "recipe_step"])
    }

    @Test("An operation without a waiting photo is passed on as it is")
    func nothingToUpload() async throws {
        let photos = makePhotos()

        for imageUrl in [hosted, nil] {
            let prepared = try await photos.prepare(.setFoodImage(id: "f1", imageUrl: imageUrl))
            guard case let .setFoodImage(_, sent) = try #require(prepared.operation) else {
                Issue.record("Expected the same operation")
                return
            }
            #expect(sent == imageUrl)
            #expect(prepared.hosted.isEmpty && prepared.lost.isEmpty)
        }
        #expect(server.sent.isEmpty)
    }

    @Test(
        "A server that cannot take the photo now keeps the operation waiting",
        arguments: [401, 408, 425, 429, 500, 502, 503]
    )
    func outage(status: Int) async throws {
        server.answers["waiting-1.jpg"] = .failure(status == 401 ? .unauthorized : .serverError(status, nil))
        let photos = makePhotos()

        await #expect(throws: APIError.self) {
            _ = try await photos.prepare(.setRecipeImage(id: "r1", imageUrl: photo))
        }
    }

    @Test("An answer that names no image, such as a sign-in page, is an outage")
    func captivePortal() async throws {
        let page = APIError.decodingError(URLError(.cannotParseResponse), statusCode: 200, body: nil)
        server.answers["waiting-1.jpg"] = .failure(page)
        let photos = makePhotos()

        do {
            _ = try await photos.prepare(.setFoodImage(id: "f1", imageUrl: photo))
            Issue.record("Expected an error")
        } catch {
            #expect(Outage.isOutage(error))
        }
    }

    @Test("A refused photo is left out, and a change that was only the photo has nothing left to send")
    func refused() async throws {
        server.answers["waiting-1.jpg"] = .failure(.serverError(413, nil))
        let photos = makePhotos()

        let create = try await photos.prepare(.createRecipe(body: recipe, localId: "temp_1"))
        let image = try await photos.prepare(.setFoodImage(id: "f1", imageUrl: photo))

        guard case let .createRecipe(sent, _) = try #require(create.operation) else {
            Issue.record("Expected a create")
            return
        }
        #expect(sent.imageUrl == nil)
        #expect(sent.steps?.first?.imageUrl == hostedStep)
        #expect(create.refused && create.lost == [photo])
        #expect(image.refused && image.operation == nil)
    }

    @Test("A photo whose file is gone is left out without a word")
    func gone() async throws {
        let photos = makePhotos(files: [])

        let prepared = try await photos.prepare(.setFoodImage(id: "f1", imageUrl: photo))

        #expect(prepared.operation == nil)
        #expect(prepared.lost == [photo])
        #expect(!prepared.refused)
        #expect(server.sent.isEmpty)
    }

    @Test("An upload is used again by the next attempt, until the server may have dropped it")
    func reuse() async throws {
        let photos = makePhotos()
        let operation = SyncOperation.setFoodImage(id: "f1", imageUrl: photo)
        let start = Date()

        _ = try await photos.prepare(operation, now: start)
        _ = try await photos.prepare(operation, now: start.addingTimeInterval(30 * 60))
        #expect(server.sent.count == 1)

        let later = try await photos.prepare(operation, now: start.addingTimeInterval(2 * 60 * 60))
        #expect(server.sent.count == 2)

        // In use from here on, so a later change that still names the file needs no upload.
        photos.settle(later)
        _ = try await photos.prepare(operation, now: start.addingTimeInterval(48 * 60 * 60))
        #expect(server.sent.count == 2)
        #expect(adopted.all == [photo: hosted])
    }
}

@Suite("Storing a picked photo")
@MainActor
struct PhotoUploaderTests {
    private func store(
        _ harness: RepositoryHarness,
        purpose: String? = nil,
        patience: Duration = .seconds(15)
    ) async -> String? {
        let uploader = PhotoUploader(
            api: harness.api,
            appMode: harness.appMode,
            connectivity: harness.connectivity,
            patience: patience,
            keepLocal: { _, ext in "file:///local.\(ext)" },
            keepWaiting: { _, ext in "file:///waiting.\(ext)" }
        )
        return await uploader.store(EncodedPhoto(data: Data("jpeg".utf8), isPNG: false), purpose: purpose)
    }

    @Test("Signed in, the photo is uploaded")
    func uploads() async throws {
        let harness = try RepositoryHarness()
        harness.stub("POST", "/api/images/upload", status: 201, json: #"{"imageUrl": "\#(hosted)"}"#)

        #expect(await store(harness, purpose: PhotoPurpose.recipeStep) == hosted)

        let body = try #require(harness.recordedBodies("POST", "/api/images/upload").first)
        #expect(String(decoding: body, as: UTF8.self).contains("recipe_step"))
    }

    @Test("In Local mode it stays on the device")
    func localMode() async throws {
        let harness = try RepositoryHarness(mode: .local)

        #expect(await store(harness) == "file:///local.jpg")
        #expect(harness.recordedRequests.isEmpty)
    }

    @Test("Offline it waits without asking the server")
    func offline() async throws {
        let harness = try RepositoryHarness(online: false)

        #expect(await store(harness) == "file:///waiting.jpg")
        #expect(harness.recordedRequests.isEmpty)
    }

    @Test("It waits when the server is down, busy or silent")
    func outage() async throws {
        let down = try RepositoryHarness()
        down.stub("POST", "/api/images/upload", status: 503)
        #expect(await store(down) == "file:///waiting.jpg")

        let silent = try RepositoryHarness()
        silent.stub("POST", "/api/images/upload", status: 201, json: #"{"imageUrl": "\#(hosted)"}"#, delayMs: 5000)
        #expect(await store(silent, patience: .milliseconds(100)) == "file:///waiting.jpg")
    }

    @Test("A photo the server refuses is a failure")
    func refused() async throws {
        let harness = try RepositoryHarness()
        harness.stub("POST", "/api/images/upload", status: 413)

        #expect(await store(harness) == nil)
    }
}
