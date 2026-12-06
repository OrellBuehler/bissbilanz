import Foundation

// Strings of the protein, macro, weight and quick-log complications, in their
// own file like the voice log's.
extension WatchStrings {
    private var isGermanLocale: Bool {
        localeCode == "de"
    }

    var macros: String {
        isGermanLocale ? "Makros" : "Macros"
    }

    var logFood: String {
        isGermanLocale ? "Essen eintragen" : "Log food"
    }

    var yesterday: String {
        isGermanLocale ? "Gestern" : "Yesterday"
    }

    var proteinComplicationDescription: String {
        isGermanLocale ? "Heute gegessenes Eiweiß und das Tagesziel." : "Protein eaten today against your goal."
    }

    var macrosComplicationDescription: String {
        isGermanLocale
            ? "Eiweiß, Kohlenhydrate, Fett und Ballaststoffe heute und die Tagesziele."
            : "Protein, carbs, fat and fiber today against your goals."
    }

    var weightComplicationDescription: String {
        isGermanLocale
            ? "Dein letztes Gewicht und die Veränderung über 7 Tage."
            : "Your latest weight and its change over 7 days."
    }

    var quickLogComplicationDescription: String {
        isGermanLocale ? "Öffnet die Watch-App zum Eintragen." : "Opens the watch app to log food."
    }

    /// The language with the watch's region, for dates: "3 Dec" in a
    /// Swiss English watch, as the phone writes them.
    var dateLocale: Locale {
        Locale(identifier: "\(localeCode)_\(Locale.current.region?.identifier ?? "CH")")
    }

    /// The column labels over the macro bars.
    func shortLabel(_ macro: WatchMacroFigure.Macro) -> String {
        switch macro {
        case .protein: proteinShort
        case .carbs: carbsShort
        case .fat: fatShort
        case .fiber: fiberShort
        }
    }

    func name(_ macro: WatchMacroFigure.Macro) -> String {
        switch macro {
        case .protein: protein
        case .carbs: carbs
        case .fat: fat
        case .fiber: fiber
        }
    }

    /// "P 118 · C 168 · F 54", a dash for each before any state.
    func macroLine(_ figures: [WatchMacroFigure]) -> String {
        figures.map { "\(shortLabel($0.macro)) \($0.value)" }.joined(separator: " · ")
    }

    /// When the latest weight was logged: "Today", "Yesterday", "3 Dec".
    func dayLabel(_ day: WatchWeightFigure.Day) -> String {
        switch day {
        case .today: today
        case .yesterday: yesterday
        case let .earlier(isoDay): WatchFigureFormat.shortDay(isoDay, locale: dateLocale) ?? isoDay
        }
    }
}
