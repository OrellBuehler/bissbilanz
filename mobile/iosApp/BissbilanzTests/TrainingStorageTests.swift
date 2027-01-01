@testable import Bissbilanz
import Foundation
import SwiftData
import Testing

/// Workouts and own exercises between the store, the queue and the server.
@Suite("Training storage and sync")
@MainActor
struct TrainingStorageTests {
    private static let sessionsPath = "/api/training/sessions"
    private static let exercisesPath = "/api/training/exercises"

    private func stubServer(_ harness: RepositoryHarness, sessions: [TrainingSession]) throws {
        let page = try TrainingSamples.page(sessions)
        harness.stub("GET", Self.sessionsPath, json: page)
        harness.stub("GET", Self.exercisesPath, json: #"{"exercises": []}"#)
    }

    private func sentRevisions(_ harness: RepositoryHarness, _ id: String) throws -> [Int] {
        try harness.recordedBodies("PUT", "\(Self.sessionsPath)/\(id)").map {
            try JSONDecoder().decode(TrainingSessionBody.self, from: $0).doc.rev
        }
    }

    private func waitUntilSent(_ request: String, by harness: RepositoryHarness) async throws {
        var waited = 0
        while !harness.recordedRequests.contains(request), waited < 2000 {
            try await Task.sleep(for: .milliseconds(10))
            waited += 10
        }
        try #require(harness.recordedRequests.contains(request))
    }

    /// An account that holds nothing but what a test stubs on top.
    private func stubEmptyAccount(_ harness: RepositoryHarness) {
        let answers = [
            "/api/account": #"{"user": {}, "dataRange": {}}"#,
            "/api/foods": #"{"foods": []}"#,
            "/api/recipes": #"{"recipes": []}"#,
            "/api/supplements": #"{"supplements": []}"#,
            "/api/supplements/history": #"{"history": []}"#,
            "/api/reminders": #"{"reminders": []}"#,
            "/api/entries/range": #"{"entries": []}"#,
            "/api/sleep": #"{"entries": []}"#,
            "/api/day-properties": #"{"data": []}"#,
            "/api/weight": #"{"entries": []}"#,
            "/api/goals": #"{"goals": null}"#,
            "/api/preferences": MigratorTests.preferencesJSON,
        ]
        for (path, json) in answers {
            harness.stub("GET", path, json: json)
        }
    }

    private func downgrader(_ harness: RepositoryHarness) -> AccountDowngrader {
        let signedOut = AuthTokenStorage(load: { _ in nil }, save: { _, _ in }, delete: { _ in })
        return AccountDowngrader(
            api: harness.api,
            context: harness.context,
            syncManager: harness.syncManager,
            authManager: AuthManager(baseURL: harness.baseURL, tokenStorage: signedOut),
            appModeManager: harness.appMode,
            defaults: harness.defaults
        )
    }

    // MARK: - Repository

    @Test("The whole history is read first, the last 90 days after that")
    func refreshWindows() async throws {
        let harness = try RepositoryHarness()
        let repository = harness.trainingRepository
        try stubServer(harness, sessions: [TrainingSamples.session(id: "old", date: "2020-01-01")])

        try await repository.refresh()
        #expect(repository.sessions?.map(\.id) == ["old"])
        try stubServer(harness, sessions: [])
        try await repository.refresh()

        #expect(repository.sessions?.map(\.id) == ["old"], "a workout before the window is not missing")
        let queries = harness.recordedQueries("GET", Self.sessionsPath)
        #expect(queries.count == 2)
        #expect(queries.first?.contains("from=") == false)
        let from = DateFormatting.isoDay(daysBefore: TrainingStore.refreshDays)
        #expect(queries.last?.contains("from=\(from)") == true)
    }

    @Test("Once a week the whole history is read again")
    func weeklyRead() async throws {
        let harness = try RepositoryHarness()
        let repository = harness.trainingRepository
        try stubServer(harness, sessions: [TrainingSamples.session(id: "deleted elsewhere", date: "2020-01-01")])
        #expect(repository.isHistoryMissing)
        try await repository.refresh()
        #expect(!repository.isHistoryMissing)
        try stubServer(harness, sessions: [TrainingSamples.session(id: "late entry", date: "2020-02-01")])

        let day: TimeInterval = 86400
        let lately = AppClock.now.addingTimeInterval(-6 * day)
        harness.defaults.set(lately, forKey: TrainingStore.loadedKey)
        try await repository.refresh()
        #expect(repository.sessions?.contains { $0.id == "deleted elsewhere" } == true)
        #expect(harness.defaults.object(forKey: TrainingStore.loadedKey) as? Date == lately)

        harness.defaults.set(AppClock.now.addingTimeInterval(-8 * day), forKey: TrainingStore.loadedKey)
        try await repository.refresh()
        #expect(repository.sessions?.map(\.id) == ["late entry"])
        let queries = harness.recordedQueries("GET", Self.sessionsPath)
        #expect(queries.map { $0.contains("from=") } == [false, true, false])
    }

    @Test("Every page is read")
    func pages() async throws {
        let harness = try RepositoryHarness()
        let first = try TrainingSamples.page([TrainingSamples.session(id: "w2", date: "2026-03-04")], next: "cursor")
        let second = try TrainingSamples.page([TrainingSamples.session(id: "w1")])
        harness.stubSequence("GET", Self.sessionsPath, [(200, first, [:]), (200, second, [:])])
        harness.stub("GET", Self.exercisesPath, json: #"{"exercises": []}"#)
        let repository = harness.trainingRepository

        try await repository.refresh()

        #expect(repository.sessions?.map(\.id) == ["w2", "w1"])
        #expect(harness.recordedQueries("GET", Self.sessionsPath).last?.contains("before=cursor") == true)
    }

    @Test("A refresh drops what the server no longer has and keeps what it never got")
    func refreshKeepsUnsynced() async throws {
        let harness = try RepositoryHarness()
        let repository = harness.trainingRepository
        try stubServer(harness, sessions: [TrainingSamples.session(id: "gone"), TrainingSamples.session(id: "edited")])
        try await repository.refresh()

        repository.save(TrainingSamples.session(id: "edited", rev: 7))
        repository.save(TrainingSamples.session(id: "new", date: "2026-03-05"))
        harness.defaults.removeObject(forKey: TrainingStore.loadedKey)
        try stubServer(harness, sessions: [TrainingSamples.session(id: "edited", rev: 2)])
        try await repository.refresh()

        #expect(repository.sessions?.map(\.id) == ["new", "edited"])
        #expect(repository.session(id: "edited")?.doc.rev == 7)
    }

    @Test("A workout finished and sent while the server is asked survives its older answer")
    func refreshKeepsWhatWasJustSent() async throws {
        let harness = try RepositoryHarness()
        let repository = harness.trainingRepository
        try harness.stub("GET", Self.sessionsPath, json: TrainingSamples.page([]), delayMs: 300)
        harness.stub("GET", Self.exercisesPath, json: #"{"exercises": []}"#)
        harness.stub("PUT", "\(Self.sessionsPath)/w1")

        let refresh = Task { try await repository.refresh() }
        try await waitUntilSent("GET \(Self.sessionsPath)", by: harness)
        repository.save(TrainingSamples.session(id: "w1"))
        await harness.syncManager.drainPendingQueue()
        #expect(harness.syncManager.queuedRows().isEmpty)
        try await refresh.value

        #expect(repository.sessions?.map(\.id) == ["w1"])
    }

    @Test("In Local mode a refresh shows what iCloud brought, each document once")
    func localRefresh() async throws {
        let harness = try RepositoryHarness(mode: .local)
        let repository = harness.trainingRepository
        repository.save(TrainingSamples.session(id: "w1", rev: 1))
        await repository.load()

        for (id, rev) in [("w1", 5), ("w2", 1)] {
            let session = TrainingSamples.session(id: id, rev: rev)
            let row = LocalTrainingDocument(
                kind: .session, id: id, date: session.date, startedAt: session.startedAt,
                jsonData: LocalStoreCoding.encode(session)
            )
            row.modifiedAt += 60
            harness.context.insert(row)
        }
        try harness.context.save()
        LocalDedup.sweep(in: harness.context)
        try await repository.refresh()

        #expect(repository.sessions?.map(\.id).sorted() == ["w1", "w2"])
        #expect(repository.session(id: "w1")?.doc.rev == 5)
        #expect(harness.recordedRequests.isEmpty)
    }

    @Test("Last time and the body weight come from the device")
    func deviceReads() async throws {
        let harness = try RepositoryHarness(mode: .local)
        let repository = harness.trainingRepository
        try harness.context.insert(LocalWeightEntry(entry: harness.weight(id: "w", date: "2026-03-01", kg: 74)))
        try harness.context.save()
        repository.save(TrainingSamples.session(id: "w1"))
        repository.save(TrainingSamples.session(id: "w2", date: "2026-03-04"))
        await repository.loadIfNeeded()

        #expect(repository.lastTime("barbell-back-squat")?.date == "2026-03-04")
        #expect(repository.lastTime("barbell-back-squat", except: "w2")?.date == "2026-03-02")
        #expect(repository.lastTime("running") == nil)
        #expect(repository.bodyWeight(on: "2026-03-02") == 74)
        #expect(repository.bodyWeight(on: "2026-02-01") == nil)
        #expect(harness.syncManager.queuedRows().isEmpty, "Local mode queues nothing")
    }

    @Test("A document of a kind without screens keeps every field")
    func unknownKindsKeepTheirFields() throws {
        let json: [String: Any] = ["id": "p1", "updatedAt": "2026-03-02T17:00:00.000Z", "doc": ["zz": 1], "name": "A"]
        let row = try #require(TrainingDocumentRow(kind: .plan, json: json))
        let data = try TrainingDocumentRow.requestBody(of: row.jsonData)
        let body = try JSONSerialization.jsonObject(with: data) as? [String: Any]
        #expect(body.map { Set($0.keys) } == ["doc", "name"])
        #expect((body?["doc"] as? [String: Int]) == ["zz": 1])
    }

    // MARK: - Queue

    @Test("Only the newest write of a workout is sent")
    func newestWriteWins() async throws {
        let harness = try RepositoryHarness()
        harness.stub("PUT", "\(Self.sessionsPath)/w1")
        let repository = harness.trainingRepository

        for rev in 1 ... 3 {
            repository.save(TrainingSamples.session(id: "w1", rev: rev))
        }
        #expect(harness.syncManager.queuedRows().count == 1)
        await harness.syncManager.drainPendingQueue()

        #expect(try sentRevisions(harness, "w1") == [3])
        #expect(harness.syncManager.queuedRows().isEmpty)
        let headers = try #require(harness.recordedHeaders("PUT", "\(Self.sessionsPath)/w1").first)
        #expect(headers["Idempotency-Key"] != nil)
        #expect(headers["X-Client-Edited-At"] != nil)
    }

    @Test("A document of a later version is written with the version of this build")
    func ownDocumentVersion() async throws {
        let harness = try RepositoryHarness()
        harness.stub("PUT", "\(Self.sessionsPath)/w1")
        harness.stub("PUT", "\(Self.exercisesPath)/own-1")
        var session = TrainingSamples.session(id: "w1")
        session.doc.schemaVersion = 2
        var exercise = TrainingSamples.exercise
        exercise.doc.schemaVersion = 2
        harness.trainingRepository.save(session)
        harness.trainingRepository.save(exercise)
        await harness.syncManager.drainPendingQueue()

        let sentSession = try #require(harness.recordedBodies("PUT", "\(Self.sessionsPath)/w1").first)
        let sentExercise = try #require(harness.recordedBodies("PUT", "\(Self.exercisesPath)/own-1").first)
        #expect(try JSONDecoder().decode(TrainingSessionBody.self, from: sentSession).doc.schemaVersion == 1)
        #expect(try JSONDecoder().decode(TrainingExerciseBody.self, from: sentExercise).doc.schemaVersion == 1)
        #expect(harness.trainingRepository.session(id: "w1")?.doc.schemaVersion == 1)
    }

    @Test("A set finished while the workout uploads goes out after it")
    func writeDuringUpload() async throws {
        let harness = try RepositoryHarness()
        harness.stub("PUT", "\(Self.sessionsPath)/w1", delayMs: 300)
        let repository = harness.trainingRepository
        repository.save(TrainingSamples.session(id: "w1", rev: 1))

        let drain = Task { await harness.syncManager.drainPendingQueue() }
        try await waitUntilSent("PUT \(Self.sessionsPath)/w1", by: harness)
        repository.save(TrainingSamples.session(id: "w1", rev: 2))
        _ = await drain.value
        await harness.syncManager.drainPendingQueue()

        #expect(try sentRevisions(harness, "w1") == [1, 2])
        #expect(harness.syncManager.queuedRows().isEmpty)
        let keys = harness.recordedHeaders("PUT", "\(Self.sessionsPath)/w1").compactMap { $0["Idempotency-Key"] }
        #expect(Set(keys).count == 2)
    }

    @Test("A server without the routes parks the workout, and a refresh keeps it")
    func olderServer() async throws {
        let harness = try RepositoryHarness()
        harness.stub("PUT", "\(Self.sessionsPath)/w1", status: 404)
        let repository = harness.trainingRepository
        repository.save(TrainingSamples.session(id: "w1"))

        await harness.syncManager.drainPendingQueue()

        let parked = try #require(harness.syncManager.parkedRows().first)
        #expect(parked.failureReason == L10n.syncServerTooOld)
        try stubServer(harness, sessions: [])
        try await repository.refresh()
        #expect(repository.sessions?.map(\.id) == ["w1"])

        repository.save(TrainingSamples.session(id: "w1", rev: 2))
        #expect(harness.syncManager.parkedRows().isEmpty, "a newer write takes the refused one's place")
        #expect(harness.syncManager.queuedRows().count == 1)
    }

    @Test("Dropping a refused workout removes it from the device")
    func discardParked() async throws {
        let harness = try RepositoryHarness()
        harness.stub("PUT", "\(Self.sessionsPath)/w1", status: 400, json: #"{"error": "invalid"}"#)
        let repository = harness.trainingRepository
        repository.save(TrainingSamples.session(id: "w1"))
        await harness.syncManager.drainPendingQueue()

        try harness.syncManager.discardParked(#require(harness.syncManager.parkedRows().first))
        await repository.load()

        #expect(harness.syncManager.queuedRows().isEmpty)
        #expect(repository.sessions?.isEmpty == true)
    }

    @Test("Deleting a workout replaces its queued write, and one already gone is fine")
    func deletes() async throws {
        let harness = try RepositoryHarness()
        harness.stub("DELETE", "\(Self.sessionsPath)/w1", status: 404)
        let repository = harness.trainingRepository
        repository.save(TrainingSamples.session(id: "w1"))
        repository.deleteSession(id: "w1")

        await harness.syncManager.drainPendingQueue()

        #expect(harness.recordedRequests == ["DELETE \(Self.sessionsPath)/w1"])
        #expect(harness.syncManager.queuedRows().isEmpty)
    }

    @Test("An own exercise is stored and queued as a whole")
    func ownExercises() async throws {
        let harness = try RepositoryHarness()
        harness.stub("PUT", "\(Self.exercisesPath)/own-1")
        let repository = harness.trainingRepository
        await repository.loadIfNeeded()
        repository.save(TrainingSamples.exercise)
        var archived = TrainingSamples.exercise
        archived.archived = true
        repository.save(archived)

        #expect(repository.exercises?.map(\.archived) == [true])
        await harness.syncManager.drainPendingQueue()
        let bodies = harness.recordedBodies("PUT", "\(Self.exercisesPath)/own-1")
        #expect(try bodies.map { try JSONDecoder().decode(TrainingExerciseBody.self, from: $0).archived } == [true])
    }

    // MARK: - Moving between the device and an account

    @Test("A first sign-in uploads the workouts under their own ids")
    func signInUploads() async throws {
        let harness = try RepositoryHarness(mode: .local)
        harness.trainingRepository.save(TrainingSamples.session(id: "w1"))
        harness.trainingRepository.save(TrainingSamples.exercise)
        harness.stub("PUT", "\(Self.sessionsPath)/w1")
        harness.stub("PUT", "\(Self.exercisesPath)/own-1")
        let migrator = harness.migrator
        #expect(migrator.plan().total == 2)

        await migrator.migrate()

        #expect(migrator.state == .completed)
        #expect(harness.appMode.mode == .synced)
        #expect(try sentRevisions(harness, "w1") == [1])
        #expect(harness.recordedBodies("PUT", "\(Self.exercisesPath)/own-1").count == 1)
        #expect(harness.syncManager.queuedRows().isEmpty)
        #expect(harness.trainingRepository.session(id: "w1") != nil)
    }

    @Test("A server without the routes keeps the workouts in the queue instead of failing the move")
    func signInAtAnOlderServer() async throws {
        let harness = try RepositoryHarness(mode: .local)
        harness.trainingRepository.save(TrainingSamples.session(id: "w1"))
        let migrator = harness.migrator

        await migrator.migrate()

        #expect(migrator.state == .completed)
        #expect(harness.syncManager.queuedRows().map(\.type) == ["upsert_training"])
        #expect(harness.trainingRepository.session(id: "w1") != nil)
    }

    @Test("Leaving the server keeps every document, the kinds without screens included")
    func leavesTheServer() async throws {
        let harness = try RepositoryHarness()
        stubEmptyAccount(harness)
        try stubServer(harness, sessions: [TrainingSamples.session(id: "w1")])
        harness.stub("GET", "/api/training/plans", json: #"{"plans": [{"id": "p1", "name": "A", "doc": {"zz": 1}}]}"#)
        harness.stub("GET", "/api/training/goals", json: #"{"goals": []}"#)
        harness.stub("GET", "/api/training/measurements", json: #"{"measurements": []}"#)

        try await downgrader(harness).moveToLocal(deletingAccount: false) { _ in }

        #expect(harness.appMode.isLocal)
        #expect(harness.trainingRepository.session(id: "w1")?.doc.items.count == 1)
        let plan = try #require(TrainingStore.rows(.plan, in: harness.context).first)
        let json = try JSONSerialization.jsonObject(with: plan.jsonData) as? [String: Any]
        #expect((json?["doc"] as? [String: Int]) == ["zz": 1])
    }

    @Test("Leaving a server without the routes keeps the workouts that are on the device")
    func leavesAnOlderServer() async throws {
        let harness = try RepositoryHarness()
        stubEmptyAccount(harness)
        TrainingStore.upsert(TrainingSamples.session(id: "w1"), in: harness.context)
        try harness.context.save()

        try await downgrader(harness).moveToLocal(deletingAccount: false) { _ in }

        #expect(harness.appMode.isLocal)
        #expect(harness.trainingRepository.session(id: "w1") != nil)
    }

    @Test("A download of the workouts that fails stops the move and changes nothing")
    func failedDownloadStopsTheMove() async throws {
        let harness = try RepositoryHarness()
        stubEmptyAccount(harness)
        harness.stub("GET", Self.sessionsPath, status: 500)

        await #expect(throws: APIError.self) {
            try await downgrader(harness).moveToLocal(deletingAccount: true) { _ in }
        }

        #expect(!harness.appMode.isLocal)
        #expect(!harness.recordedRequests.contains("DELETE /api/account"))
    }

    @Test("Signing out leaves no workout behind")
    func signOut() throws {
        let harness = try RepositoryHarness()
        harness.trainingRepository.save(TrainingSamples.session(id: "w1"))
        let migrator = harness.migrator
        var wiped = false
        migrator.onLocalDataWiped = { wiped = true }

        migrator.wipeLocalData()

        #expect(wiped)
        #expect(TrainingStore.rows(.session, in: harness.context).isEmpty)
        #expect(harness.syncManager.queuedRows().isEmpty)
    }
}
