import Foundation
import Observation
import SwiftData

/// Local-first repository for user preferences (singleton row). Updates merge
/// the partial `PreferencesUpdate` onto the cached value locally and queue
/// the patch via the sync manager, mirroring the Android repository.
@MainActor
@Observable
final class PreferencesRepository {
    private let context: ModelContext
    private let api: BissbilanzAPI
    private let appMode: AppModeManager
    private let syncManager: SyncManager
    private let defaults: UserDefaults

    /// Whether the server would run Claude for this user, from the last GET
    /// (PATCH responses omit it). Persisted so it survives a relaunch while
    /// offline; nil means unknown, which every caller treats as unavailable.
    private(set) var claudeCapability: ClaudeCapability?

    /// Whether the training screens are on, for the tab bar and the lists of screens.
    private(set) var isTrainingEnabled = false

    /// The account was seen without access to the assistant (see `AiUnlock`).
    private(set) var aiUnlockPending = false

    nonisolated static let claudeCapabilityKey = "claudeCapability"
    nonisolated static let aiUnlockPendingKey = "aiUnlockPending"

    init(
        context: ModelContext,
        api: BissbilanzAPI,
        appMode: AppModeManager,
        syncManager: SyncManager,
        defaults: UserDefaults = .standard
    ) {
        self.context = context
        self.api = api
        self.appMode = appMode
        self.syncManager = syncManager
        self.defaults = defaults
        let capability = Self.decodeCapability(defaults.data(forKey: Self.claudeCapabilityKey))
        claudeCapability = capability
        // The capability an older build stored counts too: the update that
        // brings the note may arrive after the assistant was enabled.
        aiUnlockPending = AiUnlock.resolve(
            pending: defaults.bool(forKey: Self.aiUnlockPendingKey), capability: capability?.chat
        ).pending
        if aiUnlockPending {
            defaults.set(true, forKey: Self.aiUnlockPendingKey)
        }
        reloadTraining()
    }

    /// Reads the switch from the store again, after something else changed or removed the row.
    func reloadTraining() {
        isTrainingEnabled = preferences()?.trainingEnabled == true
    }

    /// Whether Today says that the assistant was enabled for this account.
    var aiUnlocked: Bool {
        AiUnlock.resolve(pending: aiUnlockPending, capability: claudeCapability?.chat).visible
    }

    /// The note was put away, or the chat opened with access.
    func settleAiUnlock() {
        keepAiUnlockPending(false)
    }

    private func keepAiUnlockPending(_ pending: Bool) {
        guard aiUnlockPending != pending else { return }
        aiUnlockPending = pending
        defaults.set(pending, forKey: Self.aiUnlockPendingKey)
    }

    nonisolated static func encodeCapability(_ capability: ClaudeCapability?) -> Data? {
        guard let capability else { return nil }
        return try? JSONEncoder().encode(capability)
    }

    nonisolated static func decodeCapability(_ data: Data?) -> ClaudeCapability? {
        guard let data else { return nil }
        return try? JSONDecoder().decode(ClaudeCapability.self, from: data)
    }

    func clearClaudeCapability() {
        storeCapability(nil)
        keepAiUnlockPending(false)
    }

    /// The chat half of the capability, as a conversation read, a finished
    /// run or a refused send reports it. Without a stored capability the AI
    /// task half stays unavailable, which is what unknown means to its callers.
    func updateChatCapability(_ chat: ChatCapability) {
        var capability = claudeCapability ?? ClaudeCapability(available: false)
        guard capability.chat != chat else { return }
        capability.chat = chat
        storeCapability(capability)
    }

    private func storeCapability(_ capability: ClaudeCapability?) {
        claudeCapability = capability
        keepAiUnlockPending(AiUnlock.resolve(pending: aiUnlockPending, capability: capability?.chat).pending)
        if let data = Self.encodeCapability(capability) {
            defaults.set(data, forKey: Self.claudeCapabilityKey)
        } else {
            defaults.removeObject(forKey: Self.claudeCapabilityKey)
        }
    }

    func preferences() -> Preferences? {
        fetchRow()?.toPreferences()
    }

    func refresh() async throws {
        guard !appMode.isLocal else { return }
        let response = try await api.getPreferencesResponse()
        storeCapability(response.claude)
        // Edits still waiting to upload are newer than the server's copy: they
        // are replayed on top of it, so a pending edit of one setting does not
        // hold back the server's others.
        let merged = syncManager.pendingPreferenceUpdates().reduce(response.preferences) { current, update in
            Self.applying(update, to: current)
        }
        upsert(merged)
        save()
    }

    /// Reports the device's IANA timezone to the server so server-side analytics/MCP
    /// bucket days/hours in the user's local tz. Only updates when it differs from the
    /// stored value (loop guard); compares against the authoritative server value.
    func reportTimeZone(_ deviceTimeZone: String) async throws {
        guard !appMode.isLocal else { return }
        let current = try await api.getPreferences()
        guard current.timeZone != deviceTimeZone else { return }
        _ = try await update(PreferencesUpdate(timeZone: deviceTimeZone))
    }

    @discardableResult
    func update(_ update: PreferencesUpdate) async throws -> Preferences {
        let patch = Self.patch(of: update)
        let merged = Self.merged(preferences() ?? .defaults, patch: patch, update: update)
        upsert(merged)
        save(refreshingWidgets: Self.affectsWidgets(patch))
        syncManager.enqueue(.updatePreferences(body: update))
        return merged
    }

    private static func applying(_ update: PreferencesUpdate, to current: Preferences) -> Preferences {
        merged(current, patch: patch(of: update), update: update)
    }

    private static func patch(of update: PreferencesUpdate) -> [String: Any] {
        var patch = (try? JSONPatch.dictionary(of: update)) ?? [:]
        // The server fans the legacy toggle out to the three split ones; do the
        // same for the local copy so an older caller still takes effect.
        if let legacy = patch["showDayPropertiesWidget"],
           patch["showWaterWidget"] == nil, patch["showActivityWidget"] == nil, patch["showNotesWidget"] == nil {
            patch["showWaterWidget"] = legacy
            patch["showActivityWidget"] = legacy
            patch["showNotesWidget"] = legacy
        }
        return patch
    }

    private static func merged(
        _ current: Preferences,
        patch: [String: Any],
        update: PreferencesUpdate
    ) -> Preferences {
        var merged = (try? JSONPatch.merged(Preferences.self, base: current, patch: patch)) ?? current
        if let processor = update.aiTaskProcessor {
            merged.aiTaskProcessorKind = processor
            merged.aiTaskProcessor = Preferences.legacyAiTaskProcessor(forKind: processor)
        }
        merged.showDayPropertiesWidget = merged.showWaterWidget || merged.showActivityWidget || merged.showNotesWidget
        return merged
    }

    /// Today's big number and question, the nutrient reference values, the workout
    /// settings and what the chat may do are the app's alone: the widgets and the watch keep
    /// showing calories left, so a patch of only those keys leaves them be.
    nonisolated static func affectsWidgets(_ patch: [String: Any]) -> Bool {
        patch.keys.contains { !appOnlyKeys.contains($0) }
    }

    private nonisolated static let appOnlyKeys: Set<String> = [
        "todayHeroFigure", "showRatingPromptWidget", "nutrientReferenceSet", "customNutrientReferences",
        "trainingEnabled", "showTrainingWidget", "effortPrompt", "effortScale", "hiddenMuscles", "trainingNotes",
        "chatAutoApproveAll", "chatAutoApproveDiaryDeletes", "chatAutoApproveLibraryDeletes",
        "chatAutoApproveLibraryChanges", "chatAutoApproveBulkChanges", "chatAutoApprovePreferences",
    ]

    // MARK: - Store helpers

    private func fetchRow() -> LocalPreferences? {
        let singletonId = LocalPreferences.singletonId
        var descriptor = FetchDescriptor<LocalPreferences>(predicate: #Predicate { $0.id == singletonId })
        descriptor.fetchLimit = 1
        return (try? context.fetch(descriptor))?.first
    }

    private func upsert(_ preferences: Preferences) {
        if let row = fetchRow() {
            row.update(from: preferences)
        } else {
            context.insert(LocalPreferences(preferences: preferences))
        }
        isTrainingEnabled = preferences.trainingEnabled == true
    }

    private func save(refreshingWidgets: Bool = true) {
        context.saveReportingFailure("PreferencesRepository.save")
        // A preferences change can affect the widget snapshot directly (e.g.
        // `activityGoalAdjustment`/`activityCreditPercent` change the goal a
        // ring is drawn against), so refresh it like the other repositories do.
        guard refreshingWidgets else { return }
        WidgetSnapshotWriter.scheduleUpdate(context: context)
    }
}
