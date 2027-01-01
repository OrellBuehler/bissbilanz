import Foundation
import HealthKit

@MainActor
@Observable
final class HealthKitService {
    static let shared = HealthKitService()

    /// Health integration on/off (read + import).
    static let syncEnabledKey = "healthkit_sync_enabled"
    /// Opt-in write-back of app-logged weights to Health. Off by default —
    /// users whose scale already syncs to Health would get duplicates.
    static let writeWeightEnabledKey = "healthkit_write_weight_enabled"
    /// Opt-in import of Apple Health sleep into the app (Watch users). Off by
    /// default and independent of the weight integration above.
    static let readSleepEnabledKey = "healthkit_read_sleep_enabled"
    /// Opt-in write-back of app-logged sleep to Health (manual-entry users).
    /// Off by default — users whose Watch already records sleep would get
    /// duplicates.
    static let writeSleepEnabledKey = "healthkit_write_sleep_enabled"
    /// Opt-in import of Apple Health active energy into a day's activity
    /// calories. Off by default and independent of the other toggles;
    /// `activityScope` says which energy counts.
    static let readActivityEnabledKey = "healthkit_read_activity_enabled"
    static let activityScopeKey = "healthkit_activity_scope"
    /// Opt-in write of the water counter's day total to Health. Off by default:
    /// users of a smart bottle or another water app would get duplicates.
    static let writeWaterEnabledKey = "healthkit_write_water_enabled"
    private static let importedActivityScopeKey = "healthkit_imported_activity_scope"

    /// The user's choice of what counts as activity, workouts until chosen.
    static var activityScope: HealthActivityScope {
        get { storedScope(activityScopeKey) ?? .workouts }
        set { UserDefaults.standard.set(newValue.rawValue, forKey: activityScopeKey) }
    }

    /// What the stored activity calories were last imported with, nil before
    /// the first import. Builds without the choice imported workouts only.
    static var importedActivityScope: HealthActivityScope? {
        get { storedScope(importedActivityScopeKey) ?? (lastSync(activityReadSyncKind) == nil ? nil : .workouts) }
        set { UserDefaults.standard.set(newValue?.rawValue, forKey: importedActivityScopeKey) }
    }

    private static func storedScope(_ key: String) -> HealthActivityScope? {
        UserDefaults.standard.string(forKey: key).flatMap(HealthActivityScope.init(rawValue:))
    }

    /// Health data is encrypted while the device is locked, so a background
    /// read or write fails with `errorDatabaseInaccessible`. That is expected
    /// and retried on the next run — not worth a Sentry event.
    nonisolated static func isProtectedDataInaccessible(_ error: Error) -> Bool {
        let nsError = error as NSError
        return nsError.domain == HKError.errorDomain && nsError.code == HKError.Code.errorDatabaseInaccessible.rawValue
    }

    /// Reports a failed Health call, except the expected locked-device case.
    nonisolated static func reportFailure(_ message: String, _ error: Error) {
        guard !isProtectedDataInaccessible(error) else { return }
        ErrorReporter.captureWarning(message, context: ["reason": ErrorReporter.reason(for: error)])
    }

    private let healthStore = HKHealthStore()
    var isAvailable: Bool {
        HKHealthStore.isHealthDataAvailable()
    }

    var isAuthorized = false

    private let readTypes: Set<HKObjectType> = {
        var types = Set<HKObjectType>()
        if let weight = HKQuantityType.quantityType(forIdentifier: .bodyMass) {
            types.insert(weight)
        }
        return types
    }()

    /// Weight only — nutrition types are authorized per type via
    /// `requestNutritionWriteAuthorization` so permissions stay lazy.
    private let writeTypes: Set<HKSampleType> = {
        var types = Set<HKSampleType>()
        if let weight = HKQuantityType.quantityType(forIdentifier: .bodyMass) {
            types.insert(weight)
        }
        return types
    }()

    /// Read-only authorization — enough to import weights from Health.
    /// Write access is requested separately so users whose scale already
    /// syncs to Health never grant (or get asked to keep) write permission.
    func requestReadAuthorization() async -> Bool {
        guard isAvailable else { return false }
        do {
            try await healthStore.requestAuthorization(toShare: [], read: readTypes)
            isAuthorized = true
            return true
        } catch {
            ErrorReporter.captureWarning("HealthKit read authorization request failed", context: ["reason": ErrorReporter.reason(for: error)])
            return false
        }
    }

    func requestWriteAuthorization() async -> Bool {
        guard isAvailable else { return false }
        do {
            try await healthStore.requestAuthorization(toShare: writeTypes, read: readTypes)
            isAuthorized = true
            return true
        } catch {
            ErrorReporter.captureWarning("HealthKit write authorization request failed", context: ["reason": ErrorReporter.reason(for: error)])
            return false
        }
    }

    // MARK: - Sleep authorization

    /// Sleep permissions are requested per direction and separately from the
    /// weight/nutrition types: each toggle is independently optional and only
    /// the direction the user opted into is ever requested.
    func requestSleepReadAuthorization() async -> Bool {
        guard isAvailable, let sleep = HKCategoryType.categoryType(forIdentifier: .sleepAnalysis) else {
            return false
        }
        do {
            try await healthStore.requestAuthorization(toShare: [], read: [sleep])
            return true
        } catch {
            ErrorReporter.captureWarning("HealthKit sleep read authorization request failed", context: ["reason": ErrorReporter.reason(for: error)])
            return false
        }
    }

    func requestSleepWriteAuthorization() async -> Bool {
        guard isAvailable, let sleep = HKCategoryType.categoryType(forIdentifier: .sleepAnalysis) else {
            return false
        }
        do {
            try await healthStore.requestAuthorization(toShare: [sleep], read: [])
            return true
        } catch {
            ErrorReporter.captureWarning("HealthKit sleep write authorization request failed", context: ["reason": ErrorReporter.reason(for: error)])
            return false
        }
    }

    // MARK: - Activity authorization

    /// Read-only, requested lazily like sleep: workouts plus active energy.
    /// `fetchWorkoutActiveCalories` needs both, `fetchDailyActiveCalories`
    /// the energy alone; asking once keeps a later change of scope silent.
    func requestActivityReadAuthorization() async -> Bool {
        guard isAvailable else { return false }
        let types: Set<HKObjectType> = [HKObjectType.workoutType(), HKQuantityType(.activeEnergyBurned)]
        do {
            try await healthStore.requestAuthorization(toShare: [], read: types)
            return true
        } catch {
            ErrorReporter.captureWarning("HealthKit activity read authorization request failed", context: ["reason": ErrorReporter.reason(for: error)])
            return false
        }
    }

    // MARK: - Weight & sleep write-back

    private static let weightMarkerKey = "healthkit_weight_write_marker"
    private static let sleepMarkerKey = "healthkit_sleep_write_marker"

    static var isWeightWriteEnabled: Bool {
        let defaults = UserDefaults.standard
        return defaults.bool(forKey: syncEnabledKey) && defaults.bool(forKey: writeWeightEnabledKey)
    }

    static var isSleepWriteEnabled: Bool {
        UserDefaults.standard.bool(forKey: writeSleepEnabledKey)
    }

    /// What the app has for one day, for Health to follow.
    struct WriteBack: Equatable {
        let day: String
        /// The day's value, nil where there is none to write.
        let value: String?
        let isLatest: Bool
        /// Edited or deleted since the last write-back.
        let isEdited: Bool
        /// The value came out of Health, where its own source keeps it. Writing
        /// it back would only duplicate it.
        let isInHealth: Bool

        /// Health has no upsert for these samples, so a marker records what was
        /// last written for the newest day and keeps every other save free. It
        /// never goes back to an older day, which a deleted newest day would
        /// otherwise bring up.
        func isNeeded(lastWritten marker: String?) -> Bool {
            if isEdited { return true }
            guard isLatest, value != nil, marker != self.marker else { return false }
            return String((marker ?? "").prefix(day.count)) <= day
        }

        var marker: String {
            "\(day):\(value ?? "deleted")"
        }
    }

    /// Writes the newest weight to Health, or corrects an edited or deleted day
    /// there. Best effort: a failed write forgets the marker, so the next save
    /// retries.
    func writeBack(_ change: WriteBack, weightKg: Double?) async {
        guard Self.isWeightWriteEnabled,
              let day = DateFormatting.date(from: change.day),
              let dayEnd = Calendar.current.date(byAdding: .day, value: 1, to: day)
        else { return }
        let type = HKQuantityType(.bodyMass)
        await apply(
            change,
            sample: weightKg.map {
                HKQuantitySample(
                    type: type,
                    quantity: HKQuantity(unit: .gramUnit(with: .kilo), doubleValue: $0),
                    start: day,
                    end: day
                )
            },
            type: type,
            replacing: HKQuery.predicateForSamples(withStart: day, end: dayEnd, options: .strictStartDate),
            markerKey: Self.weightMarkerKey,
            syncKind: Self.weightWriteSyncKind
        )
    }

    /// The same for a night. One without both times has no `interval` and is
    /// not written: Health needs a real one, and a made-up one would pollute it.
    func writeBack(_ change: WriteBack, interval: DateInterval?) async {
        guard Self.isSleepWriteEnabled,
              let day = DateFormatting.date(from: change.day),
              let dayEnd = Calendar.current.date(byAdding: .day, value: 1, to: day)
        else { return }
        let type = HKCategoryType(.sleepAnalysis)
        await apply(
            change,
            sample: interval.map {
                HKCategorySample(
                    type: type,
                    value: HKCategoryValueSleepAnalysis.asleepUnspecified.rawValue,
                    start: $0.start,
                    end: $0.end
                )
            },
            type: type,
            // A night belongs to the day it ends on.
            replacing: HKQuery.predicateForSamples(withStart: day, end: dayEnd, options: .strictEndDate),
            markerKey: Self.sleepMarkerKey,
            syncKind: Self.sleepWriteSyncKind
        )
    }

    /// Deletes what the app wrote for the day before, then writes the new
    /// sample. An older day gets one only if it had one.
    private func apply(
        _ change: WriteBack,
        sample: HKSample?,
        type: HKSampleType,
        replacing predicate: NSPredicate,
        markerKey: String,
        syncKind: String
    ) async {
        let defaults = UserDefaults.standard
        guard isAvailable, change.isNeeded(lastWritten: defaults.string(forKey: markerKey)) else { return }
        let wasLastWritten = defaults.string(forKey: markerKey)?.hasPrefix(change.day) == true
        do {
            let replaced = try await deleteOwnSamples(of: type, matching: predicate, toReplace: sample != nil)
            if let sample, !change.isInHealth, change.isLatest || replaced > 0 {
                try await healthStore.save(sample)
                Self.markSynced(syncKind)
            }
            if change.isLatest || wasLastWritten {
                defaults.set(change.marker, forKey: markerKey)
            }
        } catch {
            Self.reportFailure("HealthKit write-back failed", error)
            if change.isLatest {
                defaults.removeObject(forKey: markerKey)
            }
        }
    }

    /// How many samples of the app's own it deleted. With a new value to write,
    /// a failed delete counts as none instead of holding that value back, unless
    /// the store is locked and the next save can do both.
    private func deleteOwnSamples(of type: HKSampleType, matching predicate: NSPredicate, toReplace: Bool) async throws -> Int {
        let own = NSCompoundPredicate(andPredicateWithSubpredicates: [
            predicate,
            HKQuery.predicateForObjects(from: HKSource.default()),
        ])
        do {
            return try await healthStore.deleteObjects(of: type, predicate: own)
        } catch {
            guard toReplace, !Self.isProtectedDataInaccessible(error) else { throw error }
            Self.reportFailure("HealthKit sample delete failed", error)
            return 0
        }
    }

    // MARK: - Nutrition

    /// Requests share access for the given nutrient types only — permissions
    /// stay lazy: nothing is asked for until the user enables a type.
    func requestNutritionWriteAuthorization(_ nutrients: [HealthNutrient]) async -> Bool {
        guard isAvailable else { return false }
        var types = Set<HKSampleType>()
        for nutrient in nutrients {
            if let type = nutrient.quantityType {
                types.insert(type)
            }
        }
        guard !types.isEmpty else { return false }
        do {
            try await healthStore.requestAuthorization(toShare: types, read: [])
            return true
        } catch {
            ErrorReporter.captureWarning("HealthKit nutrition write authorization request failed", context: ["reason": ErrorReporter.reason(for: error)])
            return false
        }
    }

    static var isWaterWriteEnabled: Bool {
        UserDefaults.standard.bool(forKey: writeWaterEnabledKey)
    }

    func requestWaterWriteAuthorization() async -> Bool {
        guard isAvailable else { return false }
        do {
            try await healthStore.requestAuthorization(toShare: [HKQuantityType(.dietaryWater)], read: [])
            return true
        } catch {
            ErrorReporter.captureWarning("HealthKit water write authorization request failed", context: ["reason": ErrorReporter.reason(for: error)])
            return false
        }
    }

    /// One figure of a meal, or the day's water counter, on its way to Health.
    struct DietaryAmount: Equatable {
        let key: String
        let identifier: HKQuantityTypeIdentifier
        let unit: HealthNutrientUnit
        let value: Double
        let start: Date
        let end: Date
        let mealType: String?
    }

    /// What replaces everything the app wrote of these types for a day.
    struct DietaryRewrite: Equatable {
        let types: Set<HKQuantityTypeIdentifier>
        let amounts: [DietaryAmount]
    }

    /// The day's meals for the enabled nutrients, and its water. Water is apart
    /// because two figures share the type, what the foods contain and what the
    /// counter says, and because a tap on the counter should not rewrite every
    /// nutrient. The counter is one total per day, at noon.
    nonisolated static func dietaryRewrites(
        date: String,
        entries: [Entry],
        sources: HealthNutrition.Sources,
        nutrients: [HealthNutrient],
        waterMl: Int?,
        writesWaterCounter: Bool
    ) -> (nutrients: DietaryRewrite, water: DietaryRewrite) {
        let meals = HealthNutrition.meals(date: date, entries: entries, sources: sources, keys: Set(nutrients.map(\.key)))
        var amounts: [DietaryAmount] = []
        for meal in meals {
            for nutrient in nutrients {
                guard let value = meal.amounts[nutrient.key] else { continue }
                amounts.append(DietaryAmount(
                    key: nutrient.key,
                    identifier: nutrient.identifier,
                    unit: nutrient.unit,
                    value: value,
                    start: meal.start,
                    end: meal.end,
                    mealType: meal.mealType
                ))
            }
        }
        var types = Set(nutrients.map(\.identifier))
        if writesWaterCounter {
            types.insert(.dietaryWater)
            if let waterMl, waterMl > 0, let day = DateFormatting.date(from: date) {
                let noon = Calendar.current.startOfDay(for: day).addingTimeInterval(12 * 60 * 60)
                amounts.append(DietaryAmount(
                    key: waterCounterKey,
                    identifier: .dietaryWater,
                    unit: .milliliter,
                    value: Double(waterMl),
                    start: noon,
                    end: noon,
                    mealType: nil
                ))
            }
        }
        return (
            DietaryRewrite(
                types: types.subtracting([.dietaryWater]),
                amounts: amounts.filter { $0.identifier != .dietaryWater }
            ),
            DietaryRewrite(
                types: types.intersection([.dietaryWater]),
                amounts: amounts.filter { $0.identifier == .dietaryWater }
            )
        )
    }

    private nonisolated static let waterCounterKey = "waterCounter"

    /// The sync still running: the next one waits for it, so two quick changes
    /// of a day reach Health in order instead of both writing it.
    @ObservationIgnored private var dietarySync: Task<Void, Never>?

    /// Replaces the app's dietary samples for one day with its meals, for every
    /// enabled nutrient type, and the water counter. Failures stay silent,
    /// matching the weight and sleep write-backs.
    func syncNutrition(date: String, entries: [Entry], sources: HealthNutrition.Sources, waterMl: Int?) {
        guard isAvailable else { return }
        let rewrites = Self.dietaryRewrites(
            date: date,
            entries: entries,
            sources: sources,
            nutrients: HealthNutrient.all.filter(\.isEnabled),
            waterMl: waterMl,
            writesWaterCounter: Self.isWaterWriteEnabled
        )
        let previous = dietarySync
        dietarySync = Task {
            await previous?.value
            await apply(rewrites.nutrients, to: date, markerName: date)
            await apply(rewrites.water, to: date, markerName: "\(date)_water")
        }
    }

    /// Delete-then-rewrite keeps Health consistent through edits, deletes and
    /// copies without tracking sample ids.
    private func apply(_ rewrite: DietaryRewrite, to date: String, markerName: String) async {
        guard !rewrite.types.isEmpty, let day = DateFormatting.date(from: date) else { return }

        let calendar = Calendar.current
        let dayStart = calendar.startOfDay(for: day)
        guard let dayEnd = calendar.date(byAdding: .day, value: 1, to: dayStart) else { return }

        // Now also triggered by every day refresh, not just mutations — skip
        // the delete + rewrite when the enabled types and their amounts match
        // what was last written, so routine refreshes don't churn Health.
        let marker = Self.nutritionMarker(rewrite)
        let markerKey = Self.nutritionMarkerKey(markerName)
        if UserDefaults.standard.string(forKey: markerKey) == marker { return }

        let dayPredicate = HKQuery.predicateForSamples(withStart: dayStart, end: dayEnd, options: .strictStartDate)

        // Clear the app's own samples first (other apps' data can't be
        // deleted anyway) so re-syncs replace instead of accumulate.
        for identifier in rewrite.types {
            _ = try? await healthStore.deleteObjects(of: HKQuantityType(identifier), predicate: dayPredicate)
        }
        let samples = rewrite.amounts.map {
            HKQuantitySample(
                type: HKQuantityType($0.identifier),
                quantity: HKQuantity(unit: $0.unit.hkUnit, doubleValue: $0.value),
                start: $0.start,
                end: $0.end,
                metadata: Self.sampleMetadata(mealType: $0.mealType)
            )
        }

        guard !samples.isEmpty else {
            // A day cleared to zero still counts as synced — the deletes above
            // already removed the stale samples.
            Self.storeNutritionMarker(marker, name: markerName, forDate: date)
            return
        }
        do {
            try await healthStore.save(samples)
            Self.storeNutritionMarker(marker, name: markerName, forDate: date)
            for key in Set(rewrite.amounts.map(\.key)) {
                Self.markSynced(Self.nutrientWriteSyncKind(key))
            }
        } catch {
            // Permission denied or Health unavailable — silent by design. The
            // day's samples were already deleted, so drop any stored marker to
            // force a full rewrite on the next sync.
            Self.reportFailure("HealthKit nutrition sync failed", error)
            UserDefaults.standard.removeObject(forKey: markerKey)
        }
    }

    private static func sampleMetadata(mealType: String?) -> [String: Any]? {
        guard let mealType else { return nil }
        return [HKMetadataKeyFoodType: L10n.mealName(mealType)]
    }

    nonisolated static func nutritionMarker(_ rewrite: DietaryRewrite) -> String {
        let types = rewrite.types.map(\.rawValue).sorted().joined(separator: ",")
        let amounts = rewrite.amounts.map {
            let time = "\($0.start.timeIntervalSince1970)-\($0.end.timeIntervalSince1970)"
            return "\($0.mealType ?? ""):\(time):\($0.key)=\($0.value)"
        }
        return HealthNutrition.marker(([types] + amounts).joined(separator: "\n"))
    }

    private static let nutritionMarkerPrefix = "healthkit_nutrition_marker_"
    /// Index of the marker dates currently stored — see `storeNutritionMarker`.
    private static let nutritionMarkerDatesKey = "healthkit_nutrition_marker_dates"

    /// `name` is the day, or the day with a suffix for its water.
    private static func nutritionMarkerKey(_ name: String) -> String {
        nutritionMarkerPrefix + name
    }

    /// Remembers what a day's last successful sync wrote and prunes markers
    /// older than 30 days so UserDefaults doesn't accumulate one key per day
    /// forever. Date keys are yyyy-MM-dd, so string order is date order.
    ///
    /// The live dates are tracked in one array-valued default rather than
    /// found by scanning: `dictionaryRepresentation()` materialises every key
    /// in every domain in the search list, including the whole of
    /// NSGlobalDomain, to delete at most a handful — and this runs after each
    /// successful nutrition sync, so after each entry write and each day refresh.
    private static func storeNutritionMarker(_ marker: String, name: String, forDate date: String) {
        let defaults = UserDefaults.standard
        defaults.set(marker, forKey: nutritionMarkerKey(name))

        var dates = nutritionMarkerDates(defaults)
        if !dates.contains(name) {
            dates.append(name)
        }
        guard let day = DateFormatting.date(from: date),
              let cutoffDay = Calendar.current.date(byAdding: .day, value: -30, to: day)
        else {
            defaults.set(dates, forKey: nutritionMarkerDatesKey)
            return
        }
        let cutoff = DateFormatting.isoString(from: cutoffDay)
        var kept: [String] = []
        for stored in dates {
            if stored < cutoff {
                defaults.removeObject(forKey: nutritionMarkerKey(stored))
            } else {
                kept.append(stored)
            }
        }
        defaults.set(kept, forKey: nutritionMarkerDatesKey)
    }

    /// The index, seeded once from a full scan for installs that predate it —
    /// those markers are only discoverable that way, and only the first time.
    private static func nutritionMarkerDates(_ defaults: UserDefaults) -> [String] {
        if let dates = defaults.stringArray(forKey: nutritionMarkerDatesKey) { return dates }
        let seeded = defaults.dictionaryRepresentation().keys
            .filter { $0.hasPrefix(nutritionMarkerPrefix) }
            .map { String($0.dropFirst(nutritionMarkerPrefix.count)) }
        defaults.set(seeded, forKey: nutritionMarkerDatesKey)
        return seeded
    }

    struct WeightSample {
        let date: Date
        let weightKg: Double
    }

    /// All body-mass samples since the given date, newest first.
    /// Samples written by this app are excluded so write-back can never
    /// echo our own entries back into the app as imports.
    func fetchWeights(since startDate: Date) async throws -> [WeightSample] {
        guard let type = HKQuantityType.quantityType(forIdentifier: .bodyMass) else { return [] }
        let predicate = HKQuery.predicateForSamples(withStart: startDate, end: nil, options: .strictStartDate)
        let sortDescriptor = NSSortDescriptor(key: HKSampleSortIdentifierStartDate, ascending: false)
        let ownBundleId = Bundle.main.bundleIdentifier

        let weights: [WeightSample] = try await withCheckedThrowingContinuation { continuation in
            let query = HKSampleQuery(
                sampleType: type,
                predicate: predicate,
                limit: HKObjectQueryNoLimit,
                sortDescriptors: [sortDescriptor]
            ) { _, samples, error in
                if let error {
                    continuation.resume(throwing: error)
                    return
                }
                let weights = (samples ?? [])
                    .compactMap { $0 as? HKQuantitySample }
                    .filter { $0.sourceRevision.source.bundleIdentifier != ownBundleId }
                    .map { WeightSample(
                        date: $0.startDate,
                        weightKg: $0.quantity.doubleValue(for: .gramUnit(with: .kilo))
                    ) }
                continuation.resume(returning: weights)
            }
            self.healthStore.execute(query)
        }
        Self.markSynced(Self.weightReadSyncKind)
        return weights
    }

    // MARK: - Sleep

    enum SleepStage {
        case inBed
        case asleep
        case awake
    }

    struct SleepSample {
        let start: Date
        let end: Date
        let stage: SleepStage
    }

    /// One aggregated night of sleep, derived from raw Health samples.
    struct SleepNight {
        /// The wake day (yyyy-MM-dd) — the app keys sleep entries by the
        /// morning the night ends on.
        let entryDate: String
        let bedtime: Date
        let wakeTime: Date
        let asleepMinutes: Int
        let wakeUps: Int
        /// Estimated 1–10 quality. Apple's own Sleep Score isn't exposed
        /// through public HealthKit, so this estimates it from duration,
        /// bedtime consistency and awakenings — see `derivedQuality`. It stays
        /// a real, editable rating instead of a flat placeholder.
        let quality: Double
    }

    /// All sleep-analysis samples overlapping the window, oldest first.
    /// Samples written by this app are excluded so write-back can never echo
    /// our own entries back into the app as imports.
    func fetchSleepSamples(since startDate: Date) async throws -> [SleepSample] {
        guard let type = HKCategoryType.categoryType(forIdentifier: .sleepAnalysis) else { return [] }
        let predicate = HKQuery.predicateForSamples(withStart: startDate, end: nil)
        let sortDescriptor = NSSortDescriptor(key: HKSampleSortIdentifierStartDate, ascending: true)
        let ownBundleId = Bundle.main.bundleIdentifier

        let sleepSamples: [SleepSample] = try await withCheckedThrowingContinuation { continuation in
            let query = HKSampleQuery(
                sampleType: type,
                predicate: predicate,
                limit: HKObjectQueryNoLimit,
                sortDescriptors: [sortDescriptor]
            ) { _, samples, error in
                if let error {
                    continuation.resume(throwing: error)
                    return
                }
                let mapped = (samples ?? [])
                    .compactMap { $0 as? HKCategorySample }
                    .filter { $0.sourceRevision.source.bundleIdentifier != ownBundleId }
                    .compactMap { sample -> SleepSample? in
                        guard let stage = Self.stage(for: sample.value) else { return nil }
                        return SleepSample(start: sample.startDate, end: sample.endDate, stage: stage)
                    }
                continuation.resume(returning: mapped)
            }
            self.healthStore.execute(query)
        }
        Self.markSynced(Self.sleepReadSyncKind)
        return sleepSamples
    }

    // MARK: - Activity

    /// Sums each workout's active-energy-burned (kilocalories) by the local
    /// calendar day it started on, for workouts starting in `[from, to]`.
    /// `statistics(for:)` (the modern HKWorkoutBuilder-recorded aggregate) is
    /// tried first; `totalEnergyBurned` is a fallback for workouts that only
    /// carry the older single total. Days with no positive energy are omitted.
    func fetchWorkoutActiveCalories(from startDate: Date, to endDate: Date) async throws -> [String: Int] {
        let activeEnergyType = HKQuantityType(.activeEnergyBurned)
        let predicate = HKQuery.predicateForSamples(withStart: startDate, end: endDate, options: .strictStartDate)
        let sortDescriptor = NSSortDescriptor(key: HKSampleSortIdentifierStartDate, ascending: true)

        let workouts: [HKWorkout] = try await withCheckedThrowingContinuation { continuation in
            let query = HKSampleQuery(
                sampleType: HKObjectType.workoutType(),
                predicate: predicate,
                limit: HKObjectQueryNoLimit,
                sortDescriptors: [sortDescriptor]
            ) { _, samples, error in
                if let error {
                    continuation.resume(throwing: error)
                    return
                }
                continuation.resume(returning: (samples ?? []).compactMap { $0 as? HKWorkout })
            }
            self.healthStore.execute(query)
        }

        var dailyKcal: [String: Int] = [:]
        for workout in workouts {
            let kcal = workout.statistics(for: activeEnergyType)?.sumQuantity()?.doubleValue(for: .kilocalorie())
                ?? workout.totalEnergyBurned?.doubleValue(for: .kilocalorie())
            guard let kcal, kcal > 0 else { continue }
            let day = DateFormatting.isoString(from: workout.startDate)
            dailyKcal[day, default: 0] += Int(kcal.rounded())
        }
        return dailyKcal
    }

    /// The whole active energy (kilocalories) of each local calendar day, the
    /// figure Apple Health shows: the statistics query merges what iPhone and
    /// Watch both recorded. `startDate` has to be the start of a day. Days
    /// without energy are omitted.
    func fetchDailyActiveCalories(from startDate: Date, to endDate: Date) async throws -> [String: Int] {
        // A day earlier, so that a sample running across midnight is split
        // between both days; the extra day itself is incomplete and dropped.
        let queryStart = startDate.adding(days: -1)
        let predicate = HKQuery.predicateForSamples(withStart: queryStart, end: endDate, options: .strictStartDate)
        let dailyKcal: [String: Int] = try await withCheckedThrowingContinuation { continuation in
            let query = HKStatisticsCollectionQuery(
                quantityType: HKQuantityType(.activeEnergyBurned),
                quantitySamplePredicate: predicate,
                options: .cumulativeSum,
                anchorDate: queryStart,
                intervalComponents: DateComponents(day: 1)
            )
            // `@Sendable` keeps the handler off the main actor: HealthKit
            // calls it on a queue of its own.
            query.initialResultsHandler = { @Sendable _, collection, error in
                if let error {
                    continuation.resume(throwing: error)
                    return
                }
                var totals: [String: Int] = [:]
                for day in collection?.statistics() ?? [] where day.startDate >= startDate {
                    let kcal = day.sumQuantity()?.doubleValue(for: .kilocalorie()) ?? 0
                    guard kcal >= 0.5 else { continue }
                    totals[DateFormatting.isoString(from: day.startDate)] = Int(kcal.rounded())
                }
                continuation.resume(returning: totals)
            }
            self.healthStore.execute(query)
        }
        return dailyKcal
    }

    private nonisolated static func stage(for rawValue: Int) -> SleepStage? {
        guard let value = HKCategoryValueSleepAnalysis(rawValue: rawValue) else { return nil }
        switch value {
        case .inBed:
            return .inBed
        case .awake:
            return .awake
        case .asleepUnspecified, .asleepCore, .asleepDeep, .asleepREM:
            return .asleep
        @unknown default:
            return nil
        }
    }

    /// Sleep sessions are split where samples are more than this far apart —
    /// far larger than the gaps inside a recorded night, far smaller than the
    /// distance between a night and an afternoon nap.
    nonisolated static let sessionGapSeconds: TimeInterval = 2 * 60 * 60

    /// Sessions shorter than this are ignored — micro-naps aren't a night.
    nonisolated static let minimumNightMinutes = 30

    // MARK: - Quality estimate

    /// The three components Apple publishes for its Sleep Score, and the
    /// points each contributes out of 100.
    nonisolated static let durationPoints = 50.0
    nonisolated static let consistencyPoints = 30.0
    nonisolated static let interruptionPoints = 20.0

    /// Apple stops deducting duration points once a night reaches 7h50m.
    nonisolated static let targetSleepMinutes = 470

    /// Duration points lost for every two hours slept below the target.
    nonisolated static let durationPenaltyPerTwoHours = 13.0

    /// Interruption points lost per awakening.
    nonisolated static let interruptionPenaltyPerWakeUp = 4.0

    /// Bedtimes within this of the usual one keep full consistency points.
    nonisolated static let bedtimeConsistencyGraceMinutes = 30.0

    /// Past the grace window, consistency points are lost at this rate — a
    /// full hour beyond it costs the whole component.
    nonisolated static let consistencyPenaltyPerMinute = 0.5

    /// Bedtime consistency is only scored once the window holds this many
    /// nights; below that there is no habit to compare against.
    nonisolated static let minimumNightsForConsistency = 3

    /// Estimates a 1–10 quality for an imported night, modelled on the
    /// breakdown Apple publishes for its own Sleep Score: 50 points for
    /// duration, 30 for bedtime consistency, 20 for interruptions. Apple's
    /// score itself isn't readable through public HealthKit (it's a Health-app
    /// metric, not a sample type), so this estimates it from the same inputs
    /// and scales the total onto the 1–10 range the app and the server's
    /// `1..10` CHECK use — a 0 or >10 value would be rejected and the sync op
    /// dropped.
    ///
    /// Duration is deliberately the dominant term. The previous estimate used
    /// sleep efficiency alone, which ignored how long the night actually was
    /// and so scored a three-hour night that happened to be uninterrupted a
    /// perfect 10.
    ///
    /// `bedtimeOffsetMinutes` is how far this night's bedtime sits from the
    /// user's usual one. Pass nil when there isn't enough history to know,
    /// which awards the component in full rather than guessing at it.
    nonisolated static func derivedQuality(
        asleepMinutes: Int,
        wakeUps: Int,
        bedtimeOffsetMinutes: Double? = nil
    ) -> Double {
        let shortfall = max(Double(targetSleepMinutes - asleepMinutes), 0)
        let duration = max(durationPoints - shortfall / 120 * durationPenaltyPerTwoHours, 0)

        let interruptions = max(
            interruptionPoints - Double(max(wakeUps, 0)) * interruptionPenaltyPerWakeUp,
            0
        )

        let consistency: Double
        if let bedtimeOffsetMinutes {
            let excess = max(abs(bedtimeOffsetMinutes) - bedtimeConsistencyGraceMinutes, 0)
            consistency = max(consistencyPoints - excess * consistencyPenaltyPerMinute, 0)
        } else {
            consistency = consistencyPoints
        }

        let clamped = min(max((duration + consistency + interruptions) / 10, 1.0), 10.0)
        return (clamped * 10).rounded() / 10
    }

    /// Groups raw samples into per-night aggregates: samples closer than
    /// `sessionGapSeconds` form a session; each session is keyed by the day it
    /// ends on (the wake day) and the longest session per day wins (the main
    /// night beats naps). Overlapping samples (iPhone + Watch both recording)
    /// are unioned so duration is never double-counted; stage samples count as
    /// asleep while in-bed-only recordings fall back to the in-bed time.
    nonisolated static func nights(from samples: [SleepSample]) -> [SleepNight] {
        let sorted = samples.sorted { $0.start < $1.start }
        var sessions: [[SleepSample]] = []
        for sample in sorted {
            if var current = sessions.last,
               let sessionEnd = current.map(\.end).max(),
               sample.start.timeIntervalSince(sessionEnd) <= sessionGapSeconds
            {
                current.append(sample)
                sessions[sessions.count - 1] = current
            } else {
                sessions.append([sample])
            }
        }

        var bestPerDay: [String: NightAggregate] = [:]
        for session in sessions {
            guard let bedtime = session.map(\.start).min(),
                  let wakeTime = session.map(\.end).max()
            else { continue }

            let asleep = mergedIntervals(session.filter { $0.stage == .asleep })
            let inBed = mergedIntervals(session.filter { $0.stage == .inBed })
            let awake = mergedIntervals(session.filter { $0.stage == .awake })
            let asleepMinutes = asleep.isEmpty ? totalMinutes(of: inBed) : totalMinutes(of: asleep)
            guard asleepMinutes >= minimumNightMinutes else { continue }

            let aggregate = NightAggregate(
                entryDate: DateFormatting.isoString(from: wakeTime),
                bedtime: bedtime,
                wakeTime: wakeTime,
                asleepMinutes: min(asleepMinutes, 1440),
                wakeUps: awake.count
            )
            if let existing = bestPerDay[aggregate.entryDate], existing.asleepMinutes >= aggregate.asleepMinutes {
                continue
            }
            bestPerDay[aggregate.entryDate] = aggregate
        }

        // Quality is scored only once every night in the window is known —
        // bedtime consistency compares each night against the others.
        let aggregates = bestPerDay.values.sorted { $0.wakeTime < $1.wakeTime }
        let usualBedtime = typicalBedtimeMinutes(of: aggregates)
        return aggregates.map { aggregate in
            SleepNight(
                entryDate: aggregate.entryDate,
                bedtime: aggregate.bedtime,
                wakeTime: aggregate.wakeTime,
                asleepMinutes: aggregate.asleepMinutes,
                wakeUps: aggregate.wakeUps,
                quality: derivedQuality(
                    asleepMinutes: aggregate.asleepMinutes,
                    wakeUps: aggregate.wakeUps,
                    bedtimeOffsetMinutes: usualBedtime.map {
                        bedtimeOffset(of: aggregate.bedtime, from: $0)
                    }
                )
            )
        }
    }

    /// A night before its quality is scored.
    private struct NightAggregate {
        let entryDate: String
        let bedtime: Date
        let wakeTime: Date
        let asleepMinutes: Int
        let wakeUps: Int
    }

    /// The user's usual bedtime as minutes since midnight, averaged around the
    /// clock face so bedtimes either side of midnight (23:40 and 00:20)
    /// average to midnight rather than to midday. Nil when the window holds
    /// too few nights to call anything usual.
    private nonisolated static func typicalBedtimeMinutes(of nights: [NightAggregate]) -> Double? {
        guard nights.count >= minimumNightsForConsistency else { return nil }
        var x = 0.0
        var y = 0.0
        for night in nights {
            let angle = minutesOfDay(night.bedtime) / 1440 * 2 * .pi
            x += cos(angle)
            y += sin(angle)
        }
        // Bedtimes spread evenly around the clock cancel out, leaving no
        // meaningful average to compare against.
        guard x != 0 || y != 0 else { return nil }
        let minutes = atan2(y, x) / (2 * .pi) * 1440
        return minutes < 0 ? minutes + 1440 : minutes
    }

    private nonisolated static func minutesOfDay(_ date: Date) -> Double {
        let components = Calendar.current.dateComponents([.hour, .minute], from: date)
        return Double((components.hour ?? 0) * 60 + (components.minute ?? 0))
    }

    /// How far a bedtime sits from the usual one, taking the short way around
    /// the clock so 23:50 against 00:10 is 20 minutes, not 1420.
    private nonisolated static func bedtimeOffset(of bedtime: Date, from usual: Double) -> Double {
        let difference = (minutesOfDay(bedtime) - usual).truncatingRemainder(dividingBy: 1440)
        if difference > 720 { return difference - 1440 }
        if difference < -720 { return difference + 1440 }
        return difference
    }

    /// Overlapping or touching intervals merged into disjoint ones.
    private nonisolated static func mergedIntervals(_ samples: [SleepSample]) -> [(start: Date, end: Date)] {
        let sorted = samples.sorted { $0.start < $1.start }
        var merged: [(start: Date, end: Date)] = []
        for sample in sorted {
            if let last = merged.last, sample.start <= last.end {
                if sample.end > last.end {
                    merged[merged.count - 1].end = sample.end
                }
            } else {
                merged.append((sample.start, sample.end))
            }
        }
        return merged
    }

    /// Truncated rather than rounded: Apple Health drops the leftover seconds
    /// when it shows whole minutes slept, and rounding made the app read a
    /// minute longer than Health for the same night.
    private nonisolated static func totalMinutes(of intervals: [(start: Date, end: Date)]) -> Int {
        let seconds = intervals.reduce(0.0) { $0 + $1.end.timeIntervalSince($1.start) }
        return Int(seconds / 60)
    }

    func fetchLatestWeight() async throws -> Double? {
        guard let type = HKQuantityType.quantityType(forIdentifier: .bodyMass) else { return nil }
        let sortDescriptor = NSSortDescriptor(key: HKSampleSortIdentifierStartDate, ascending: false)

        return try await withCheckedThrowingContinuation { continuation in
            let query = HKSampleQuery(
                sampleType: type,
                predicate: nil,
                limit: 1,
                sortDescriptors: [sortDescriptor]
            ) { _, samples, error in
                if let error {
                    continuation.resume(throwing: error)
                    return
                }
                guard let sample = samples?.first as? HKQuantitySample else {
                    continuation.resume(returning: nil)
                    return
                }
                let kg = sample.quantity.doubleValue(for: .gramUnit(with: .kilo))
                continuation.resume(returning: kg)
            }
            self.healthStore.execute(query)
        }
    }

    // MARK: - Last-synced timestamps

    /// Timestamp kinds — one per data type and direction, shown on the Apple
    /// Health settings page.
    static let weightReadSyncKind = "read_bodyMass"
    static let weightWriteSyncKind = "write_bodyMass"
    static let sleepReadSyncKind = "read_sleepAnalysis"
    static let sleepWriteSyncKind = "write_sleepAnalysis"
    static let activityReadSyncKind = "read_activeEnergyBurned"

    static let waterWriteSyncKind = nutrientWriteSyncKind(waterCounterKey)

    static func nutrientWriteSyncKind(_ key: String) -> String {
        "write_\(key)"
    }

    /// When the given data type last synced successfully, or nil if it never
    /// has.
    static func lastSync(_ kind: String) -> Date? {
        let timestamp = UserDefaults.standard.double(forKey: "healthkit_last_sync_\(kind)")
        guard timestamp > 0 else { return nil }
        return Date(timeIntervalSince1970: timestamp)
    }

    static func markSynced(_ kind: String) {
        UserDefaults.standard.set(Date().timeIntervalSince1970, forKey: "healthkit_last_sync_\(kind)")
    }

    /// True when any Health sync toggle (weight, sleep, activity, water or a nutrient) is on —
    /// the app-side definition of "connected".
    static var isAnySyncEnabled: Bool {
        let defaults = UserDefaults.standard
        return defaults.bool(forKey: syncEnabledKey)
            || defaults.bool(forKey: writeWeightEnabledKey)
            || defaults.bool(forKey: readSleepEnabledKey)
            || defaults.bool(forKey: writeSleepEnabledKey)
            || defaults.bool(forKey: readActivityEnabledKey)
            || defaults.bool(forKey: writeWaterEnabledKey)
            || HealthNutrient.anyEnabled
    }
}
