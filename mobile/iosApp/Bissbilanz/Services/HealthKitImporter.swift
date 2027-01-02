import Foundation

/// Imports Apple Health weight, sleep and activity data the app doesn't have yet,
/// and corrects what it imported when Health does (read-only — never writes back
/// to Health from here). Shared by the app's foreground activation
/// (`BissbilanzApp`), the Weight/Sleep pages and the background
/// (`HealthBackgroundDelivery`, `BackgroundRefresher`), so a synced night or
/// scale reading reaches the local store — and, through the repositories'
/// queued uploads, the backend — without its page being visited.
@MainActor
enum HealthKitImporter {
    /// Posted after any import created entries, so live views (e.g. the
    /// dashboard cards) can re-read the local store.
    static let didImportNotification = Notification.Name("HealthKitImporterDidImport")

    /// How far back an import looks when nothing has been imported yet.
    static let importWindowDays = -90

    /// How far back past the last import a steady-state import still reaches.
    /// HealthKit samples can arrive retroactively — a scale syncing late, a
    /// sleep session finalized after the fact — so starting exactly at the
    /// last-sync timestamp would miss them.
    static let incrementalOverlapDays = -3

    /// Start date for an import of `kind`.
    ///
    /// Ninety days of Apple Watch sleep analysis is thousands of category
    /// samples (every stage transition is its own sample), all aggregated on
    /// the main actor before anything is compared against existing entries —
    /// and `importAllIfEnabled` runs on every foreground activation.
    /// `HealthKitService` already records a last-sync timestamp on every
    /// fetch; reading it back makes the steady-state import nearly free, while
    /// a first run (or one after a long gap) still gets the full window.
    static func importStart(kind: String, now: Date = Date()) -> Date {
        let fullWindow = now.adding(days: importWindowDays)
        guard let lastSync = HealthKitService.lastSync(kind) else { return fullWindow }
        return max(fullWindow, lastSync.adding(days: incrementalOverlapDays))
    }

    private static func attempt<T>(_ message: String, _ operation: () async throws -> T) async -> T? {
        do {
            return try await operation()
        } catch {
            HealthKitService.reportFailure(message, error)
            return nil
        }
    }

    private static var lastImport: Task<Bool, Never>?

    /// One import at a time: two at once would both add the day neither finds.
    private static func inTurn(_ work: @escaping @MainActor () async -> Bool) async -> Bool {
        let previous = lastImport
        let task = Task { @MainActor in
            _ = await previous?.value
            return await work()
        }
        lastImport = task
        return await task.value
    }

    /// Returns whether anything changed.
    @discardableResult
    static func importAllIfEnabled(
        weightRepository: WeightRepository,
        sleepRepository: SleepRepository,
        entryRepository: EntryRepository
    ) async -> Bool {
        let importedWeights = await importWeightsIfEnabled(into: weightRepository)
        let importedSleep = await importSleepIfEnabled(into: sleepRepository)
        let importedActivity = await importActivityIfEnabled(into: entryRepository)
        let imported = importedWeights || importedSleep || importedActivity
        if imported {
            NotificationCenter.default.post(name: didImportNotification, object: nil)
        }
        return imported
    }

    /// Imports weights from Apple Health, the latest reading of a day winning.
    /// A day that already has an entry is left alone unless that entry is an
    /// untouched import whose reading was corrected in Health (`weightChanges`).
    /// Returns whether anything changed.
    @discardableResult
    static func importWeightsIfEnabled(into repository: WeightRepository) async -> Bool {
        await inTurn { await importWeights(into: repository) }
    }

    private static func importWeights(into repository: WeightRepository) async -> Bool {
        guard UserDefaults.standard.bool(forKey: HealthKitService.syncEnabledKey) else { return false }
        let healthKit = HealthKitService.shared
        guard healthKit.isAvailable else { return false }
        // Whole days only: a reading before the cut would look deleted.
        let since = Calendar.current.startOfDay(for: importStart(kind: HealthKitService.weightReadSyncKind))
        guard let samples = await attempt("HealthKit weight read failed", { try await healthKit.fetchWeights(since: since) }),
              !samples.isEmpty
        else { return false }

        let ledger = HealthImportLedger.readings(.weight)
        let firstDay = DateFormatting.isoString(from: since)
        let changes = await knowingTheServer(isNew: { $0.entryId == nil }, refresh: repository.refresh) {
            weightChanges(samples, stored: repository.entries(from: firstDay), ledger: ledger)
        }
        var imported = false
        for change in changes {
            // Recorded before the save, whose write-back asks the ledger what
            // Health already has.
            let reading = HealthImportLedger.Reading(
                value: HealthImportLedger.weightValue(change.weightKg),
                at: change.readAt
            )
            HealthImportLedger.record(reading, on: change.day, .weight)
            if await attempt("HealthKit weight import save failed", { try await save(change, into: repository) }) != nil {
                imported = true
            } else {
                HealthImportLedger.record(ledger[change.day], on: change.day, .weight)
            }
        }
        return imported
    }

    /// What an import `changes`. Before it adds a day it asks the server once,
    /// since the day may have been logged on another device and the import would
    /// replace that entry. Offline it goes by what is here.
    private static func knowingTheServer<Change>(
        isNew: (Change) -> Bool,
        refresh: @MainActor () async throws -> Void,
        changes: () -> [Change]
    ) async -> [Change] {
        let local = changes()
        guard local.contains(where: isNew), (try? await refresh()) != nil else { return local }
        return changes()
    }

    struct WeightChange: Equatable {
        let day: String
        let weightKg: Double
        /// When Health's reading was taken.
        let readAt: Date
        /// The entry to correct, nil for a new one.
        let entryId: String?
    }

    /// The days a weight import changes, oldest first. The ledger tells a day the
    /// user deleted (only a later reading brings it back) and an entry they
    /// edited (never touched) from an import that was corrected in Health: the
    /// entry still has the imported value, but the reading behind it is gone.
    nonisolated static func weightChanges(
        _ samples: [HealthKitService.WeightSample],
        stored: [WeightEntry],
        ledger: [String: HealthImportLedger.Reading]
    ) -> [WeightChange] {
        let entries = Dictionary(stored.map { ($0.entryDate, $0) }, uniquingKeysWith: { first, _ in first })
        let samplesByDay = Dictionary(grouping: samples) { DateFormatting.isoString(from: $0.date) }
        var changes: [WeightChange] = []
        for (day, readings) in samplesByDay {
            guard let latest = readings.max(by: { $0.date < $1.date }) else { continue }
            let known = ledger[day]
            let weightKg = (latest.weightKg * 100).rounded() / 100
            if let entry = entries[day] {
                guard let known, known.value == HealthImportLedger.weightValue(entry.weightKg),
                      known.value != HealthImportLedger.weightValue(weightKg)
                else { continue }
                let isStillThere = readings.contains { reading in
                    reading.date == known.at && HealthImportLedger.weightValue(reading.weightKg) == known.value
                }
                guard !isStillThere else { continue }
            } else if let known, latest.date <= known.at {
                continue
            }
            changes.append(WeightChange(day: day, weightKg: weightKg, readAt: latest.date, entryId: entries[day]?.id))
        }
        return changes.sorted { $0.day < $1.day }
    }

    private static func save(_ change: WeightChange, into repository: WeightRepository) async throws {
        if let id = change.entryId {
            try await repository.updateEntry(id: id, WeightUpdate(weightKg: change.weightKg))
        } else {
            try await repository.createEntry(WeightCreate(weightKg: change.weightKg, entryDate: change.day))
        }
    }

    /// Imports nights from Apple Health. A date that already has an entry is left
    /// alone unless that entry is an untouched import and Health has since
    /// changed the night, usually because the rest of it arrived (`sleepChanges`).
    /// Each night carries a quality estimated from its duration, bedtime
    /// consistency and awakenings (`HealthKitService.derivedQuality`), since
    /// Apple's Sleep Score isn't exposed through public HealthKit; the value
    /// stays editable afterwards. Returns whether anything changed.
    @discardableResult
    static func importSleepIfEnabled(into repository: SleepRepository) async -> Bool {
        await inTurn { await importSleep(into: repository) }
    }

    private static func importSleep(into repository: SleepRepository) async -> Bool {
        guard UserDefaults.standard.bool(forKey: HealthKitService.readSleepEnabledKey) else { return false }
        guard HealthKitService.shared.isAvailable else { return false }
        let since = importStart(kind: HealthKitService.sleepReadSyncKind)
        guard let nights = await attempt("HealthKit sleep read failed", { try await fetchNights(since: since) }),
              let firstDay = nights.map(\.entryDate).min()
        else { return false }

        let ledger = HealthImportLedger.readings(.sleep)
        let changes = await knowingTheServer(isNew: { $0.entryId == nil }, refresh: repository.refresh) {
            sleepChanges(nights, stored: repository.entries(from: firstDay), ledger: ledger)
        }
        var imported = false
        for change in changes {
            if await save(change, over: ledger[change.night.entryDate], into: repository) {
                imported = true
            }
        }
        return imported
    }

    struct SleepChange {
        let night: HealthKitService.SleepNight
        /// The entry to correct, nil for a new one.
        let entryId: String?
        /// The user rated the night themselves.
        var keepsQuality = false
    }

    /// The nights a sleep import changes. The ledger tells a night the user
    /// deleted (it stays away) and one whose times they edited (never touched)
    /// from an untouched import that Health has since changed.
    nonisolated static func sleepChanges(
        _ nights: [HealthKitService.SleepNight],
        stored: [SleepEntry],
        ledger: [String: HealthImportLedger.Reading]
    ) -> [SleepChange] {
        let entries = Dictionary(stored.map { ($0.entryDate, $0) }, uniquingKeysWith: { first, _ in first })
        return nights.compactMap { night -> SleepChange? in
            let known = ledger[night.entryDate]
            guard let entry = entries[night.entryDate] else {
                return known == nil ? SleepChange(night: night, entryId: nil) : nil
            }
            guard let known, known.value == nightValue(of: entry), known.value != nightValue(of: night) else { return nil }
            return SleepChange(night: night, entryId: entry.id, keepsQuality: entry.quality != known.quality)
        }
    }

    private nonisolated static func nightValue(of night: HealthKitService.SleepNight) -> String {
        HealthImportLedger.nightValue(
            bedtime: DateFormatting.isoDateTimeString(from: night.bedtime),
            wakeTime: DateFormatting.isoDateTimeString(from: night.wakeTime),
            minutes: night.asleepMinutes,
            wakeUps: night.wakeUps
        )
    }

    private nonisolated static func nightValue(of entry: SleepEntry) -> String {
        HealthImportLedger.nightValue(
            bedtime: entry.bedtime,
            wakeTime: entry.wakeTime,
            minutes: entry.durationMinutes,
            wakeUps: entry.wakeUps
        )
    }

    /// The nights that ended after `date`. It reads a day more: a night the
    /// window cut in two would count as a short one.
    private static func fetchNights(since date: Date) async throws -> [HealthKitService.SleepNight] {
        let start = Calendar.current.startOfDay(for: date.adding(days: -1))
        let cutDay = DateFormatting.isoString(from: start)
        let samples = try await HealthKitService.shared.fetchSleepSamples(since: start)
        return HealthKitService.nights(from: samples).filter { $0.entryDate > cutDay }
    }

    /// Saves a night and records it in the ledger, which a failed save puts back
    /// to what was `known`.
    private static func save(
        _ change: SleepChange,
        over known: HealthImportLedger.Reading?,
        into repository: SleepRepository
    ) async -> Bool {
        let night = change.night
        let bedtime = DateFormatting.isoDateTimeString(from: night.bedtime)
        let wakeTime = DateFormatting.isoDateTimeString(from: night.wakeTime)
        // Before the save, like a weight.
        let reading = HealthImportLedger.Reading(value: nightValue(of: night), quality: night.quality, at: night.wakeTime)
        HealthImportLedger.record(reading, on: night.entryDate, .sleep)
        do {
            if let id = change.entryId {
                // notes is left omitted (nil, not `.some`) so a note the user
                // added by hand stays.
                try await repository.updateEntry(id: id, SleepUpdate(
                    durationMinutes: night.asleepMinutes,
                    quality: change.keepsQuality ? nil : night.quality,
                    bedtime: .some(bedtime),
                    wakeTime: .some(wakeTime),
                    wakeUps: .some(night.wakeUps)
                ))
            } else {
                try await repository.createEntry(SleepCreate(
                    durationMinutes: night.asleepMinutes,
                    quality: night.quality,
                    entryDate: night.entryDate,
                    bedtime: bedtime,
                    wakeTime: wakeTime,
                    wakeUps: night.wakeUps
                ))
            }
            return true
        } catch {
            HealthKitService.reportFailure("HealthKit sleep import save failed", error)
            HealthImportLedger.record(known, on: night.entryDate, .sleep)
            return false
        }
    }

    /// Imports active energy from Apple Health into each day's activity
    /// calories: the workouts' or the whole day's (`HealthKitService.activityScope`).
    /// The first import, and the first after the scope changed, covers the full
    /// 90 days; a steady-state one starts 3 days before the last. Returns
    /// whether anything changed.
    @discardableResult
    static func importActivityIfEnabled(into repository: EntryRepository) async -> Bool {
        await inTurn { await importActivity(into: repository) }
    }

    private static func importActivity(into repository: EntryRepository) async -> Bool {
        let healthKit = HealthKitService.shared
        guard isActivityImportEnabled, healthKit.isAvailable else { return false }
        let scope = HealthKitService.activityScope
        let isFullImport = HealthKitService.importedActivityScope != scope
        let now = Date()
        let earliest = isFullImport
            ? now.adding(days: importWindowDays)
            : importStart(kind: HealthKitService.activityReadSyncKind, now: now)
        // Whole days only: a day cut off at this hour would lose its morning.
        let start = Calendar.current.startOfDay(for: earliest)
        let firstDay = DateFormatting.isoString(from: start)
        let lastDay = DateFormatting.isoString(from: now)

        // Most days were never opened on this phone, so only the server knows
        // which of them were entered by hand. A full import waits for it.
        do {
            try await repository.refreshDayProperties(from: firstDay, to: lastDay)
        } catch {
            guard !isFullImport else { return false }
        }

        let readings = await attempt("HealthKit activity read failed") {
            try await activityReadings(scope: scope, isFullImport: isFullImport, from: start, to: now)
        }
        guard let readings else { return false }
        // Nothing readable in 90 days: no permission yet, so the full import is still to come.
        if isFullImport, readings.kcal.isEmpty, readings.withoutWorkout.isEmpty { return false }

        let changes = activityChanges(readings, stored: repository.dayProperties(from: firstDay, to: lastDay))
        var imported = false
        for change in changes {
            // Switched off or to the other scope meanwhile: that import decides.
            guard isActivityImportEnabled, HealthKitService.activityScope == scope else { return imported }
            let patch = DayPropertiesPatch(
                activityCalories: .some(change.kcal),
                activityCaloriesSource: .some(change.kcal == nil ? nil : activitySource)
            )
            if await attempt("HealthKit activity import save failed", { try await repository.setDayProperties(date: change.day, patch: patch) }) != nil {
                imported = true
            }
        }
        HealthKitService.markSynced(HealthKitService.activityReadSyncKind)
        HealthKitService.importedActivityScope = scope
        return imported
    }

    private nonisolated static let activitySource = "apple_health"

    private static var isActivityImportEnabled: Bool {
        UserDefaults.standard.bool(forKey: HealthKitService.readActivityEnabledKey)
    }

    /// What Health holds for the days of an activity import.
    struct ActivityReadings {
        /// Kilocalories by day, for the days with something to count.
        var kcal: [String: Int] = [:]
        /// Days Health has active energy for but no workout. Only a full import
        /// of workouts looks for them: they may still hold a whole day's energy
        /// from the other scope.
        var withoutWorkout: Set<String> = []
    }

    struct ActivityChange: Equatable {
        let day: String
        /// The day's new activity calories, nil to clear them.
        let kcal: Int?
    }

    private static func activityReadings(
        scope: HealthActivityScope,
        isFullImport: Bool,
        from start: Date,
        to end: Date
    ) async throws -> ActivityReadings {
        let healthKit = HealthKitService.shared
        guard scope == .workouts else {
            return try await ActivityReadings(kcal: healthKit.fetchDailyActiveCalories(from: start, to: end))
        }
        let workouts = try await healthKit.fetchWorkoutActiveCalories(from: start, to: end)
        guard isFullImport else { return ActivityReadings(kcal: workouts) }
        // Health answers a denied permission like an empty store, so a day is
        // only known to have no workout where its energy is readable.
        let activeDays = try await healthKit.fetchDailyActiveCalories(from: start, to: end).keys
        return ActivityReadings(kcal: workouts, withoutWorkout: Set(activeDays).subtracting(workouts.keys))
    }

    /// The days an import changes, oldest first. It fills days without activity
    /// calories and keeps the ones it filled itself up to date; a value entered
    /// by hand, from another health app or without a source (entered before
    /// sources were kept) is never touched.
    nonisolated static func activityChanges(
        _ readings: ActivityReadings,
        stored: [String: DayProperties]
    ) -> [ActivityChange] {
        func isImported(_ day: String) -> Bool {
            stored[day]?.activityCaloriesSource == activitySource
        }
        var changes: [ActivityChange] = []
        for (day, kcal) in readings.kcal where kcal > 0 {
            guard let current = stored[day]?.activityCalories else {
                changes.append(ActivityChange(day: day, kcal: kcal))
                continue
            }
            if isImported(day), current != kcal {
                changes.append(ActivityChange(day: day, kcal: kcal))
            }
        }
        for day in readings.withoutWorkout where isImported(day) && stored[day]?.activityCalories != nil {
            changes.append(ActivityChange(day: day, kcal: nil))
        }
        return changes.sorted { $0.day < $1.day }
    }

    /// Rewrites nights that were already imported with freshly derived values,
    /// which the normal import can't do because it leaves a date with an entry
    /// alone. Needed after the quality estimate changes: without it an old score
    /// sits there for 90 days looking like the new one is wrong. Destructive by
    /// design — it overwrites hand-edited nights and brings back deleted ones, so
    /// it is only ever reached through an explicit, confirmed action. Returns how
    /// many entries actually changed.
    @discardableResult
    static func reimportSleep(into repository: SleepRepository) async -> Int {
        guard HealthKitService.shared.isAvailable else { return 0 }
        let since = Date().adding(days: importWindowDays)
        guard let nights = await attempt("HealthKit sleep read failed", { try await fetchNights(since: since) }),
              !nights.isEmpty
        else { return 0 }

        let existing = Dictionary(
            repository.entries().map { ($0.entryDate, $0) },
            uniquingKeysWith: { first, _ in first }
        )
        let ledger = HealthImportLedger.readings(.sleep)
        var updated = 0
        for night in nights {
            let entry = existing[night.entryDate]
            // Skip untouched nights so an unchanged re-import doesn't queue 90
            // pointless uploads.
            if let entry, entry.durationMinutes == night.asleepMinutes,
               entry.quality == night.quality, entry.wakeUps == night.wakeUps
            {
                continue
            }
            let change = SleepChange(night: night, entryId: entry?.id)
            if await save(change, over: ledger[night.entryDate], into: repository) {
                updated += 1
            }
        }
        if updated > 0 {
            NotificationCenter.default.post(name: didImportNotification, object: nil)
        }
        return updated
    }
}
