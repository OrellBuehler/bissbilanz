import Foundation

/// What the Apple Health import took over, by day and kept on this phone.
/// Without it a day the user deleted looks like one that was never imported,
/// and a value they edited like one that was corrected in Health.
enum HealthImportLedger {
    enum Kind: String, CaseIterable {
        case weight, sleep
    }

    struct Reading: Codable, Equatable {
        /// The imported value (`weightValue`, `nightValue`), nil once the user
        /// deleted the day.
        var value: String?
        /// A night's estimated quality, which the user may change on its own.
        var quality: Double?
        /// When the reading was taken, or the day deleted.
        var at: Date
    }

    /// Longer than an import looks back (`HealthKitImporter.importWindowDays`).
    private static let keptDays = -100

    static func readings(_ kind: Kind) -> [String: Reading] {
        guard let data = UserDefaults.standard.data(forKey: key(kind)) else { return [:] }
        return (try? JSONDecoder().decode([String: Reading].self, from: data)) ?? [:]
    }

    /// Nil forgets the day.
    static func record(_ reading: Reading?, on day: String, _ kind: Kind) {
        var all = readings(kind)
        all[day] = reading
        store(all, kind)
    }

    /// Days the user deleted: the readings Health has for them so far stay out.
    static func dismiss(_ days: Set<String>, _ kind: Kind, at date: Date = Date()) {
        guard !days.isEmpty else { return }
        var all = readings(kind)
        for day in days {
            all[day] = Reading(at: date)
        }
        store(all, kind)
    }

    static func clear() {
        for kind in Kind.allCases {
            UserDefaults.standard.removeObject(forKey: key(kind))
        }
    }

    /// A weight as it is compared with the ledger: two decimals, as imported.
    static func weightValue(_ weightKg: Double) -> String {
        "\((weightKg * 100).rounded() / 100)"
    }

    /// A night's measured figures. The times are compared as instants, since
    /// the server writes them differently than the app.
    static func nightValue(bedtime: String?, wakeTime: String?, minutes: Int, wakeUps: Int?) -> String {
        intervalValue(bedtime: bedtime, wakeTime: wakeTime) + "\(minutes)|\(wakeUps.map(String.init) ?? "-")"
    }

    /// The start of a `nightValue`: when the night began and ended.
    static func intervalValue(bedtime: String?, wakeTime: String?) -> String {
        [bedtime, wakeTime].map { time -> String in
            let instant = time.flatMap(DateFormatting.isoDateTime(from:))
            return (instant.map { String(Int($0.timeIntervalSince1970)) } ?? "-") + "|"
        }.joined()
    }

    private static func key(_ kind: Kind) -> String {
        "healthkit_import_ledger_\(kind.rawValue)"
    }

    private static func store(_ readings: [String: Reading], _ kind: Kind) {
        let oldest = DateFormatting.isoString(from: Date().adding(days: keptDays))
        let kept = readings.filter { $0.key >= oldest }
        UserDefaults.standard.set(try? JSONEncoder().encode(kept), forKey: key(kind))
    }
}
