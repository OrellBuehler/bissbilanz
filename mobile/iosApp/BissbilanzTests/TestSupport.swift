@testable import Bissbilanz
import Foundation
import SwiftData
import Testing

// MARK: - Networking stub

/// Routes stubbed responses by "METHOD scheme://host/path". Stubs and the
/// request log are keyed by host, so every harness gets a unique fake host and
/// suites can run in parallel without clobbering each other. Unstubbed
/// requests get a 404 so API calls fail loudly instead of hanging.
final class StubURLProtocol: URLProtocol {
    struct Stub {
        let status: Int
        let body: Data
        var errorCode: URLError.Code?
        var delayMs: Int = 0
        var headers: [String: String] = [:]
    }

    private nonisolated(unsafe) static var stubs: [String: Stub] = [:]
    /// A one-shot response queue per key, drained before falling back to
    /// `stubs` — lets a test answer the same endpoint differently across
    /// successive requests (e.g. a conflict retried into a success).
    private nonisolated(unsafe) static var stubQueues: [String: [Stub]] = [:]
    private nonisolated(unsafe) static var recorded: [String] = []
    private nonisolated(unsafe) static var bodies: [String: [Data]] = [:]
    private nonisolated(unsafe) static var headers: [String: [[String: String]]] = [:]
    private nonisolated(unsafe) static var queries: [String: [String]] = [:]
    private static let lock = NSLock()

    static func stub(
        _ method: String, _ url: String,
        status: Int = 200, json: String = "{}",
        headers: [String: String] = [:],
        delayMs: Int = 0
    ) {
        lock.lock()
        defer { lock.unlock() }
        stubs["\(method) \(url)"] = Stub(status: status, body: Data(json.utf8), delayMs: delayMs, headers: headers)
    }

    /// Queues successive one-shot responses for "METHOD url", consumed in
    /// order as requests arrive; once exhausted, `stub`'s (or the default 404)
    /// response applies again.
    static func stubSequence(
        _ method: String, _ url: String,
        _ responses: [(status: Int, json: String, headers: [String: String])]
    ) {
        lock.lock()
        defer { lock.unlock() }
        stubQueues["\(method) \(url)"] = responses.map {
            Stub(status: $0.status, body: Data($0.json.utf8), headers: $0.headers)
        }
    }

    /// Makes "METHOD url" fail with a transport-level URLError.
    static func stubError(_ method: String, _ url: String, code: URLError.Code) {
        lock.lock()
        defer { lock.unlock() }
        stubs["\(method) \(url)"] = Stub(status: 0, body: Data(), errorCode: code)
    }

    /// Request bodies sent to "METHOD url", in arrival order.
    static func recordedBodies(_ method: String, _ url: String) -> [Data] {
        lock.lock()
        defer { lock.unlock() }
        return bodies["\(method) \(url)"] ?? []
    }

    /// Query strings sent to "METHOD url", in arrival order ("" when none).
    static func recordedQueries(_ method: String, _ url: String) -> [String] {
        lock.lock()
        defer { lock.unlock() }
        return queries["\(method) \(url)"] ?? []
    }

    /// `allHTTPHeaderFields` of every request sent to "METHOD url", in arrival
    /// order — e.g. asserting `X-Client-Platform`/`X-Client-Version` were set.
    static func recordedHeaders(_ method: String, _ url: String) -> [[String: String]] {
        lock.lock()
        defer { lock.unlock() }
        return headers["\(method) \(url)"] ?? []
    }

    /// Requests seen for `baseURL`, as "METHOD /path" in arrival order.
    static func recordedRequests(baseURL: String) -> [String] {
        lock.lock()
        defer { lock.unlock() }
        return recorded.compactMap { key in
            let parts = key.split(separator: " ", maxSplits: 1)
            guard parts.count == 2, parts[1].hasPrefix(baseURL) else { return nil }
            return "\(parts[0]) \(parts[1].dropFirst(baseURL.count))"
        }
    }

    override class func canInit(with _: URLRequest) -> Bool {
        true
    }

    override class func canonicalRequest(for request: URLRequest) -> URLRequest {
        request
    }

    override func startLoading() {
        let url = request.url
        let base = url.map { "\($0.scheme ?? "")://\($0.host() ?? "")" } ?? ""
        let key = "\(request.httpMethod ?? "GET") \(base)\(url?.path ?? "")"
        let body = Self.body(of: request)
        Self.lock.lock()
        Self.recorded.append(key)
        if let body {
            Self.bodies[key, default: []].append(body)
        }
        Self.headers[key, default: []].append(request.allHTTPHeaderFields ?? [:])
        Self.queries[key, default: []].append(url?.query ?? "")
        let stub: Stub?
        if var queued = Self.stubQueues[key], !queued.isEmpty {
            stub = queued.removeFirst()
            Self.stubQueues[key] = queued
        } else {
            stub = Self.stubs[key]
        }
        Self.lock.unlock()

        if let stub, stub.delayMs > 0 {
            // Delayed delivery lets tests interleave work with an in-flight request.
            let box = UncheckedSendableBox(value: self)
            Self.deliveryQueue.asyncAfter(deadline: .now() + .milliseconds(stub.delayMs)) {
                box.value.deliver(stub, url: url)
            }
        } else {
            deliver(stub, url: url)
        }
    }

    private func deliver(_ stub: Stub?, url: URL?) {
        if let code = stub?.errorCode {
            client?.urlProtocol(self, didFailWithError: URLError(code))
            return
        }
        var headerFields: [String: String] = ["Content-Type": "application/json"]
        if let extra = stub?.headers {
            headerFields.merge(extra) { _, new in new }
        }
        let response = HTTPURLResponse(
            url: url ?? URL(string: "https://stub.local")!,
            statusCode: stub?.status ?? 404,
            httpVersion: nil,
            headerFields: headerFields
        )!
        client?.urlProtocol(self, didReceive: response, cacheStoragePolicy: .notAllowed)
        client?.urlProtocol(self, didLoad: stub?.body ?? Data("{}".utf8))
        client?.urlProtocolDidFinishLoading(self)
    }

    private static let deliveryQueue = DispatchQueue(label: "stub-delayed-delivery")

    override func stopLoading() {}

    /// URLSession hands POST bodies to protocols as a stream — drain it.
    private static func body(of request: URLRequest) -> Data? {
        if let body = request.httpBody { return body }
        guard let stream = request.httpBodyStream else { return nil }
        stream.open()
        defer { stream.close() }
        var data = Data()
        let bufferSize = 4096
        let buffer = UnsafeMutablePointer<UInt8>.allocate(capacity: bufferSize)
        defer { buffer.deallocate() }
        while stream.hasBytesAvailable {
            let read = stream.read(buffer, maxLength: bufferSize)
            if read <= 0 { break }
            data.append(buffer, count: read)
        }
        return data
    }
}

/// Moves a non-Sendable value across a dispatch hop (delayed stub delivery).
private struct UncheckedSendableBox<T>: @unchecked Sendable {
    let value: T
}

// MARK: - Test harness

/// In-memory SwiftData store + stubbed API + isolated mode/connectivity/sync
/// stack. `autoDrain` is disabled so tests control queue draining explicitly.
@MainActor
struct RepositoryHarness {
    let container: ModelContainer
    let context: ModelContext
    let api: BissbilanzAPI
    let appMode: AppModeManager
    let connectivity: ConnectivityMonitor
    let syncManager: SyncManager
    let defaults: UserDefaults
    let baseURL: String
    /// What the app keeps in Application Support, in a folder of its own.
    let deviceRoot: URL

    init(mode: AppMode? = .synced, online: Bool = true, photoFiles: WaitingPhotoFiles = .device) throws {
        deviceRoot = FileManager.default.temporaryDirectory
            .appendingPathComponent("device-\(UUID().uuidString)", isDirectory: true)
        baseURL = "https://stub-\(UUID().uuidString.lowercased()).local"
        container = try LocalStore.makeContainer(inMemory: true)
        context = container.mainContext
        let configuration = URLSessionConfiguration.ephemeral
        configuration.protocolClasses = [StubURLProtocol.self]
        api = BissbilanzAPI(
            baseURL: baseURL,
            authManager: AuthManager(baseURL: baseURL),
            session: URLSession(configuration: configuration)
        )
        defaults = UserDefaults(suiteName: "test-\(UUID().uuidString)")!
        appMode = AppModeManager(defaults: defaults)
        if let mode {
            appMode.setMode(mode)
        }
        connectivity = ConnectivityMonitor()
        connectivity.isOnline = online
        syncManager = SyncManager(
            context: context, api: api, appMode: appMode, connectivity: connectivity, photoFiles: photoFiles
        )
        syncManager.autoDrain = false
    }

    // MARK: Stubbing

    func stub(
        _ method: String, _ path: String,
        status: Int = 200, json: String = "{}",
        headers: [String: String] = [:],
        delayMs: Int = 0
    ) {
        StubURLProtocol.stub(method, "\(baseURL)\(path)", status: status, json: json, headers: headers, delayMs: delayMs)
    }

    func stubError(_ method: String, _ path: String, code: URLError.Code) {
        StubURLProtocol.stubError(method, "\(baseURL)\(path)", code: code)
    }

    func stubSequence(
        _ method: String, _ path: String,
        _ responses: [(status: Int, json: String, headers: [String: String])]
    ) {
        StubURLProtocol.stubSequence(method, "\(baseURL)\(path)", responses)
    }

    var recordedRequests: [String] {
        StubURLProtocol.recordedRequests(baseURL: baseURL)
    }

    func recordedBodies(_ method: String, _ path: String) -> [Data] {
        StubURLProtocol.recordedBodies(method, "\(baseURL)\(path)")
    }

    func recordedQueries(_ method: String, _ path: String) -> [String] {
        StubURLProtocol.recordedQueries(method, "\(baseURL)\(path)")
    }

    func recordedHeaders(_ method: String, _ path: String) -> [[String: String]] {
        StubURLProtocol.recordedHeaders(method, "\(baseURL)\(path)")
    }

    // MARK: Repositories

    var entryRepository: EntryRepository {
        EntryRepository(context: context, api: api, appMode: appMode, syncManager: syncManager)
    }

    var foodRepository: FoodRepository {
        FoodRepository(context: context, api: api, appMode: appMode, syncManager: syncManager, defaults: defaults)
    }

    var mealPlanRepository: MealPlanRepository {
        MealPlanRepository(context: context, api: api, appMode: appMode, syncManager: syncManager)
    }

    var shoppingRepository: ShoppingRepository {
        ShoppingRepository(context: context, api: api, appMode: appMode, syncManager: syncManager)
    }

    var recipeRepository: RecipeRepository {
        RecipeRepository(context: context, api: api, appMode: appMode, syncManager: syncManager)
    }

    var weightRepository: WeightRepository {
        WeightRepository(context: context, api: api, appMode: appMode, syncManager: syncManager)
    }

    var sleepRepository: SleepRepository {
        SleepRepository(context: context, api: api, appMode: appMode, syncManager: syncManager)
    }

    var trainingRepository: TrainingRepository {
        TrainingRepository(
            context: context, api: api, appMode: appMode, syncManager: syncManager,
            weightRepository: weightRepository, defaults: defaults
        )
    }

    var supplementRepository: SupplementRepository {
        SupplementRepository(context: context, api: api, appMode: appMode, syncManager: syncManager)
    }

    var reminderRepository: ReminderRepository {
        ReminderRepository(context: context, api: api, appMode: appMode, syncManager: syncManager)
    }

    var goalsRepository: GoalsRepository {
        GoalsRepository(context: context, api: api, appMode: appMode, syncManager: syncManager)
    }

    /// A running outbox over this harness's folder, as the app has after its
    /// start. A second one finds what the first left there.
    func makeOutbox(now: @escaping () -> Date = { Date() }) -> Outbox {
        let outbox = Outbox(
            api: api,
            appMode: appMode,
            connectivity: connectivity,
            disk: OutboxDisk(root: deviceRoot.appendingPathComponent("Outbox")),
            legacyRoot: deviceRoot.appendingPathComponent("AiTaskUploads"),
            now: now
        )
        outbox.start()
        return outbox
    }

    var snapshots: SnapshotStore {
        SnapshotStore(root: deviceRoot.appendingPathComponent("Snapshots"))
    }

    var aiTaskStore: AiTaskStore {
        makeAiTaskStore(outbox: makeOutbox())
    }

    func makeAiTaskStore(outbox: Outbox) -> AiTaskStore {
        AiTaskStore(api: api, appMode: appMode, outbox: outbox, snapshots: snapshots, defaults: defaults)
    }

    func makeChatStore(outbox: Outbox) -> ChatStore {
        ChatStore(
            api: api,
            appMode: appMode,
            preferences: preferencesRepository,
            outbox: outbox,
            snapshots: snapshots,
            defaults: defaults
        )
    }

    /// Waits up to `seconds` for `condition`.
    func waitUntil(seconds: Double = 3, _ condition: () -> Bool) async {
        for _ in 0 ..< Int(seconds * 100) where !condition() {
            try? await Task.sleep(for: .milliseconds(10))
        }
    }

    var preferencesRepository: PreferencesRepository {
        PreferencesRepository(
            context: context, api: api, appMode: appMode, syncManager: syncManager, defaults: defaults
        )
    }

    var migrator: LocalDataMigrator {
        LocalDataMigrator(context: context, api: api, appMode: appMode, syncManager: syncManager, defaults: defaults)
    }

    // MARK: Model factories

    func entry(
        id: String,
        date: String,
        mealType: String = "lunch",
        foodId: String? = nil,
        recipeId: String? = nil,
        eatenAt: String? = nil
    ) throws -> Entry {
        var dict: [String: Any] = [
            "id": id,
            "mealType": mealType,
            "servings": 1,
            "foodName": "Seed \(id)",
            "calories": 100,
            "date": date,
        ]
        if let foodId { dict["foodId"] = foodId }
        if let recipeId { dict["recipeId"] = recipeId }
        if let eatenAt { dict["eatenAt"] = eatenAt }
        return try JSONPatch.decode(Entry.self, from: dict)
    }

    func food(id: String, name: String, isFavorite: Bool = false, barcode: String? = nil) throws -> Food {
        var dict: [String: Any] = [
            "id": id,
            "userId": "u1",
            "name": name,
            "servingSize": 100,
            "servingUnit": "g",
            "calories": 100,
            "protein": 10,
            "carbs": 20,
            "fat": 5,
            "fiber": 3,
            "isFavorite": isFavorite,
        ]
        if let barcode { dict["barcode"] = barcode }
        return try JSONPatch.decode(Food.self, from: dict)
    }

    func recipe(id: String, name: String, isFavorite: Bool = false, ingredientFoodId: String? = nil) throws -> Recipe {
        var dict: [String: Any] = [
            "id": id,
            "userId": "u1",
            "name": name,
            "totalServings": 2,
            "isFavorite": isFavorite,
        ]
        if let ingredientFoodId {
            dict["ingredients"] = [[
                "recipeId": id,
                "foodId": ingredientFoodId,
                "quantity": 100,
                "servingUnit": "g",
                "sortOrder": 0,
            ]]
        }
        return try JSONPatch.decode(Recipe.self, from: dict)
    }

    func weight(id: String, date: String, kg: Double) throws -> WeightEntry {
        try JSONPatch.decode(WeightEntry.self, from: [
            "id": id,
            "userId": "u1",
            "weightKg": kg,
            "entryDate": date,
        ])
    }

    func sleepEntry(id: String, date: String, durationMinutes: Int = 450, quality: Int = 7) throws -> SleepEntry {
        try JSONPatch.decode(SleepEntry.self, from: [
            "id": id,
            "userId": "u1",
            "entryDate": date,
            "durationMinutes": durationMinutes,
            "quality": quality,
        ])
    }

    func reminder(
        id: String,
        kind: ReminderKind = .weight,
        mealType: String? = nil,
        time: String = "08:00",
        weekdays: [Int] = Array(0 ... 6),
        enabled: Bool = true
    ) throws -> Reminder {
        var dict: [String: Any] = [
            "id": id,
            "userId": "u1",
            "kind": kind.rawValue,
            "time": time,
            "weekdays": weekdays,
            "enabled": enabled,
        ]
        if let mealType {
            dict["mealType"] = mealType
        }
        return try JSONPatch.decode(Reminder.self, from: dict)
    }

    func supplement(id: String, name: String, sortOrder: Int = 0) throws -> Supplement {
        try JSONPatch.decode(Supplement.self, from: [
            "id": id,
            "userId": "u1",
            "name": name,
            "scheduleType": "daily",
            "isActive": true,
            "sortOrder": sortOrder,
            "ingredients": [],
        ])
    }
}
