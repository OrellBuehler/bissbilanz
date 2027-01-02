import Foundation
import Observation
import SwiftData

/// Local-first repository for weight entries. Reads come from SwiftData
/// (sorted by entry date, newest first); `refresh()` upserts the server list
/// by id and drops rows deleted elsewhere. Writes are SwiftData-first with
/// the upload queued via the sync manager. Server-computed weight stats stay
/// on the direct API in the views (hidden in Local mode).
@MainActor
@Observable
final class WeightRepository {
    private let context: ModelContext
    private let api: BissbilanzAPI
    private let appMode: AppModeManager
    private let syncManager: SyncManager
    /// Used only to cancel today's weight reminder on a log — nil in tests
    /// that don't need reminder behavior.
    private let reminderRepository: ReminderRepository?

    init(
        context: ModelContext, api: BissbilanzAPI, appMode: AppModeManager, syncManager: SyncManager,
        reminderRepository: ReminderRepository? = nil
    ) {
        self.context = context
        self.api = api
        self.appMode = appMode
        self.syncManager = syncManager
        self.reminderRepository = reminderRepository
    }

    // MARK: - Reads (local)

    func entries() -> [WeightEntry] {
        let descriptor = FetchDescriptor<LocalWeightEntry>(sortBy: [
            SortDescriptor(\.entryDate, order: .reverse),
        ])
        let rows = (try? context.fetch(descriptor)) ?? []
        return rows.compactMap { $0.toWeightEntry() }
    }

    /// One page of entries, newest first — backs the paginated history list.
    func entries(offset: Int, limit: Int) -> [WeightEntry] {
        var descriptor = FetchDescriptor<LocalWeightEntry>(sortBy: [
            SortDescriptor(\.entryDate, order: .reverse),
        ])
        descriptor.fetchOffset = offset
        descriptor.fetchLimit = limit
        let rows = (try? context.fetch(descriptor)) ?? []
        return rows.compactMap { $0.toWeightEntry() }
    }

    /// The entries from `date` ("yyyy-MM-dd") on, the window of a Health import.
    func entries(from date: String) -> [WeightEntry] {
        let descriptor = FetchDescriptor<LocalWeightEntry>(predicate: #Predicate { $0.entryDate >= date })
        let rows = (try? context.fetch(descriptor)) ?? []
        return rows.compactMap { $0.toWeightEntry() }
    }

    /// Just the logged days, read off the typed column: `entries()` would JSON-
    /// decode every stored row to answer that.
    func entryDates() -> Set<String> {
        let rows = (try? context.fetch(FetchDescriptor<LocalWeightEntry>())) ?? []
        return Set(rows.map(\.entryDate))
    }

    private func entry(on date: String) -> WeightEntry? {
        var descriptor = FetchDescriptor<LocalWeightEntry>(predicate: #Predicate { $0.entryDate == date })
        descriptor.fetchLimit = 1
        return (try? context.fetch(descriptor))?.first?.toWeightEntry()
    }

    func latest() -> WeightEntry? {
        var descriptor = FetchDescriptor<LocalWeightEntry>(sortBy: [
            SortDescriptor(\.entryDate, order: .reverse),
        ])
        descriptor.fetchLimit = 1
        return (try? context.fetch(descriptor))?.first?.toWeightEntry()
    }

    /// The newest entry up to and including the day `date`.
    func latest(upTo date: String) -> WeightEntry? {
        var descriptor = FetchDescriptor<LocalWeightEntry>(
            predicate: #Predicate { $0.entryDate <= date },
            sortBy: [SortDescriptor(\.entryDate, order: .reverse), SortDescriptor(\.loggedAt, order: .reverse)]
        )
        descriptor.fetchLimit = 1
        return (try? context.fetch(descriptor))?.first?.toWeightEntry()
    }

    /// The entry whose day is nearest to `date` ("yyyy-MM-dd") in either
    /// direction, preferring the on-or-before side on a tie.
    func closest(to date: String) -> WeightEntry? {
        var afterDescriptor = FetchDescriptor<LocalWeightEntry>(
            predicate: #Predicate { $0.entryDate > date },
            sortBy: [SortDescriptor(\.entryDate, order: .forward)]
        )
        afterDescriptor.fetchLimit = 1
        let before = latest(upTo: date)
        let after = (try? context.fetch(afterDescriptor))?.first?.toWeightEntry()
        guard let before else { return after }
        guard let after else { return before }
        return DateFormatting.dayDistance(before.entryDate, date)
            <= DateFormatting.dayDistance(after.entryDate, date) ? before : after
    }

    // MARK: - Refresh (API → store)

    /// One bulk fetch of the stored rows, keyed by id, instead of decoding every
    /// row through `entries()` just to read its id and then running a
    /// `fetchRow(id:)` per server row on top. That was an N+1 fetch plus a
    /// decode and a re-encode for every historical entry, on the main actor,
    /// several times a minute while browsing days — `DashboardView.loadData`
    /// calls this on every day swipe, sheet dismissal and pull-to-refresh, and
    /// `BackgroundRefresher.pull` calls it again on every background run.
    func refresh() async throws {
        guard !appMode.isLocal else { return }
        let fetched = try await api.getWeightEntries()
        let serverIds = Set(fetched.map(\.id))
        // Rows with an un-uploaded queued write must survive the server
        // response: a refresh racing the sync-queue upload would otherwise
        // reapply the stale server copy over the user's edit (see
        // EntryRepository.refresh, PR #416).
        let pendingIds = syncManager.pendingAffectedIds(table: "weight")
        // Pull `jsonData` eagerly: the per-row change check below reads it, and
        // on a faulted row that read is a separate SQLite trip per entry.
        var rowsDescriptor = FetchDescriptor<LocalWeightEntry>()
        rowsDescriptor.propertiesToFetch = [\.id, \.jsonData]
        var rowsById = Dictionary(
            ((try? context.fetch(rowsDescriptor)) ?? []).map { ($0.id, $0) },
            uniquingKeysWith: { first, _ in first }
        )
        // Only the rows the response actually changed reach Spotlight: this
        // refresh runs on every pull-to-refresh and background pull, and
        // re-indexing the whole history each time would be pure churn.
        var changedIds = Set<String>()
        // Days whose weight was edited or deleted elsewhere, for Apple Health.
        var editedDays = Set<String>()
        for (id, row) in rowsById where !serverIds.contains(id) && !pendingIds.contains(id) {
            editedDays.insert(row.entryDate)
            context.delete(row)
            rowsById.removeValue(forKey: id)
            changedIds.insert(id)
        }
        for entry in fetched where !pendingIds.contains(entry.id) {
            if let row = rowsById[entry.id] {
                // Only dirty rows that actually changed, compared as entries
                // rather than bytes — see `SleepRepository.refresh`.
                let stored = row.toWeightEntry()
                if stored != entry {
                    if let stored {
                        editedDays.formUnion(Self.editedDays(from: stored, to: entry))
                    }
                    row.update(from: entry)
                    changedIds.insert(entry.id)
                }
            } else {
                let row = LocalWeightEntry(entry: entry)
                context.insert(row)
                rowsById[entry.id] = row
                changedIds.insert(entry.id)
            }
        }
        save(edited: editedDays)
        IntentDonations.weightChanged(changedIds)
    }

    // MARK: - Writes (local first + queued upload)

    @discardableResult
    func createEntry(_ create: WeightCreate) async throws -> WeightEntry {
        let temp = makeEntry(from: create, id: LocalStore.makeTempId())
        upsert(temp)
        save()
        syncManager.enqueue(.createWeight(body: create, localId: temp.id))
        IntentDonations.weightChanged([temp.id])
        // iOS runs no code before a local notification is delivered, so a
        // reminder for something already logged has to be cancelled here —
        // every log path funnels through this method, mirroring
        // `SupplementRepository.logSupplement`.
        if let reminderRepository {
            await ReminderScheduler.cancelToday(
                repository: reminderRepository, kind: .weight,
                on: DateFormatting.date(from: create.entryDate) ?? Date()
            )
        }
        return temp
    }

    /// A missing local row means the record is gone (deleted elsewhere, or
    /// never cached) — the failure is reported without also queueing an upload
    /// for it. Enqueuing first and throwing afterwards told the caller the edit
    /// had failed while it was already on its way to the server, so the next
    /// refresh brought back the change the UI had just reported as failed.
    @discardableResult
    func updateEntry(id: String, _ update: WeightUpdate) async throws -> WeightEntry {
        guard let row = fetchRow(id: id), let existing = row.toWeightEntry() else {
            throw APIError.notFound
        }
        let patch = (try? JSONPatch.dictionary(of: update)) ?? [:]
        let updated = (try? JSONPatch.merged(WeightEntry.self, base: existing, patch: patch)) ?? existing
        row.update(from: updated)
        save(edited: Self.editedDays(from: existing, to: updated))
        if LocalStore.isTempId(id) {
            coalesceQueuedCreate(tempId: id, update: update)
        } else {
            syncManager.enqueue(.updateWeight(id: id, body: update))
        }
        IntentDonations.weightChanged([id])
        return updated
    }

    func deleteEntry(id: String) async throws {
        let days: Set<String> = fetchRow(id: id).map { [$0.entryDate] } ?? []
        deleteRow(id: id)
        save(edited: days)
        if LocalStore.isTempId(id) {
            syncManager.removeQueued(table: "weight", affectedId: id)
        } else {
            syncManager.enqueue(.deleteWeight(id: id))
        }
        IntentDonations.weightChanged([id])
    }

    /// Rewrites the still-queued create for a temp-id weight entry so the
    /// eventual upload carries the edited values.
    private func coalesceQueuedCreate(tempId: String, update: WeightUpdate) {
        for row in syncManager.queuedOperations(table: "weight", affectedId: tempId) {
            guard let operation = row.operation(),
                  case let .createWeight(body, localId) = operation
            else { continue }
            let patch = (try? JSONPatch.dictionary(of: update)) ?? [:]
            let merged = (try? JSONPatch.merged(WeightCreate.self, base: body, patch: patch)) ?? body
            syncManager.replace(row, with: .createWeight(body: merged, localId: localId))
        }
    }

    /// The days an edit changes the weight of: none for a note, both for a move.
    private static func editedDays(from old: WeightEntry, to new: WeightEntry) -> Set<String> {
        guard old.weightKg != new.weightKg || old.entryDate != new.entryDate else { return [] }
        return [old.entryDate, new.entryDate]
    }

    // MARK: - Conversion helpers

    private func makeEntry(from create: WeightCreate, id: String) -> WeightEntry {
        let now = DateFormatting.isoDateTimeString(from: Date())
        return WeightEntry(
            id: id,
            userId: "",
            weightKg: create.weightKg,
            entryDate: create.entryDate,
            loggedAt: now,
            notes: create.notes,
            createdAt: now,
            updatedAt: nil
        )
    }

    // MARK: - Store helpers

    private func fetchRow(id: String) -> LocalWeightEntry? {
        var descriptor = FetchDescriptor<LocalWeightEntry>(predicate: #Predicate { $0.id == id })
        descriptor.fetchLimit = 1
        return (try? context.fetch(descriptor))?.first
    }

    private func upsert(_ entry: WeightEntry) {
        if let row = fetchRow(id: entry.id) {
            row.update(from: entry)
        } else {
            context.insert(LocalWeightEntry(entry: entry))
        }
    }

    private func deleteRow(id: String) {
        if let row = fetchRow(id: id) {
            context.delete(row)
        }
    }

    /// See `SleepRepository.save`: no store write without changes, follow-ups always.
    private func save(edited days: Set<String> = []) {
        if context.hasChanges {
            context.saveReportingFailure("WeightRepository.save")
        }
        WidgetSnapshotWriter.scheduleUpdate(context: context)
        syncToHealth(edited: days)
    }

    // MARK: - Apple Health write-back

    /// The write-back still running: the next one waits for it, so two quick
    /// edits of a day reach Health in order.
    @ObservationIgnored private var healthWriteBack: Task<Void, Never>?

    /// Brings Apple Health in line after every store mutation, whoever made it:
    /// writes here, but also weights logged on the Apple Watch or arriving from
    /// web, MCP or Android through `refresh()`. The newest weight is written once;
    /// an edited or deleted day corrects what the app wrote there before. The
    /// import ledger hears of deleted days first, so they are not imported again.
    private func syncToHealth(edited days: Set<String>) {
        let latest = latest()
        var weights: [String: WeightEntry] = [:]
        for day in days {
            weights[day] = entry(on: day)
        }
        HealthImportLedger.dismiss(days.subtracting(weights.keys), .weight)
        guard HealthKitService.isWeightWriteEnabled else { return }

        if let latest {
            weights[latest.entryDate] = latest
        }
        let known = HealthImportLedger.readings(.weight)
        let changes = days.union(weights.keys).sorted().map { day in
            let value = weights[day].map { HealthImportLedger.weightValue($0.weightKg) }
            return HealthKitService.WriteBack(
                day: day,
                value: value,
                isLatest: day == latest?.entryDate,
                isEdited: days.contains(day),
                isInHealth: value != nil && known[day]?.value == value
            )
        }
        let weightsKg = weights.mapValues(\.weightKg)
        let previous = healthWriteBack
        healthWriteBack = Task {
            await previous?.value
            for change in changes {
                await HealthKitService.shared.writeBack(change, weightKg: weightsKg[change.day])
            }
        }
    }
}
