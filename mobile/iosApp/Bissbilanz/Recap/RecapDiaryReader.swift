import Foundation
import SwiftData

/// Reads a year of the diary on the device, the counterpart of the server's
/// `gatherRecapInput`. On a background context: a year of entries is too much
/// to decode on the main actor.
@ModelActor
actor RecapDiaryReader {
    private static let defaultWaterGoalMl = 2000

    /// Detached so the actor, and with it every fetch, is created off the
    /// main actor (see `RecentFoodsReader`).
    static func loggedDaysPerYear(container: ModelContainer) async throws -> [Int: Int] {
        try await Task.detached(priority: .userInitiated) {
            try await RecapDiaryReader(modelContainer: container).loggedDaysPerYear()
        }.value
    }

    static func gather(
        container: ModelContainer,
        year: Int,
        timeZone: String,
        fasts: [FastingSession]
    ) async throws -> RecapInput {
        try await Task.detached(priority: .userInitiated) {
            try await RecapDiaryReader(modelContainer: container).gather(year: year, timeZone: timeZone, fasts: fasts)
        }.value
    }

    func loggedDaysPerYear() throws -> [Int: Int] {
        let start = "\(RecapCalendar.firstYear)-01-01"
        var descriptor = FetchDescriptor<LocalEntry>(predicate: #Predicate { $0.date >= start })
        descriptor.propertiesToFetch = [\.date]
        let days = try Set(modelContext.fetch(descriptor).map(\.date))
        return days.reduce(into: [:]) { counts, day in
            if let year = Int(day.prefix(4)) { counts[year, default: 0] += 1 }
        }
    }

    func gather(year: Int, timeZone: String, fasts: [FastingSession]) throws -> RecapInput {
        let from = "\(year)-01-01"
        let to = "\(year)-12-31"
        let entries = try loggedEntries(from: from, to: to)
        let preferences = try modelContext.fetch(FetchDescriptor<LocalPreferences>()).first?.toPreferences()
        return try RecapInput(
            year: year,
            timeZone: timeZone,
            waterGoalMl: preferences?.waterGoalMl ?? Self.defaultWaterGoalMl,
            earlier: earlier(before: from),
            entries: entries.map { Self.item($0.entry, date: $0.date) },
            weights: weights(from: from, to: to),
            sleep: sleep(from: from, to: to),
            supplements: supplements(from: from, to: to, entries: entries),
            water: water(from: from, to: to),
            fasts: Self.finished(fasts, around: year)
        )
    }

    // MARK: - Food

    private struct LoggedEntry {
        let date: String
        let entry: Entry

        var order: (String, String, String) {
            (date, entry.createdAt ?? entry.eatenAt ?? "", entry.id)
        }
    }

    private func loggedEntries(from: String, to: String) throws -> [LoggedEntry] {
        let descriptor = FetchDescriptor<LocalEntry>(predicate: #Predicate { $0.date >= from && $0.date <= to })
        return try modelContext.fetch(descriptor)
            .compactMap { row in row.toEntry().map { LoggedEntry(date: row.date, entry: $0) } }
            .sorted { $0.order < $1.order }
    }

    private func earlier(before start: String) throws -> RecapInput.Earlier {
        var descriptor = FetchDescriptor<LocalEntry>(predicate: #Predicate { $0.date < start })
        descriptor.propertiesToFetch = [\.date, \.foodId, \.recipeId]
        let rows = try modelContext.fetch(descriptor)
        let foods = Set(rows.compactMap { Self.itemKey(foodId: $0.foodId, recipeId: $0.recipeId, name: nil) })
        return RecapInput.Earlier(days: Set(rows.map(\.date)).count, foods: foods.sorted())
    }

    private static func item(_ entry: Entry, date: String) -> RecapInput.Item {
        let name = entry.foodName ?? entry.quickName
        return RecapInput.Item(
            date: date,
            meal: entry.mealType,
            food: itemKey(foodId: entry.foodId, recipeId: entry.recipeId, name: name),
            name: name,
            calories: entry.totalCalories,
            protein: entry.totalProtein,
            carbs: entry.totalCarbs,
            fat: entry.totalFat,
            fiber: entry.totalFiber,
            eatenAt: entry.eatenAt,
            supplement: entry.supplementId != nil
        )
    }

    private static func itemKey(foodId: String?, recipeId: String?, name: String?) -> String? {
        if let foodId { return "food:\(foodId)" }
        if let recipeId { return "recipe:\(recipeId)" }
        guard let name, !name.isEmpty else { return nil }
        return "quick:\(name.trimmingCharacters(in: .whitespacesAndNewlines).lowercased())"
    }

    // MARK: - Body and habits

    private func weights(from: String, to: String) throws -> [RecapInput.Weight] {
        let descriptor = FetchDescriptor<LocalWeightEntry>(
            predicate: #Predicate { $0.entryDate >= from && $0.entryDate <= to }
        )
        let rows = try modelContext.fetch(descriptor)
            .sorted { ($0.entryDate, $0.loggedAt ?? "") < ($1.entryDate, $1.loggedAt ?? "") }
            .map { RecapInput.Weight(date: $0.entryDate, kg: $0.weightKg) }
        return Self.lastPerDay(rows, day: \.date)
    }

    private func sleep(from: String, to: String) throws -> [RecapInput.Night] {
        let descriptor = FetchDescriptor<LocalSleepEntry>(
            predicate: #Predicate { $0.entryDate >= from && $0.entryDate <= to }
        )
        let nights = try modelContext.fetch(descriptor)
            .compactMap { $0.toSleepEntry() }
            .sorted { ($0.entryDate, $0.loggedAt ?? "") < ($1.entryDate, $1.loggedAt ?? "") }
        return Self.lastPerDay(nights, day: \.entryDate)
            .filter { $0.durationMinutes > 0 }
            .map {
                RecapInput.Night(
                    date: $0.entryDate,
                    minutes: $0.durationMinutes,
                    bedtime: $0.bedtime,
                    wakeTime: $0.wakeTime
                )
            }
    }

    private func supplements(
        from: String,
        to: String,
        entries: [LoggedEntry]
    ) throws -> [RecapInput.Supplement] {
        var names: [String: String] = [:]
        for row in try modelContext.fetch(FetchDescriptor<LocalSupplement>()) {
            names[row.id] = row.name
        }
        let logs = FetchDescriptor<LocalSupplementLog>(predicate: #Predicate { $0.date >= from && $0.date <= to })
        var taken: [String: Set<String>] = [:]
        for row in try modelContext.fetch(logs) {
            taken[row.date, default: []].insert(row.supplementId)
        }
        for logged in entries {
            if let id = logged.entry.supplementId { taken[logged.date, default: []].insert(id) }
        }
        return taken.keys.sorted().flatMap { date in
            (taken[date] ?? []).sorted().compactMap { id in
                names[id].map { RecapInput.Supplement(date: date, name: $0) }
            }
        }
    }

    private func water(from: String, to: String) throws -> [RecapInput.Water] {
        let descriptor = FetchDescriptor<LocalDayProperties>(
            predicate: #Predicate { $0.date >= from && $0.date <= to },
            sortBy: [SortDescriptor(\.date), SortDescriptor(\.modifiedAt)]
        )
        let days = try modelContext.fetch(descriptor).map { row in
            RecapInput.Water(date: row.date, ml: row.toDayProperties()?.waterMl ?? 0)
        }
        return Self.lastPerDay(days, day: \.date).filter { $0.ml > 0 }
    }

    /// The page decides which fasts belong to the year, so its neighbours come along.
    private static func finished(_ fasts: [FastingSession], around year: Int) -> [RecapInput.Fast] {
        fasts
            .compactMap { fast in
                fast.endedAt.map {
                    RecapInput.Fast(
                        startedAt: DateFormatting.isoDateTimeString(from: fast.startedAt),
                        endedAt: DateFormatting.isoDateTimeString(from: $0)
                    )
                }
            }
            .filter { fast in Int(fast.endedAt.prefix(4)).map { abs($0 - year) <= 1 } ?? false }
            .sorted { $0.endedAt < $1.endedAt }
    }

    /// `rows` sorted by day; the last one of each day is kept.
    private static func lastPerDay<Row>(_ rows: [Row], day: (Row) -> String) -> [Row] {
        var kept: [Row] = []
        for row in rows {
            if let last = kept.last, day(last) == day(row) { kept.removeLast() }
            kept.append(row)
        }
        return kept
    }
}
