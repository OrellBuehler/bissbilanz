import Foundation

/// Minimal widget-side localization keyed off the snapshot's locale code, so
/// widgets follow the in-app language setting (the extension cannot read the
/// app's `UserDefaults.standard`). The Today wording ("kcal left", "2001
/// eaten", "Ziel 2200") matches the app's `L10n.ledger*` strings.
struct WidgetStrings {
    let localeCode: String

    private var isGerman: Bool {
        localeCode == "de"
    }

    /// The widget's language with the device's region, as the app formats
    /// dates and times ("Tuesday, 1 Dec", 24-hour clock in Switzerland).
    var locale: Locale {
        let region = Locale.current.region?.identifier ?? "CH"
        return Locale(identifier: "\(localeCode)_\(region)")
    }

    // MARK: - Labels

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
        isGerman ? "Ballastst." : "Fiber"
    }

    var today: String {
        isGerman ? "Heute" : "Today"
    }

    var logFood: String {
        isGerman ? "Essen eintragen" : "Log food"
    }

    var scan: String {
        isGerman ? "Scannen" : "Scan"
    }

    var weight: String {
        isGerman ? "Gewicht" : "Weight"
    }

    var tapToLog: String {
        isGerman ? "Tippen zum Erfassen" : "Tap to log"
    }

    var loggedToday: String {
        isGerman ? "Heute erfasst" : "Logged today"
    }

    var logWeight: String {
        isGerman ? "Gewicht erfassen" : "Log weight"
    }

    var noFavorites: String {
        isGerman ? "Noch keine Favoriten" : "No favorites yet"
    }

    var noEntriesYet: String {
        isGerman ? "Noch keine Einträge" : "No entries yet"
    }

    /// Spoken label of a row's "+" (quick add).
    func addFood(_ name: String) -> String {
        isGerman ? "\(name) eintragen" : "Log \(name)"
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

    // MARK: - Today (the app's hero wording)

    var kcalLeft: String {
        isGerman ? "kcal übrig" : "kcal left"
    }

    var kcalOver: String {
        isGerman ? "kcal zu viel" : "kcal over"
    }

    /// The word under the Lock Screen gauge's figure.
    var left: String {
        isGerman ? "übrig" : "left"
    }

    var over: String {
        isGerman ? "zu viel" : "over"
    }

    func eaten(_ kcal: String) -> String {
        isGerman ? "\(kcal) gegessen" : "\(kcal) eaten"
    }

    func goal(_ kcal: String) -> String {
        isGerman ? "Ziel \(kcal)" : "\(kcal) goal"
    }

    // MARK: - Widget Gallery

    var caloriesWidgetDescription: String {
        isGerman
            ? "Heute übrige Kalorien und das Tagesziel."
            : "Calories left today against your daily goal."
    }

    var proteinWidgetDescription: String {
        isGerman
            ? "Heutiges Eiweiß im Vergleich zum Tagesziel."
            : "Today's protein against your daily goal."
    }

    var quickWeightWidgetDescription: String {
        isGerman ? "Gewicht heute anzeigen und erfassen." : "See today's weight and log it."
    }

    var quickScanWidgetDisplayName: String {
        isGerman ? "Schnell-Scan" : "Quick Scan"
    }

    var quickScanWidgetDescription: String {
        isGerman ? "Tippen, um den Barcode-Scanner zu öffnen." : "Tap to open the barcode scanner."
    }

    var dayOverviewWidgetDisplayName: String {
        isGerman ? "Tagesübersicht" : "Day Overview"
    }

    var dayOverviewWidgetDescription: String {
        isGerman ? "Übrige Kalorien, Makros, Mahlzeiten und schnelles Eintragen." : "Calories left, macros, meals and quick logging."
    }

    var macroSummaryWidgetDisplayName: String {
        isGerman ? "Makros" : "Macros"
    }

    var macroSummaryWidgetDescription: String {
        isGerman
            ? "Übrige Kalorien und Eiweiß, Kohlenhydrate, Fett und Ballaststoffe gegen ihre Ziele."
            : "Calories left, and protein, carbs, fat and fiber against their goals."
    }

    var favoritesWidgetDisplayName: String {
        isGerman ? "Favoriten" : "Favorites"
    }

    var favoritesWidgetDescription: String {
        isGerman
            ? "Lieblingsgerichte mit einem Tippen öffnen und eintragen."
            : "Open and log favorite foods with one tap."
    }

    var quickAddWidgetDisplayName: String {
        isGerman ? "Schnell eintragen" : "Quick Add"
    }

    var quickAddWidgetDescription: String {
        isGerman
            ? "Favoriten mit einem Tippen eintragen — ohne die App zu öffnen."
            : "Log a favorite with one tap — without opening the app."
    }

    // MARK: - Fasting Live Activity

    var fasting: String {
        isGerman ? "Fasten" : "Fasting"
    }

    var endFast: String {
        isGerman ? "Beenden" : "End Fast"
    }

    var elapsed: String {
        isGerman ? "Verstrichen" : "Elapsed"
    }

    var remaining: String {
        isGerman ? "Verbleibend" : "Remaining"
    }

    func fastingTarget(_ hours: Int) -> String {
        isGerman ? "Ziel: \(hours) h" : "Target: \(hours) h"
    }

    func fastingEndsAt(_ date: Date) -> String {
        isGerman ? "Endet um \(time(from: date))" : "Ends \(time(from: date))"
    }

    var startFast: String {
        isGerman ? "Fasten starten" : "Start Fast"
    }

    // MARK: - Controls (Control Center / Lock Screen / Action Button)

    var scanControlDisplayName: String {
        isGerman ? "Barcode scannen" : "Scan Barcode"
    }

    var scanControlDescription: String {
        isGerman
            ? "Öffnet Bissbilanz direkt im Barcode-Scanner."
            : "Opens Bissbilanz straight into the barcode scanner."
    }

    var quickAddControlDisplayName: String {
        isGerman ? "Schnell eintragen" : "Quick Add"
    }

    var quickAddControlDescription: String {
        isGerman
            ? "Wähle beim Hinzufügen ein Lieblingsgericht — ein Tipp trägt es lautlos ein."
            : "Choose a favorite when you add the control — one tap logs it silently."
    }

    var quickAddControlPlaceholder: String {
        isGerman ? "Essen wählen" : "Choose a food"
    }

    var fastingControlDisplayName: String {
        isGerman ? "Fasten" : "Fasting"
    }

    var fastingControlDescription: String {
        isGerman
            ? "Startet oder beendet dein Fasten — im Einklang mit der Live-Aktivität."
            : "Starts or ends your fast, in step with the Live Activity."
    }

    // MARK: - Formatting

    /// Whole numbers, never grouped ("2001"), as the app prints them.
    func integer(_ value: Double) -> String {
        guard value.isFinite else { return "0" }
        return "\(Int(value.rounded()))"
    }

    /// "76.9" / "76,9": one decimal with the separator of the widget's language.
    func weightValue(_ value: Double) -> String {
        let text = String(format: "%.1f", locale: Locale(identifier: "en_US_POSIX"), value)
        return isGerman ? text.replacingOccurrences(of: ".", with: ",") : text
    }

    func time(from date: Date) -> String {
        let formatter = DateFormatter()
        formatter.locale = locale
        formatter.timeStyle = .short
        formatter.dateStyle = .none
        return formatter.string(from: date)
    }

    /// "Tuesday, 1 Dec" / "Dienstag, 1. Dez." for a "yyyy-MM-dd" day, the
    /// eyebrow above Today's headline.
    func headerDay(fromIso isoDate: String) -> String? {
        let parser = DateFormatter()
        parser.dateFormat = "yyyy-MM-dd"
        parser.locale = Locale(identifier: "en_US_POSIX")
        guard let date = parser.date(from: isoDate) else { return nil }
        return date.formatted(.dateTime.weekday(.wide).day().month(.abbreviated).locale(locale))
    }
}

extension WidgetSnapshot {
    var strings: WidgetStrings {
        WidgetStrings(localeCode: localeCode)
    }
}

/// Deep links the widgets open in the app. Hosts are routed by `DeepLink` on
/// the app side; `today` simply opens the dashboard.
enum WidgetDeepLink {
    static let today = URL(string: "bissbilanz://today")
    static let logFood = URL(string: "bissbilanz://log")
    static let scanner = URL(string: "bissbilanz://scan")
    static let weight = URL(string: "bissbilanz://weight")

    static func favorite(_ favorite: WidgetSnapshot.FavoriteFood) -> URL? {
        guard let id = favorite.id.addingPercentEncoding(withAllowedCharacters: .urlPathAllowed) else { return nil }
        let host = favorite.isRecipe == true ? "recipe" : "food"
        return URL(string: "bissbilanz://\(host)/\(id)")
    }
}
