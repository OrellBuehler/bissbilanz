@testable import Bissbilanz
import Foundation
import SwiftData
import Testing

@MainActor
struct LocalSchemaTests {
    @Test("Every version lists every persisted model, including the sync queue")
    func versionedSchemaCoversAllModels() {
        // The meal plan and shopping documents came with V6, the training documents with V7.
        let before = LocalStore.dataModels.count - 2
        #expect(LocalSchemaV1.models.count == before + 1)
        #expect(LocalSchemaV2.models.count == before + 1)
        #expect(LocalSchemaV3.models.count == before + 2)
        #expect(LocalSchemaV4.models.count == before + 2)
        #expect(LocalSchemaV5.models.count == before + 2)
        #expect(LocalSchemaV6.models.count == before + 3)
        #expect(LocalSchemaV7.models.count == LocalStore.dataModels.count + 2)
        #expect(LocalMigrationPlan.schemas.count == 7)
        #expect(LocalMigrationPlan.stages.count == 6)
    }

    @Test("A store written before the meal plan migrates with its rows intact")
    func storesWithoutPlanDocumentsUpgrade() throws {
        let directory = FileManager.default.temporaryDirectory
            .appendingPathComponent("LocalSchemaTests-\(UUID().uuidString)", isDirectory: true)
        try FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true)
        defer { try? FileManager.default.removeItem(at: directory) }
        let url = directory.appendingPathComponent("Bissbilanz.store")

        let legacySchema = Schema(versionedSchema: LocalSchemaV5.self)
        do {
            let legacy = try ModelContainer(
                for: legacySchema,
                configurations: [ModelConfiguration(schema: legacySchema, url: url, cloudKitDatabase: .none)]
            )
            legacy.mainContext.insert(LocalGoals(goals: .defaults))
            try legacy.mainContext.save()
        }

        let schema = LocalStore.schema
        let container = try ModelContainer(
            for: schema,
            migrationPlan: LocalMigrationPlan.self,
            configurations: [ModelConfiguration(schema: schema, url: url, cloudKitDatabase: .none)]
        )
        #expect(try container.mainContext.fetchCount(FetchDescriptor<LocalGoals>()) == 1)
        #expect(try container.mainContext.fetchCount(FetchDescriptor<LocalPlanDocument>()) == 0)
    }

    @Test("A store written by v1.52.0 migrates to the current schema with its rows intact")
    func existingStoreOpensUnderPlan() throws {
        let directory = FileManager.default.temporaryDirectory
            .appendingPathComponent("LocalSchemaTests-\(UUID().uuidString)", isDirectory: true)
        try FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true)
        defer { try? FileManager.default.removeItem(at: directory) }
        let url = directory.appendingPathComponent("Bissbilanz.store")

        // Written the way v1.52.0 did: no plan, and a sync queue without the parking columns.
        let legacySchema = Schema(versionedSchema: LocalSchemaV1.self)
        do {
            let legacy = try ModelContainer(
                for: legacySchema,
                configurations: [ModelConfiguration(schema: legacySchema, url: url, cloudKitDatabase: .none)]
            )
            legacy.mainContext.insert(LocalGoals(goals: .defaults))
            legacy.mainContext.insert(LocalSchemaV1.PendingSyncOperation())
            try legacy.mainContext.save()
        }

        let schema = LocalStore.schema
        let container = try ModelContainer(
            for: schema,
            migrationPlan: LocalMigrationPlan.self,
            configurations: [ModelConfiguration(schema: schema, url: url, cloudKitDatabase: .none)]
        )
        #expect(try container.mainContext.fetchCount(FetchDescriptor<LocalGoals>()) == 1)
        let queue = try container.mainContext.fetch(FetchDescriptor<PendingSyncOperation>())
        #expect(queue.count == 1)
        #expect(queue.first?.failedAt == nil)
        #expect(try container.mainContext.fetchCount(FetchDescriptor<BulkUploadJob>()) == 0)
    }

    @Test("A queued row written before creates kept their first body migrates without one")
    func queuedRowsSurviveSentPayloadColumn() throws {
        let directory = FileManager.default.temporaryDirectory
            .appendingPathComponent("LocalSchemaTests-\(UUID().uuidString)", isDirectory: true)
        try FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true)
        defer { try? FileManager.default.removeItem(at: directory) }
        let url = directory.appendingPathComponent("Bissbilanz.store")

        let legacySchema = Schema(versionedSchema: LocalSchemaV4.self)
        do {
            let legacy = try ModelContainer(
                for: legacySchema,
                configurations: [ModelConfiguration(schema: legacySchema, url: url, cloudKitDatabase: .none)]
            )
            let row = LocalSchemaV2.PendingSyncOperation()
            row.type = "create_food"
            row.failureReason = "HTTP 422"
            legacy.mainContext.insert(row)
            try legacy.mainContext.save()
        }

        let schema = LocalStore.schema
        let container = try ModelContainer(
            for: schema,
            migrationPlan: LocalMigrationPlan.self,
            configurations: [ModelConfiguration(schema: schema, url: url, cloudKitDatabase: .none)]
        )
        let queue = try container.mainContext.fetch(FetchDescriptor<PendingSyncOperation>())
        #expect(queue.count == 1)
        #expect(queue.first?.type == "create_food")
        #expect(queue.first?.failureReason == "HTTP 422")
        #expect(queue.first?.sentPayload == nil)
    }

    @Test("A store written before recipes carried labels migrates with its recipes intact and unlabeled")
    func recipeRowsSurviveLabelsColumn() throws {
        let directory = FileManager.default.temporaryDirectory
            .appendingPathComponent("LocalSchemaTests-\(UUID().uuidString)", isDirectory: true)
        try FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true)
        defer { try? FileManager.default.removeItem(at: directory) }
        let url = directory.appendingPathComponent("Bissbilanz.store")

        let legacySchema = Schema(versionedSchema: LocalSchemaV3.self)
        do {
            let legacy = try ModelContainer(
                for: legacySchema,
                configurations: [ModelConfiguration(schema: legacySchema, url: url, cloudKitDatabase: .none)]
            )
            let recipe = LegacyLocalModels.LocalRecipe()
            recipe.id = "r-1"
            recipe.name = "Tomato Soup"
            legacy.mainContext.insert(recipe)
            try legacy.mainContext.save()
        }

        let schema = LocalStore.schema
        let container = try ModelContainer(
            for: schema,
            migrationPlan: LocalMigrationPlan.self,
            configurations: [ModelConfiguration(schema: schema, url: url, cloudKitDatabase: .none)]
        )
        let rows = try container.mainContext.fetch(FetchDescriptor<LocalRecipe>())
        #expect(rows.count == 1)
        #expect(rows.first?.name == "Tomato Soup")
        #expect(rows.first?.labels == [])
    }

    @Test("Version hashes are cut to four bytes of hex")
    func shortHashesTruncate() {
        let hashes = LocalStore.shortHashes([
            "LocalFood": Data([0xDE, 0xAD, 0xBE, 0xEF, 0x01, 0x02]),
            "LocalGoals": Data([0x0A, 0x0B]),
        ])
        #expect(hashes == ["LocalFood": "deadbeef", "LocalGoals": "0a0b"])
    }

    @Test("An on-disk store reports its entity version hashes")
    func onDiskStoreDiagnosticsReadsHashes() throws {
        let directory = FileManager.default.temporaryDirectory
            .appendingPathComponent("LocalSchemaTests-\(UUID().uuidString)", isDirectory: true)
        try FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true)
        defer { try? FileManager.default.removeItem(at: directory) }
        let url = directory.appendingPathComponent("Bissbilanz.store")

        let legacySchema = Schema(versionedSchema: LocalSchemaV1.self)
        do {
            let legacy = try ModelContainer(
                for: legacySchema,
                configurations: [ModelConfiguration(schema: legacySchema, url: url, cloudKitDatabase: .none)]
            )
            legacy.mainContext.insert(LocalGoals(goals: .defaults))
            try legacy.mainContext.save()
        }

        let diagnostics = LocalStore.onDiskStoreDiagnostics(at: url)

        let hashes = try #require(diagnostics["store_model_hashes"] as? [String: String])
        #expect(!hashes.isEmpty)
        #expect(hashes.values.allSatisfy { $0.count == 8 })
        #expect(diagnostics["store_metadata_error"] == nil)
    }

    @Test("A store that cannot be read is described instead of thrown")
    func onDiskStoreDiagnosticsNeverThrows() throws {
        let missing = FileManager.default.temporaryDirectory
            .appendingPathComponent("LocalSchemaTests-\(UUID().uuidString)", isDirectory: true)
            .appendingPathComponent("Bissbilanz.store")
        #expect(LocalStore.onDiskStoreDiagnostics(at: nil)["store_metadata_error"] as? String == "no store file")
        #expect(LocalStore.onDiskStoreDiagnostics(at: missing)["store_metadata_error"] as? String == "no store file")

        let directory = FileManager.default.temporaryDirectory
            .appendingPathComponent("LocalSchemaTests-\(UUID().uuidString)", isDirectory: true)
        try FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true)
        defer { try? FileManager.default.removeItem(at: directory) }
        let garbage = directory.appendingPathComponent("Bissbilanz.store")
        try Data("not a sqlite file".utf8).write(to: garbage)

        let diagnostics = LocalStore.onDiskStoreDiagnostics(at: garbage)

        #expect(diagnostics["store_model_hashes"] == nil)
        #expect(diagnostics["store_metadata_error"] is String)
    }

    @Test("A store written before the training documents opens with its rows and queue intact and takes a workout")
    func storesWithoutTrainingUpgrade() throws {
        let directory = FileManager.default.temporaryDirectory
            .appendingPathComponent("LocalSchemaTests-\(UUID().uuidString)", isDirectory: true)
        try FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true)
        defer { try? FileManager.default.removeItem(at: directory) }
        let url = directory.appendingPathComponent("Bissbilanz.store")

        let legacySchema = Schema(versionedSchema: LocalSchemaV6.self)
        do {
            let legacy = try ModelContainer(
                for: legacySchema,
                configurations: [ModelConfiguration(schema: legacySchema, url: url, cloudKitDatabase: .none)]
            )
            legacy.mainContext.insert(LocalGoals(goals: .defaults))
            legacy.mainContext.insert(PendingSyncOperation(seq: 1, operation: .deleteFood(id: "f1", force: false)))
            try legacy.mainContext.save()
        }

        let schema = LocalStore.schema
        let container = try ModelContainer(
            for: schema,
            migrationPlan: LocalMigrationPlan.self,
            configurations: [ModelConfiguration(schema: schema, url: url, cloudKitDatabase: .none)]
        )
        let context = container.mainContext
        #expect(try context.fetchCount(FetchDescriptor<LocalGoals>()) == 1)
        #expect(try context.fetch(FetchDescriptor<PendingSyncOperation>()).map(\.affectedId) == ["f1"])
        #expect(TrainingStore.rows(.session, in: context).isEmpty)

        TrainingStore.upsert(TrainingSamples.session(id: "w1"), in: context)
        try context.save()
        #expect(TrainingStore.row(.session, id: "w1", in: context)?.toSession() == TrainingSamples.session(id: "w1"))
    }
}
