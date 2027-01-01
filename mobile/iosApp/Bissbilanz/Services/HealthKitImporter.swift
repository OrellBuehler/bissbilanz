import Foundation

/// Imports Apple Health weight, sleep and activity data the app doesn't have yet
/// (read-only — never writes back to Health from here). Shared by the app's
/// foreground activation (`BissbilanzApp`) and the Weight/Sleep pages, so a
/// synced night or scale reading reaches the local store — and, through the
/// repositories' queued uploads, the backend — as soon as the app opens, not
/// only when its page is visited.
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

    static func importAllIfEnabled(
        weightRepository: WeightRepository,
        sleepRepository: SleepRepository,
        entryRepository: EntryRepository
    ) async {
        let importedWeights = await importWeightsIfEnabled(into: weightRepository)
        let importedSleep = await importSleepIfEnabled(into: sleepRepository)
        let importedActivity = await importActivityIfEnabled(into: entryRepository)
        if importedWeights || importedSleep || importedActivity {
            NotificationCenter.default.post(name: didImportNotification, object: nil)
        }
    }

    /// Imports weights from Apple Health, skipping days that already have an
    /// entry (latest sample per day wins). Returns whether anything was created.
    @discardableResult
    static func importWeightsIfEnabled(into repository: WeightRepository) async -> Bool {
        guard UserDefaults.standard.bool(forKey: HealthKitService.syncEnabledKey) else { return false }
        let healthKit = HealthKitService.shared
        guard healthKit.isAvailable else { return false }
        let since = importStart(kind: HealthKitService.weightReadSyncKind)
        guard let samples = await attempt("HealthKit weight read failed", { try await healthKit.fetchWeights(since: since) }),
              !samples.isEmpty
        else { return false }

        let existingDates = repository.entryDates()
        // Latest sample per day wins
        var latestPerDay: [String: HealthKitService.WeightSample] = [:]
        for sample in samples {
            let day = DateFormatting.isoString(from: sample.date)
            if let current = latestPerDay[day], current.date > sample.date { continue }
            latestPerDay[day] = sample
        }

        let newDays = Set(latestPerDay.keys).subtracting(existingDates)
        var imported = false
        // Suppressed write-back: these values came out of Health, and the
        // repository now pushes every save back to it. Without this each import
        // would duplicate the scale's own sample with an app-authored copy.
        await repository.withHealthImportInProgress(dates: newDays) {
            for day in newDays {
                guard let sample = latestPerDay[day] else { continue }
                let kg = (sample.weightKg * 100).rounded() / 100
                let create = WeightCreate(weightKg: kg, entryDate: day, notes: nil)
                if await attempt("HealthKit weight import save failed", { try await repository.createEntry(create) }) != nil {
                    imported = true
                }
            }
        }
        return imported
    }

    /// Imports nights from Apple Health, skipping dates that already have an
    /// entry. Each night carries a quality estimated from its duration,
    /// bedtime consistency and awakenings (`HealthKitService.derivedQuality`),
    /// since Apple's Sleep Score isn't exposed through public HealthKit; the
    /// value stays editable afterwards. Returns whether anything was created.
    @discardableResult
    static func importSleepIfEnabled(into repository: SleepRepository) async -> Bool {
        guard UserDefaults.standard.bool(forKey: HealthKitService.readSleepEnabledKey) else { return false }
        let healthKit = HealthKitService.shared
        guard healthKit.isAvailable else { return false }
        let since = importStart(kind: HealthKitService.sleepReadSyncKind)
        guard let samples = await attempt("HealthKit sleep read failed", { try await healthKit.fetchSleepSamples(since: since) }),
              !samples.isEmpty
        else { return false }

        let existingDates = repository.entryDates()
        let newNights = HealthKitService.nights(from: samples)
            .filter { !existingDates.contains($0.entryDate) }
        var imported = false
        // Suppressed write-back — see the weight import above.
        await repository.withHealthImportInProgress(dates: Set(newNights.map(\.entryDate))) {
            for night in newNights {
                let create = SleepCreate(
                    durationMinutes: night.asleepMinutes,
                    quality: night.quality,
                    entryDate: night.entryDate,
                    bedtime: DateFormatting.isoDateTimeString(from: night.bedtime),
                    wakeTime: DateFormatting.isoDateTimeString(from: night.wakeTime),
                    wakeUps: night.wakeUps,
                    notes: nil
                )
                if await attempt("HealthKit sleep import save failed", { try await repository.createEntry(create) }) != nil {
                    imported = true
                }
            }
        }
        return imported
    }

    /// Imports active energy from Apple Health into each day's activity
    /// calories: the workouts' or the whole day's (`HealthKitService.activityScope`).
    /// The first import, and the first after the scope changed, covers the full
    /// 90 days; a steady-state one starts 3 days before the last. Returns
    /// whether anything changed.
    @discardableResult
    static func importActivityIfEnabled(into repository: EntryRepository) async -> Bool {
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
    /// which the normal import can't do because it skips any date that already
    /// has an entry. Needed after the quality estimate changes: without it an
    /// old score sits there for 90 days looking like the new one is wrong.
    /// Destructive by design — it overwrites hand-edited nights too, so it is
    /// only ever reached through an explicit, confirmed action. Returns how
    /// many entries actually changed.
    @discardableResult
    static func reimportSleep(into repository: SleepRepository) async -> Int {
        let healthKit = HealthKitService.shared
        guard healthKit.isAvailable else { return 0 }
        let since = Date().adding(days: importWindowDays)
        guard let samples = await attempt("HealthKit sleep read failed", { try await healthKit.fetchSleepSamples(since: since) }),
              !samples.isEmpty
        else { return 0 }

        let existing = Dictionary(
            repository.entries().map { ($0.entryDate, $0) },
            uniquingKeysWith: { first, _ in first }
        )

        let nights = HealthKitService.nights(from: samples)
        var updated = 0
        // Suppressed write-back — every value here was just read out of Health.
        await repository.withHealthImportInProgress(dates: Set(nights.map(\.entryDate))) {
            for night in nights {
                let bedtime = DateFormatting.isoDateTimeString(from: night.bedtime)
                let wakeTime = DateFormatting.isoDateTimeString(from: night.wakeTime)
                guard let entry = existing[night.entryDate] else {
                    let create = SleepCreate(
                        durationMinutes: night.asleepMinutes,
                        quality: night.quality,
                        entryDate: night.entryDate,
                        bedtime: bedtime,
                        wakeTime: wakeTime,
                        wakeUps: night.wakeUps,
                        notes: nil
                    )
                    if await attempt("HealthKit sleep reimport save failed", { try await repository.createEntry(create) }) != nil {
                        updated += 1
                    }
                    continue
                }

                // Skip untouched nights so an unchanged re-import doesn't queue 90
                // pointless uploads.
                guard entry.durationMinutes != night.asleepMinutes
                    || entry.quality != night.quality
                    || entry.wakeUps != night.wakeUps
                else { continue }

                // notes is left omitted (nil, not `.some`) so a re-import never
                // clobbers a note the user added by hand.
                let update = SleepUpdate(
                    durationMinutes: night.asleepMinutes,
                    quality: night.quality,
                    bedtime: .some(bedtime),
                    wakeTime: .some(wakeTime),
                    wakeUps: .some(night.wakeUps)
                )
                if await attempt("HealthKit sleep reimport save failed", { try await repository.updateEntry(id: entry.id, update) }) != nil {
                    updated += 1
                }
            }
        }
        if updated > 0 {
            NotificationCenter.default.post(name: didImportNotification, object: nil)
        }
        return updated
    }
}
