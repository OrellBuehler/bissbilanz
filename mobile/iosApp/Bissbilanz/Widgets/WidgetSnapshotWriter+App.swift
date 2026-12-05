import Foundation
import SwiftData
import WidgetKit

/// App-only half of `WidgetSnapshotWriter` (PhoneShared/Widgets/WidgetSnapshotWriter.swift):
/// the parts that depend on `L10n` (`UserDefaults.standard`, unreachable from
/// the widget extension) and `PhoneWatchConnectivity` (`WCSession`, which
/// Apple's WatchConnectivity docs prohibit using from app extensions). The
/// widget extension's `QuickAddFoodIntent` calls the portable
/// `buildSnapshot(context:localeCode:)`/`saveAndReload(_:)` directly instead.
extension WidgetSnapshotWriter {
    private static var pendingTask: Task<Void, Never>?

    /// How far back the watch payload looks. Both builders below sit behind
    /// every repository `save()` (via `scheduleUpdate`) and run again on every
    /// foreground activation — and for a daily-use tracker the entry table
    /// only grows, so an unwindowed scan gets slower every day the app is
    /// used. A custom meal type unused for three months drops off
    /// the watch picker until it is logged again, which is the intended
    /// trade: the picker is "what you actually log", not "what you ever did".
    private nonisolated static let mealTypeWindowDays = 90
    private nonisolated static let recentsWindowDays = 30
    /// Upper bound on rows examined for the recents list, so a dense window
    /// costs no more than a sparse one. Ten distinct foods are found well
    /// inside this.
    private nonisolated static let recentsScanLimit = 300

    /// Whether the debounced refresh below actually runs. Off under XCTest.
    ///
    /// The debounce puts the fetch 500 ms after the `save()` that scheduled it
    /// — long after the test that owned the store returned, so its per-test
    /// in-memory container is gone and fetching through it traps inside
    /// SwiftData (EXC_BREAKPOINT), killing the whole test host. That was the
    /// nondeterministic "Restarting after unexpected exit" that kept the suite
    /// off the CI gate (issue #501): one test schedules the task, whichever
    /// test happens to be running 500 ms later dies with it, so the victim
    /// drifted every run and never looked related to any one test.
    ///
    /// Both signals are needed: the environment variable is set on the test
    /// host from launch (the app's own activation refresh runs that early),
    /// while the XCTest class only exists once the bundle is injected.
    /// Nothing in the suite asserts on the snapshot, and `write(context:)`
    /// stays callable directly for anything that wants it synchronously.
    private static let isRunningTests =
        ProcessInfo.processInfo.environment["XCTestConfigurationFilePath"] != nil
            || NSClassFromString("XCTestCase") != nil

    /// Downloads the images the snapshot's favorites reference into
    /// `LocalImageStore`, answering whether anything new landed there. Set once
    /// at launch (`BissbilanzApp.init`) because the widget extension compiles
    /// the portable half of this type but has neither `BissbilanzAPI` nor any
    /// business fetching — it renders favorites off whatever is already on
    /// disk, which is exactly what this puts there.
    static var warmFavoriteImages: (@MainActor ([String]) async -> Bool)?

    static func scheduleUpdate(context: ModelContext) {
        guard !isRunningTests else { return }
        pendingTask?.cancel()
        let container = context.container
        pendingTask = Task {
            try? await Task.sleep(for: .milliseconds(500))
            guard !Task.isCancelled else { return }
            await publish(container: container)
        }
    }

    /// Builds off the main actor (see `WidgetSnapshotBuilder`), then persists
    /// the snapshot and pushes the watch state. The reads happen on a fresh
    /// background context over the same store, so callers must have saved
    /// first — every repository does before scheduling.
    static func publish(container: ModelContainer) async {
        let built = await build(container: container, priority: .utility)
        saveAndReload(built.snapshot)
        // Awaited: in a background pull this activates the watch session
        // first, and the run must not end before the state has left.
        await PhoneWatchConnectivity.shared.sendState(built.watchState)
        // After the snapshot, not before: the widgets should show the new
        // totals immediately rather than wait on a download, and a favorite
        // whose picture arrives a moment later gets a second reload.
        await warmImages(of: built.snapshot)
    }

    /// Builds the snapshot and the watch state on a background context,
    /// without persisting or pushing either — `publish` does that, and the
    /// watch handlers use it to answer a request with fresh state.
    ///
    /// Detached on purpose: a `@ModelActor` runs its work on whichever
    /// executor it was *created* on, and every caller here runs on the main
    /// actor. Created inline, the "background" builder did all its fetches on
    /// the main thread after all — the same watchdog hang (Sentry
    /// BISSBILANZ-3H, `watchRecents`, on a build that already shipped the
    /// builder). A detached task creates the actor off main, so its executor
    /// is off main too.
    static func build(
        container: ModelContainer,
        priority: TaskPriority = .userInitiated
    ) async -> (snapshot: WidgetSnapshot, watchState: WatchState) {
        let localeCode = L10n.currentLocale.rawValue
        return await Task.detached(priority: priority) {
            await WidgetSnapshotBuilder(modelContainer: container).build(localeCode: localeCode)
        }.value
    }

    /// Fetches any of the snapshot favorites' images the device does not hold
    /// yet, and reloads the widgets when that changed what they can render.
    private static func warmImages(of snapshot: WidgetSnapshot) async {
        guard !isRunningTests, let warm = warmFavoriteImages else { return }
        let urls = snapshot.favorites.compactMap(\.imageUrl)
        guard !urls.isEmpty, await warm(urls) else { return }
        WidgetCenter.shared.reloadAllTimelines()
    }

    /// Synchronous, main-context variant of `publish` for callers that already
    /// hold the main context and need the snapshot written before they return.
    static func write(context: ModelContext) {
        let localeCode = L10n.currentLocale.rawValue
        let snapshot = buildSnapshot(context: context, localeCode: localeCode)
        saveAndReload(snapshot)
        let watchState = buildWatchState(context: context, snapshot: snapshot, localeCode: localeCode)
        Task { await PhoneWatchConnectivity.shared.sendState(watchState) }
    }

    /// Assembles the watch payload: the widget snapshot plus what the watch's
    /// tabs need that the widgets don't — the meal-type list, a recents list,
    /// the weight glance (latest + 7-day delta) and last night's sleep.
    nonisolated static func buildWatchState(
        context: ModelContext,
        snapshot: WidgetSnapshot? = nil,
        localeCode: String = L10n.currentLocale.rawValue
    ) -> WatchState {
        let snapshot = snapshot ?? buildSnapshot(context: context, localeCode: localeCode)
        return WatchState(
            snapshot: snapshot,
            mealTypes: mealTypes(context: context),
            recents: watchRecents(context: context),
            weight: watchWeight(context: context),
            sleep: watchSleep(context: context),
            privateCloudComputeEnabled: PrivateCloudComputeSettings.isEnabled
        )
    }

    /// Latest weight plus the 7-day change (see `sevenDayWeightDelta`), computed
    /// from the local weight history so it works offline and in Local mode.
    private nonisolated static func watchWeight(context: ModelContext) -> WatchWeightInfo {
        var descriptor = FetchDescriptor<LocalWeightEntry>(
            sortBy: [SortDescriptor(\.entryDate, order: .reverse)]
        )
        descriptor.fetchLimit = 60
        let rows = (try? context.fetch(descriptor)) ?? []
        guard let latest = rows.first else { return .empty }
        return WatchWeightInfo(
            latestKg: latest.weightKg,
            latestDate: latest.entryDate,
            delta7dKg: sevenDayWeightDelta(
                latestDate: latest.entryDate,
                latestKg: latest.weightKg,
                history: rows.map { (date: $0.entryDate, kg: $0.weightKg) }
            )
        )
    }

    /// The latest weight minus the one about a week before it — the same
    /// definition Wear OS uses, so both watches show the same number for the
    /// same log.
    ///
    /// The comparison entry is the one closest to seven days before the latest
    /// entry, within three days either way, because daily weigh-ins are not
    /// guaranteed; a tie goes to the older one, so the span is never short of
    /// a week. `nil` when nothing falls in that window — an entry from months
    /// back is not a 7-day trend.
    nonisolated static func sevenDayWeightDelta(
        latestDate: String,
        latestKg: Double,
        history: [(date: String, kg: Double)]
    ) -> Double? {
        let calendar = Calendar.current
        guard let latestDay = DateFormatting.date(from: latestDate),
              let target = calendar.date(byAdding: .day, value: -7, to: latestDay)
        else { return nil }
        let candidates = history.compactMap { row -> (day: Date, distance: Int, kg: Double)? in
            guard let day = DateFormatting.date(from: row.date),
                  let offset = calendar.dateComponents([.day], from: target, to: day).day,
                  abs(offset) <= 3
            else { return nil }
            return (day, abs(offset), row.kg)
        }
        let reference = candidates.min { lhs, rhs in
            lhs.distance != rhs.distance ? lhs.distance < rhs.distance : lhs.day < rhs.day
        }
        return reference.map { latestKg - $0.kg }
    }

    /// Last night's sleep (the most recent entry), or `nil` when none is logged.
    /// Decoded through `toSleepEntry()` so the decimal quality is preserved (the
    /// index column is an `Int`).
    private nonisolated static func watchSleep(context: ModelContext) -> WatchSleepInfo? {
        var descriptor = FetchDescriptor<LocalSleepEntry>(
            sortBy: [SortDescriptor(\.entryDate, order: .reverse)]
        )
        descriptor.fetchLimit = 1
        guard let entry = (try? context.fetch(descriptor))?.first?.toSleepEntry() else { return nil }
        return WatchSleepInfo(
            date: entry.entryDate,
            durationMinutes: entry.durationMinutes,
            quality: entry.quality
        )
    }

    /// Server-driven meal types, learned from the synced log: the standard set
    /// first, then any custom meal types the user has actually logged. Never a
    /// hardcoded-only list, so custom server meal types reach the watch — and,
    /// since `LogFoodForm` reads the same list, the phone's log form too.
    nonisolated static func mealTypes(context: ModelContext) -> [String] {
        let cutoff = DateFormatting.isoString(from: Date().adding(days: -mealTypeWindowDays))
        let entries = (try? context.fetch(
            FetchDescriptor<LocalEntry>(predicate: #Predicate { $0.date >= cutoff })
        )) ?? []
        // Compare case-insensitively: optimistic, not-yet-synced entries can still
        // carry a client's lowercase casing, and we don't want those reappearing
        // as phantom "custom" duplicates of the standard set.
        let standardKeys = Set(standardMealTypes.map { $0.lowercased() })
        let custom = Set(entries.map(\.mealType))
            .filter { !standardKeys.contains($0.lowercased()) }
            .sorted()
        return standardMealTypes + custom
    }

    /// Recently logged foods and recipes (most recent first), derived from the
    /// local entry log the same way the in-app recents list is.
    private nonisolated static func watchRecents(context: ModelContext, limit: Int = 10) -> [WatchFoodRef] {
        // Read off the typed columns instead of decoding `jsonData`: `foodName`
        // and `calories` are stored already coalesced with their `quick*`
        // counterparts (and, for a recipe entry, the recipe's per-serving name/
        // calories — see `Entry`'s server shape), so `displayName`/`totalCalories`
        // add nothing here. That drops the per-entry JSON decode this used to pay
        // on every save.
        //
        // Ordering is by day, descending, which loses the intra-day precision
        // `createdAt` gave — the only reason the decode existed. Within a
        // single day the order is the store's, which for a "recently logged"
        // list is close enough to not be worth a decode per row.
        let cutoff = DateFormatting.isoString(from: Date().adding(days: -recentsWindowDays))
        var descriptor = FetchDescriptor<LocalEntry>(
            predicate: #Predicate { ($0.foodId != nil || $0.recipeId != nil) && $0.date >= cutoff },
            sortBy: [SortDescriptor(\.date, order: .reverse)]
        )
        descriptor.fetchLimit = recentsScanLimit

        var seenIds: Set<String> = []
        var recents: [WatchFoodRef] = []
        for row in (try? context.fetch(descriptor)) ?? [] {
            guard let refId = row.recipeId ?? row.foodId, seenIds.insert(refId).inserted else { continue }
            recents.append(WatchFoodRef(
                id: refId,
                name: row.foodName ?? "Unknown",
                calories: row.calories,
                isRecipe: row.recipeId != nil
            ))
            if recents.count == limit { break }
        }
        return recents
    }
}
