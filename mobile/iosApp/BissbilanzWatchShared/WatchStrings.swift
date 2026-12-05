import Foundation

/// Minimal watch-side localization keyed off the synced snapshot's locale
/// code, so the watch app and complication follow the in-app language. The
/// watch targets can't read the phone app's `UserDefaults.standard`, so the
/// language rides along in the synced state (mirrors the widgets'
/// `WidgetStrings`).
struct WatchStrings {
    let localeCode: String

    private var isGerman: Bool {
        localeCode == "de"
    }

    var locale: Locale {
        Locale(identifier: localeCode)
    }

    var calories: String {
        isGerman ? "Kalorien" : "Calories"
    }

    var protein: String {
        isGerman ? "Eiweiß" : "Protein"
    }

    var carbs: String {
        isGerman ? "KH" : "Carbs"
    }

    var fat: String {
        isGerman ? "Fett" : "Fat"
    }

    var fiber: String {
        isGerman ? "Ballast." : "Fiber"
    }

    var kcal: String {
        "kcal"
    }

    var kcalLeft: String {
        isGerman ? "kcal übrig" : "kcal left"
    }

    var kcalOver: String {
        isGerman ? "kcal zu viel" : "kcal over"
    }

    /// The word under the complication gauge's figure.
    var left: String {
        isGerman ? "übrig" : "left"
    }

    var over: String {
        isGerman ? "zu viel" : "over"
    }

    /// Read out on a complication whose figures are over a day old.
    var notUpdatedForADay: String {
        isGerman ? "Seit über einem Tag nicht aktualisiert" : "Not updated for over a day"
    }

    /// Column labels over the macro bars, as on Wear OS.
    var proteinShort: String {
        "P"
    }

    var carbsShort: String {
        isGerman ? "K" : "C"
    }

    var fatShort: String {
        "F"
    }

    var fiberShort: String {
        isGerman ? "Ba" : "Fb"
    }

    var decrease: String {
        isGerman ? "Weniger" : "Decrease"
    }

    var increase: String {
        isGerman ? "Mehr" : "Increase"
    }

    /// "1640 / 2200 kcal".
    func calorieProgress(_ eaten: Double, _ goal: Double) -> String {
        "\(integer(eaten)) / \(integer(goal)) kcal"
    }

    /// "P 118 · C 168 · F 54" / "P 118 · K 168 · F 54".
    func macroLine(protein: Double, carbs: Double, fat: Double) -> String {
        "\(proteinShort) \(integer(protein)) · \(carbsShort) \(integer(carbs)) · \(fatShort) \(integer(fat))"
    }

    var today: String {
        isGerman ? "Heute" : "Today"
    }

    var log: String {
        isGerman ? "Eintragen" : "Log"
    }

    var favorites: String {
        isGerman ? "Favoriten" : "Favorites"
    }

    var recents: String {
        isGerman ? "Zuletzt" : "Recents"
    }

    var meal: String {
        isGerman ? "Mahlzeit" : "Meal"
    }

    var servings: String {
        isGerman ? "Portionen" : "Servings"
    }

    /// Nothing has ever arrived from the iPhone.
    var noData: String {
        isGerman ? "Keine Daten — App auf dem iPhone öffnen" : "No data — open the app on your iPhone"
    }

    var noFavorites: String {
        isGerman ? "Noch keine Favoriten" : "No favorites yet"
    }

    var nothingLogged: String {
        isGerman ? "Noch nichts eingetragen" : "Nothing logged yet"
    }

    var weight: String {
        isGerman ? "Gewicht" : "Weight"
    }

    var sleep: String {
        isGerman ? "Schlaf" : "Sleep"
    }

    var lastNight: String {
        isGerman ? "Letzte Nacht" : "Last night"
    }

    var quality: String {
        isGerman ? "Qualität" : "Quality"
    }

    var byMeal: String {
        isGerman ? "Nach Mahlzeit" : "By meal"
    }

    var sevenDayTrend: String {
        isGerman ? "7-Tage-Trend" : "7-day trend"
    }

    var noWeight: String {
        isGerman ? "Noch kein Gewicht" : "No weight logged yet"
    }

    var noSleep: String {
        isGerman ? "Noch kein Schlaf" : "No sleep logged yet"
    }

    var logged: String {
        isGerman ? "Eingetragen" : "Logged"
    }

    var logFailed: String {
        isGerman ? "Konnte nicht gespeichert werden" : "Could not save your log"
    }

    /// Logs queued on the watch that the iPhone doesn't have yet.
    func pendingLogs(_ count: Int) -> String {
        if isGerman {
            return count == 1 ? "1 Eintrag wartet auf das iPhone" : "\(count) Einträge warten auf das iPhone"
        }
        return count == 1 ? "1 log waiting to send" : "\(count) logs waiting to send"
    }

    /// Queued logs the system gave up delivering.
    func failedLogs(_ count: Int) -> String {
        if isGerman {
            return count == 1 ? "1 Eintrag nicht gesendet" : "\(count) Einträge nicht gesendet"
        }
        return count == 1 ? "1 log couldn't be sent" : "\(count) logs couldn't be sent"
    }

    /// Compact "7h 32m" style duration for the sleep glance and logger.
    func sleepDuration(_ minutes: Int) -> String {
        let hours = minutes / 60
        let mins = minutes % 60
        if hours > 0, mins > 0 { return "\(hours)h \(mins)m" }
        if hours > 0 { return "\(hours)h" }
        return "\(mins)m"
    }

    /// Sleep quality on the app's 1–10 scale, e.g. "8/10". Manual entries are
    /// whole numbers; a synced source can carry one decimal ("7.5/10"), which
    /// is kept rather than rounded away.
    func qualityScore(_ value: Double) -> String {
        let formatter = NumberFormatter()
        formatter.numberStyle = .decimal
        formatter.minimumFractionDigits = 0
        formatter.maximumFractionDigits = 1
        formatter.locale = locale
        let score = formatter.string(from: NSNumber(value: value)) ?? "\(value)"
        return "\(score)/10"
    }

    /// Signed kilogram delta, e.g. "−0.3 kg" / "+0,4 kg".
    func signedKg(_ value: Double) -> String {
        let sign = value > 0 ? "+" : (value < 0 ? "−" : "")
        return "\(sign)\(kg(abs(value))) kg"
    }

    /// A weight to one decimal with the separator of the watch's language:
    /// "76.9" / "76,9".
    func kg(_ value: Double) -> String {
        let text = String(format: "%.1f", locale: Locale(identifier: "en_US_POSIX"), value)
        return isGerman ? text.replacingOccurrences(of: ".", with: ",") : text
    }

    func mealName(_ key: String) -> String {
        switch key.lowercased() {
        case "breakfast": isGerman ? "Frühstück" : "Breakfast"
        case "lunch": isGerman ? "Mittagessen" : "Lunch"
        case "dinner": isGerman ? "Abendessen" : "Dinner"
        case "snacks", "snack": "Snacks"
        default: key.capitalizedFirst
        }
    }

    /// Whole numbers, never grouped ("1640"), as the phone prints them.
    func integer(_ value: Double) -> String {
        guard value.isFinite else { return "0" }
        return "\(Int(value.rounded()))"
    }

    /// Trims trailing zeros so 1.0 → "1" and 1.25 → "1.25".
    func servingsValue(_ value: Double) -> String {
        let formatter = NumberFormatter()
        formatter.numberStyle = .decimal
        formatter.minimumFractionDigits = 0
        formatter.maximumFractionDigits = 2
        formatter.locale = locale
        return formatter.string(from: NSNumber(value: value)) ?? "\(value)"
    }
}

extension WatchState {
    var strings: WatchStrings {
        WatchStrings(localeCode: snapshot.localeCode)
    }
}
