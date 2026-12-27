import Foundation
import SwiftData

/// The local store's schema, versioned so a model change ships an explicit
/// migration stage instead of relying on SwiftData inferring one.
///
/// A version's models are matched to a store by their hash, so a version has to be
/// the models exactly as an older build defined them, not the live classes. Only
/// `PendingSyncOperation` and `LocalRecipe` have changed since versioning was
/// introduced (v1.52.0 and earlier stores predate it), so V1 and V2 nest frozen copies
/// of the first, `LegacyLocalModels` freezes the second, and the live classes are reused
/// for the rest, which are identical in every version. The next change to an existing
/// model freezes its old shape in a new nested type the same way, and adds a
/// `LocalSchemaV8` and a `MigrationStage`. `LocalStore.dataModels` belongs to the newest
/// version only: a new model goes there, and the older versions keep their own lists.
enum LocalSchemaV1: VersionedSchema {
    static var versionIdentifier: Schema.Version {
        Schema.Version(1, 0, 0)
    }

    static var models: [any PersistentModel.Type] {
        LegacyLocalModels.dataModels + [PendingSyncOperation.self]
    }

    /// `PendingSyncOperation` as v1.52.0 shipped it, before rows could be parked.
    @Model
    final class PendingSyncOperation {
        var id: UUID = UUID()
        var seq: Int = 0
        var createdAt: Date = Date()
        var type: String = ""
        var payload: Data = Data()
        var affectedTable: String?
        var affectedId: String?
        var retryCount: Int = 0
        var idempotencyKey: String = UUID().uuidString
        var clientEditedAt: String = DateFormatting.isoDateTimeString(from: Date())
        var nextAttemptAt: Date = Date.distantPast

        init() {}
    }
}

/// V1 plus `failedAt` and `failureReason` on the sync queue.
enum LocalSchemaV2: VersionedSchema {
    static var versionIdentifier: Schema.Version {
        Schema.Version(2, 0, 0)
    }

    static var models: [any PersistentModel.Type] {
        LegacyLocalModels.dataModels + [PendingSyncOperation.self]
    }

    /// `PendingSyncOperation` from V2 to V4, before a create kept the body its first
    /// attempt sent.
    @Model
    final class PendingSyncOperation {
        var id: UUID = UUID()
        var seq: Int = 0
        var createdAt: Date = Date()
        var type: String = ""
        var payload: Data = Data()
        var affectedTable: String?
        var affectedId: String?
        var retryCount: Int = 0
        var idempotencyKey: String = UUID().uuidString
        var clientEditedAt: String = DateFormatting.isoDateTimeString(from: Date())
        var nextAttemptAt: Date = Date.distantPast
        var failedAt: Date?
        var failureReason: String?

        init() {}
    }
}

/// V2 plus the bulk upload jobs of a big package import. A new model is all that changed,
/// so the step from V2 is lightweight.
enum LocalSchemaV3: VersionedSchema {
    static var versionIdentifier: Schema.Version {
        Schema.Version(3, 0, 0)
    }

    static var models: [any PersistentModel.Type] {
        LocalSchemaV2.models + [BulkUploadJob.self]
    }
}

/// V3 plus `LocalRecipe.labels`, so recipes are searched and swept for missing labels like
/// foods. An attribute with a default is all that changed, so the step from V3 is
/// lightweight.
enum LocalSchemaV4: VersionedSchema {
    static var versionIdentifier: Schema.Version {
        Schema.Version(4, 0, 0)
    }

    static var dataModels: [any PersistentModel.Type] {
        [
            LocalEntry.self,
            LocalFood.self,
            LocalRecipe.self,
            LocalWeightEntry.self,
            LocalSleepEntry.self,
            LocalSupplement.self,
            LocalSupplementLog.self,
            LocalReminder.self,
            LocalGoals.self,
            LocalPreferences.self,
            LocalDayProperties.self,
        ]
    }

    static var models: [any PersistentModel.Type] {
        dataModels + [LocalSchemaV2.PendingSyncOperation.self, BulkUploadJob.self]
    }
}

/// V4 plus `PendingSyncOperation.sentPayload`. An optional attribute is
/// all that changed, so the step from V4 is lightweight.
enum LocalSchemaV5: VersionedSchema {
    static var versionIdentifier: Schema.Version {
        Schema.Version(5, 0, 0)
    }

    static var models: [any PersistentModel.Type] {
        LocalSchemaV4.dataModels + [PendingSyncOperation.self, BulkUploadJob.self]
    }
}

/// V5 plus the documents of the meal plan and shopping list. A new model is all that
/// changed, so the step from V5 is lightweight.
enum LocalSchemaV6: VersionedSchema {
    static var versionIdentifier: Schema.Version {
        Schema.Version(6, 0, 0)
    }

    static var models: [any PersistentModel.Type] {
        LocalSchemaV4.dataModels + [LocalPlanDocument.self, PendingSyncOperation.self, BulkUploadJob.self]
    }
}

/// The current models: V6 plus the workouts and own exercises. A new model is all that
/// changed, so the step from V6 is lightweight.
enum LocalSchemaV7: VersionedSchema {
    static var versionIdentifier: Schema.Version {
        Schema.Version(7, 0, 0)
    }

    static var models: [any PersistentModel.Type] {
        LocalStore.dataModels + [PendingSyncOperation.self, BulkUploadJob.self]
    }
}

/// The models whose shape changed after versioning was introduced, frozen as the older
/// versions had them: `LocalRecipe` before it gained `labels`.
enum LegacyLocalModels {
    static var dataModels: [any PersistentModel.Type] {
        [
            LocalEntry.self,
            LocalFood.self,
            LegacyLocalModels.LocalRecipe.self,
            LocalWeightEntry.self,
            LocalSleepEntry.self,
            LocalSupplement.self,
            LocalSupplementLog.self,
            LocalReminder.self,
            LocalGoals.self,
            LocalPreferences.self,
            LocalDayProperties.self,
        ]
    }

    @Model
    final class LocalRecipe {
        var id: String = ""
        var name: String = ""
        var totalServings: Double = 0
        var isFavorite: Bool = false
        var calories: Double = 0
        var protein: Double = 0
        var carbs: Double = 0
        var fat: Double = 0
        var fiber: Double = 0
        var jsonData: Data = Data()

        init() {}
    }
}

enum LocalMigrationPlan: SchemaMigrationPlan {
    static var schemas: [any VersionedSchema.Type] {
        [
            LocalSchemaV1.self, LocalSchemaV2.self, LocalSchemaV3.self, LocalSchemaV4.self, LocalSchemaV5.self,
            LocalSchemaV6.self, LocalSchemaV7.self,
        ]
    }

    static var stages: [MigrationStage] {
        [
            .lightweight(fromVersion: LocalSchemaV1.self, toVersion: LocalSchemaV2.self),
            .lightweight(fromVersion: LocalSchemaV2.self, toVersion: LocalSchemaV3.self),
            .lightweight(fromVersion: LocalSchemaV3.self, toVersion: LocalSchemaV4.self),
            .lightweight(fromVersion: LocalSchemaV4.self, toVersion: LocalSchemaV5.self),
            .lightweight(fromVersion: LocalSchemaV5.self, toVersion: LocalSchemaV6.self),
            .lightweight(fromVersion: LocalSchemaV6.self, toVersion: LocalSchemaV7.self),
        ]
    }
}
