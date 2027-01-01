import Foundation
import Observation
import SwiftData

/// Local-first repository for sleep entries. Reads come from SwiftData
/// (sorted by entry date, newest first); `refresh()` upserts the server list
/// by id and drops rows deleted elsewhere. Writes are SwiftData-first with
/// the upload queued via the sync manager.
@MainActor
@Observable
final class SleepRepository {
    private let context: ModelContext
    private let api: BissbilanzAPI
    private let appMode: AppModeManager
    private let syncManager: SyncManager
    /// Used only to cancel today's sleep reminder on a log — nil in tests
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

    func entries() -> [SleepEntry] {
        let descriptor = FetchDescriptor<LocalSleepEntry>(sortBy: [
            SortDescriptor(\.entryDate, order: .reverse),
        ])
        let rows = (try? context.fetch(descriptor)) ?? []
        return rows.compactMap { $0.toSleepEntry() }
    }

    /// One page of entries, newest first — backs the paginated history list.
    func entries(offset: Int, limit: Int) -> [SleepEntry] {
        var descriptor = FetchDescriptor<LocalSleepEntry>(sortBy: [
            SortDescriptor(\.entryDate, order: .reverse),
        ])
        descriptor.fetchOffset = offset
        descriptor.fetchLimit = limit
        let rows = (try? context.fetch(descriptor)) ?? []
        return rows.compactMap { $0.toSleepEntry() }
    }

    /// The entries from `date` ("yyyy-MM-dd") on, the window of a Health import.
    func entries(from date: String) -> [SleepEntry] {
        let descriptor = FetchDescriptor<LocalSleepEntry>(predicate: #Predicate { $0.entryDate >= date })
        let rows = (try? context.fetch(descriptor)) ?? []
        return rows.compactMap { $0.toSleepEntry() }
    }

    /// Just the logged days, read off the typed column: `entries()` would JSON-
    /// decode every stored row to answer that.
    func entryDates() -> Set<String> {
        let rows = (try? context.fetch(FetchDescriptor<LocalSleepEntry>())) ?? []
        return Set(rows.map(\.entryDate))
    }

    private func entry(on date: String) -> SleepEntry? {
        var descriptor = FetchDescriptor<LocalSleepEntry>(predicate: #Predicate { $0.entryDate == date })
        descriptor.fetchLimit = 1
        return (try? context.fetch(descriptor))?.first?.toSleepEntry()
    }

    func latest() -> SleepEntry? {
        var descriptor = FetchDescriptor<LocalSleepEntry>(sortBy: [
            SortDescriptor(\.entryDate, order: .reverse),
        ])
        descriptor.fetchLimit = 1
        return (try? context.fetch(descriptor))?.first?.toSleepEntry()
    }

    /// The entry whose day is nearest to `date` ("yyyy-MM-dd") in either
    /// direction, preferring the on-or-before side on a tie.
    func closest(to date: String) -> SleepEntry? {
        var beforeDescriptor = FetchDescriptor<LocalSleepEntry>(
            predicate: #Predicate { $0.entryDate <= date },
            sortBy: [SortDescriptor(\.entryDate, order: .reverse)]
        )
        beforeDescriptor.fetchLimit = 1
        var afterDescriptor = FetchDescriptor<LocalSleepEntry>(
            predicate: #Predicate { $0.entryDate > date },
            sortBy: [SortDescriptor(\.entryDate, order: .forward)]
        )
        afterDescriptor.fetchLimit = 1
        let before = (try? context.fetch(beforeDescriptor))?.first?.toSleepEntry()
        let after = (try? context.fetch(afterDescriptor))?.first?.toSleepEntry()
        guard let before else { return after }
        guard let after else { return before }
        return DateFormatting.dayDistance(before.entryDate, date)
            <= DateFormatting.dayDistance(after.entryDate, date) ? before : after
    }

    // MARK: - Refresh (API → store)

    /// How many nights `GET /api/sleep` returns at most.
    private static let serverListLimit = 100

    /// One bulk fetch of the stored rows, keyed by id, instead of decoding every
    /// row through `entries()` just to read its id and then running a
    /// `fetchRow(id:)` per server row on top. That was an N+1 fetch plus a
    /// decode and a re-encode for every historical entry, on the main actor,
    /// several times a minute while browsing days — `DashboardView.loadData`
    /// calls this on every day swipe, sheet dismissal and pull-to-refresh, and
    /// `BackgroundRefresher.pull` calls it again on every background run.
    func refresh() async throws {
        guard !appMode.isLocal else { return }
        let fetched = try await api.getSleepEntries()
        let serverIds = Set(fetched.map(\.id))
        // Rows with an un-uploaded queued write must survive the server
        // response: a refresh racing the sync-queue upload would otherwise
        // reapply the stale server copy over the user's edit (see
        // EntryRepository.refresh, PR #416).
        let pendingIds = syncManager.pendingAffectedIds(table: "sleep")
        // Pull `jsonData` eagerly: the per-row change check below reads it, and
        // on a faulted row that read is a separate SQLite trip per entry.
        var rowsDescriptor = FetchDescriptor<LocalSleepEntry>()
        rowsDescriptor.propertiesToFetch = [\.id, \.jsonData]
        var rowsById = Dictionary(
            ((try? context.fetch(rowsDescriptor)) ?? []).map { ($0.id, $0) },
            uniquingKeysWith: { first, _ in first }
        )
        // Only the rows the response actually changed reach Spotlight: this
        // refresh runs on every pull-to-refresh and background pull, and
        // re-indexing the whole history each time would be pure churn.
        var changedIds = Set<String>()
        // Days whose night was edited or deleted elsewhere, for Apple Health. A
        // full list ends early: a night before it is not deleted on the server.
        var editedDays = Set<String>()
        let firstDay = fetched.count < Self.serverListLimit ? "" : fetched.map(\.entryDate).min() ?? ""
        for (id, row) in rowsById where !serverIds.contains(id) && !pendingIds.contains(id) {
            if row.entryDate >= firstDay {
                editedDays.insert(row.entryDate)
            }
            context.delete(row)
            rowsById.removeValue(forKey: id)
            changedIds.insert(id)
        }
        for entry in fetched where !pendingIds.contains(entry.id) {
            if let row = rowsById[entry.id] {
                // Only dirty rows that actually changed. Rewriting every row
                // made each `save()` flush the whole table on the main thread,
                // which is what the SleepRepository.save hangs in Sentry
                // BISSBILANZ-34 and BISSBILANZ-4C were. The stored entry is
                // compared, not its bytes: `JSONEncoder` without `.sortedKeys`
                // promises no key order, so a byte compare could find every
                // unchanged row different and rewrite the whole history.
                let stored = row.toSleepEntry()
                if stored != entry {
                    if let stored {
                        editedDays.formUnion(Self.editedDays(from: stored, to: entry))
                    }
                    row.update(from: entry)
                    changedIds.insert(entry.id)
                }
            } else {
                let row = LocalSleepEntry(entry: entry)
                context.insert(row)
                rowsById[entry.id] = row
                changedIds.insert(entry.id)
            }
        }
        save(edited: editedDays)
        IntentDonations.sleepChanged(changedIds)
    }

    // MARK: - Writes (local first + queued upload)

    @discardableResult
    func createEntry(_ create: SleepCreate) async throws -> SleepEntry {
        let temp = makeEntry(from: create, id: LocalStore.makeTempId())
        upsert(temp)
        save()
        syncManager.enqueue(.createSleep(body: create, localId: temp.id))
        IntentDonations.sleepChanged([temp.id])
        // See `WeightRepository.createEntry` for why this has to happen here.
        if let reminderRepository {
            await ReminderScheduler.cancelToday(
                repository: reminderRepository, kind: .sleep,
                on: DateFormatting.date(from: create.entryDate) ?? Date()
            )
        }
        return temp
    }

    /// See `EntryRepository.updateEntry` — a missing local row is reported as a
    /// failure without also queueing an upload the caller was just told failed.
    @discardableResult
    func updateEntry(id: String, _ update: SleepUpdate) async throws -> SleepEntry {
        guard let row = fetchRow(id: id), let existing = row.toSleepEntry() else {
            throw APIError.notFound
        }
        let patch = (try? JSONPatch.dictionary(of: update)) ?? [:]
        let updated = (try? JSONPatch.merged(SleepEntry.self, base: existing, patch: patch)) ?? existing
        row.update(from: updated)
        save(edited: Self.editedDays(from: existing, to: updated))
        if LocalStore.isTempId(id) {
            coalesceQueuedCreate(tempId: id, update: update)
        } else {
            syncManager.enqueue(.updateSleep(id: id, body: update))
        }
        IntentDonations.sleepChanged([id])
        return updated
    }

    func deleteEntry(id: String) async throws {
        let days: Set<String> = fetchRow(id: id).map { [$0.entryDate] } ?? []
        deleteRow(id: id)
        save(edited: days)
        if LocalStore.isTempId(id) {
            syncManager.removeQueued(table: "sleep", affectedId: id)
        } else {
            syncManager.enqueue(.deleteSleep(id: id))
        }
        IntentDonations.sleepChanged([id])
    }

    /// Rewrites the still-queued create for a temp-id sleep entry so the
    /// eventual upload carries the edited values.
    private func coalesceQueuedCreate(tempId: String, update: SleepUpdate) {
        for row in syncManager.queuedOperations(table: "sleep", affectedId: tempId) {
            guard let operation = row.operation(),
                  case let .createSleep(body, localId) = operation
            else { continue }
            let patch = (try? JSONPatch.dictionary(of: update)) ?? [:]
            let merged = (try? JSONPatch.merged(SleepCreate.self, base: body, patch: patch)) ?? body
            syncManager.replace(row, with: .createSleep(body: merged, localId: localId))
        }
    }

    /// The days an edit changes the interval of: none for a quality or a note,
    /// both for a move.
    private static func editedDays(from old: SleepEntry, to new: SleepEntry) -> Set<String> {
        guard interval(of: old) != interval(of: new) || old.entryDate != new.entryDate else { return [] }
        return [old.entryDate, new.entryDate]
    }

    // MARK: - Conversion helpers

    private func makeEntry(from create: SleepCreate, id: String) -> SleepEntry {
        let now = DateFormatting.isoDateTimeString(from: Date())
        return SleepEntry(
            id: id,
            userId: "",
            entryDate: create.entryDate,
            durationMinutes: create.durationMinutes,
            quality: create.quality,
            bedtime: create.bedtime,
            wakeTime: create.wakeTime,
            wakeUps: create.wakeUps,
            sleepLatencyMinutes: nil,
            deepSleepMinutes: nil,
            lightSleepMinutes: nil,
            remSleepMinutes: nil,
            source: nil,
            notes: create.notes,
            loggedAt: now,
            createdAt: now,
            updatedAt: nil
        )
    }

    // MARK: - Store helpers

    private func fetchRow(id: String) -> LocalSleepEntry? {
        var descriptor = FetchDescriptor<LocalSleepEntry>(predicate: #Predicate { $0.id == id })
        descriptor.fetchLimit = 1
        return (try? context.fetch(descriptor))?.first
    }

    private func upsert(_ entry: SleepEntry) {
        if let row = fetchRow(id: entry.id) {
            row.update(from: entry)
        } else {
            context.insert(LocalSleepEntry(entry: entry))
        }
    }

    private func deleteRow(id: String) {
        if let row = fetchRow(id: id) {
            context.delete(row)
        }
    }

    /// Skips the store write when there is nothing to write, the usual
    /// outcome of `refresh()`. The widget and Health follow-ups still run on
    /// every call: the Health write-back retries a failed write each time.
    private func save(edited days: Set<String> = []) {
        if context.hasChanges {
            context.saveReportingFailure("SleepRepository.save")
        }
        WidgetSnapshotWriter.scheduleUpdate(context: context)
        syncToHealth(edited: days)
    }

    // MARK: - Apple Health write-back

    @ObservationIgnored private var healthWriteBack: Task<Void, Never>?

    /// See `WeightRepository.syncToHealth`. Health stores when a night began and
    /// ended, so that interval is its value here.
    private func syncToHealth(edited days: Set<String>) {
        let latest = latest()
        var nights: [String: SleepEntry] = [:]
        for day in days {
            nights[day] = entry(on: day)
        }
        HealthImportLedger.dismiss(days.subtracting(nights.keys), .sleep)
        guard HealthKitService.isSleepWriteEnabled else { return }

        if let latest {
            nights[latest.entryDate] = latest
        }
        let intervals = nights.compactMapValues(Self.interval(of:))
        let known = HealthImportLedger.readings(.sleep)
        let changes = days.union(nights.keys).sorted().map { day in
            let imported = HealthImportLedger.intervalValue(bedtime: nights[day]?.bedtime, wakeTime: nights[day]?.wakeTime)
            return HealthKitService.WriteBack(
                day: day,
                value: intervals[day].map { "\($0.start.timeIntervalSince1970):\($0.end.timeIntervalSince1970)" },
                isLatest: day == latest?.entryDate,
                isEdited: days.contains(day),
                isInHealth: known[day]?.value?.hasPrefix(imported) == true
            )
        }
        let previous = healthWriteBack
        healthWriteBack = Task {
            await previous?.value
            for change in changes {
                await HealthKitService.shared.writeBack(change, interval: intervals[change.day])
            }
        }
    }

    private nonisolated static func interval(of entry: SleepEntry) -> DateInterval? {
        guard let bedtime = entry.bedtime.flatMap(DateFormatting.isoDateTime(from:)),
              let wakeTime = entry.wakeTime.flatMap(DateFormatting.isoDateTime(from:)),
              bedtime < wakeTime
        else { return nil }
        return DateInterval(start: bedtime, end: wakeTime)
    }
}
