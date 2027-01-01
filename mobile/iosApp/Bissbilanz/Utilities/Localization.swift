import Foundation
import Observation

enum AppLocale: String, CaseIterable {
    case en
    case de

    var displayName: String {
        switch self {
        case .en: "English"
        case .de: "Deutsch"
        }
    }
}

// Centralized localization strings
// swiftlint:disable type_body_length
enum L10n {
    // MARK: - General

    static var appName: String {
        localized("app_name", en: "Bissbilanz", de: "Bissbilanz")
    }

    static var save: String {
        localized("save", en: "Save", de: "Speichern")
    }

    static var cancel: String {
        localized("cancel", en: "Cancel", de: "Abbrechen")
    }

    static var delete: String {
        localized("delete", en: "Delete", de: "Löschen")
    }

    static var edit: String {
        localized("edit", en: "Edit", de: "Bearbeiten")
    }

    static var close: String {
        localized("close", en: "Close", de: "Schließen")
    }

    static var details: String {
        localized("details", en: "Details", de: "Details")
    }

    static var add: String {
        localized("add", en: "Add", de: "Hinzufügen")
    }

    static var create: String {
        localized("create", en: "Create", de: "Erstellen")
    }

    static var search: String {
        localized("search", en: "Search", de: "Suchen")
    }

    static var loading: String {
        localized("loading", en: "Loading...", de: "Laden...")
    }

    static var retry: String {
        localized("retry", en: "Retry", de: "Erneut versuchen")
    }

    static var name: String {
        localized("name", en: "Name", de: "Name")
    }

    static var favorite: String {
        localized("favorite", en: "Favorite", de: "Favorit")
    }

    static var active: String {
        localized("active", en: "Active", de: "Aktiv")
    }

    static var type: String {
        localized("type", en: "Type", de: "Typ")
    }

    static var unit: String {
        localized("unit", en: "Unit", de: "Einheit")
    }

    static var dose: String {
        localized("dose", en: "Dose", de: "Dosis")
    }

    static var schedule: String {
        localized("schedule", en: "Schedule", de: "Zeitplan")
    }

    static var timeOfDay: String {
        localized("time_of_day", en: "Time of Day", de: "Tageszeit")
    }

    static var recipeName: String {
        localized("recipe_name", en: "Recipe Name", de: "Rezeptname")
    }

    static var selectFood: String {
        localized("select_food", en: "Select Food", de: "Lebensmittel auswählen")
    }

    static var somethingWentWrong: String {
        localized("something_went_wrong", en: "Something went wrong", de: "Etwas ist schiefgelaufen")
    }

    static var couldNotRefresh: String {
        localized(
            "could_not_refresh",
            en: "Couldn't reach the server, so this day may be out of date. Pull to refresh or tap retry.",
            de: "Server nicht erreichbar – dieser Tag ist evtl. nicht aktuell. Zum Aktualisieren ziehen oder erneut versuchen."
        )
    }

    static var typeToSearchHint: String {
        localized("type_to_search_hint", en: "Type at least 2 characters", de: "Mindestens 2 Zeichen eingeben")
    }

    static var done: String {
        localized("done", en: "Done", de: "Fertig")
    }

    static var expand: String {
        localized("expand", en: "Expand", de: "Erweitern")
    }

    static var collapse: String {
        localized("collapse", en: "Collapse", de: "Einklappen")
    }

    static var more: String {
        localized("more", en: "More", de: "Mehr")
    }

    static var addToFavorites: String {
        localized("add_to_favorites", en: "Add to favorites", de: "Zu Favoriten hinzufügen")
    }

    static var removeFromFavorites: String {
        localized("remove_from_favorites", en: "Remove from favorites", de: "Aus Favoriten entfernen")
    }

    static var today: String {
        localized("today", en: "Today", de: "Heute")
    }

    static var yesterday: String {
        localized("yesterday", en: "Yesterday", de: "Gestern")
    }

    static var tomorrow: String {
        localized("tomorrow", en: "Tomorrow", de: "Morgen")
    }

    static func dayLabel(_ date: Date, now: Date = AppClock.now) -> String {
        let calendar = Calendar.current
        let days = calendar.dateComponents(
            [.day],
            from: calendar.startOfDay(for: now),
            to: calendar.startOfDay(for: date)
        ).day
        switch days {
        case 0: return today
        case -1: return yesterday
        case 1: return tomorrow
        default: return DateFormatting.displayString(from: date)
        }
    }

    static func entryMoved(to day: String) -> String {
        localized("entry_moved", en: "Moved to \(day)", de: "Nach \(day) verschoben")
    }

    static var log: String {
        localized("log", en: "Log", de: "Eintragen")
    }

    static var error: String {
        localized("error", en: "Error", de: "Fehler")
    }

    static var ok: String {
        localized("ok", en: "OK", de: "OK")
    }

    // MARK: - Tabs

    static var home: String {
        localized("home", en: "Home", de: "Startseite")
    }

    static var foods: String {
        localized("foods", en: "Foods", de: "Lebensmittel")
    }

    static var favorites: String {
        localized("favorites", en: "Favorites", de: "Favoriten")
    }

    static var insights: String {
        localized("insights", en: "Insights", de: "Einblicke")
    }

    static var settings: String {
        localized("settings", en: "Settings", de: "Einstellungen")
    }

    // MARK: - Meals

    static var breakfast: String {
        localized("breakfast", en: "Breakfast", de: "Frühstück")
    }

    static var lunch: String {
        localized("lunch", en: "Lunch", de: "Mittagessen")
    }

    static var dinner: String {
        localized("dinner", en: "Dinner", de: "Abendessen")
    }

    static var snacks: String {
        localized("snacks", en: "Snacks", de: "Snacks")
    }

    static func mealName(_ key: String) -> String {
        switch key.lowercased() {
        case "breakfast": breakfast
        case "lunch": lunch
        case "dinner": dinner
        case "snacks", "snack": snacks
        default: key.capitalizedFirst
        }
    }

    // MARK: - Macros

    static var calories: String {
        localized("calories", en: "Calories", de: "Kalorien")
    }

    static var protein: String {
        localized("protein", en: "Protein", de: "Eiweiß")
    }

    static var carbs: String {
        localized("carbs", en: "Carbs", de: "Kohlenhydrate")
    }

    static var fat: String {
        localized("fat", en: "Fat", de: "Fett")
    }

    static var fiber: String {
        localized("fiber", en: "Fiber", de: "Ballaststoffe")
    }

    // MARK: - Dashboard

    static var noEntriesYet: String {
        localized(
            "no_entries_yet",
            en: "No entries yet today.",
            de: "Noch keine Einträge heute."
        )
    }

    static var tapToAdd: String {
        localized("tap_to_add", en: "Tap + to add food.", de: "Tippe + um Essen hinzuzufügen.")
    }

    static var goToToday: String {
        localized("go_to_today", en: "Go to Today", de: "Zu Heute")
    }

    static var copyYesterday: String {
        localized("copy_yesterday", en: "Copy Yesterday", de: "Gestern kopieren")
    }

    // MARK: - Foods

    static var searchFoods: String {
        localized("search_foods", en: "Search foods...", de: "Lebensmittel suchen...")
    }

    static var recent: String {
        localized("recent", en: "Recent", de: "Kürzlich")
    }

    static var all: String {
        localized("all", en: "All", de: "Alle")
    }

    static var noFoodsYet: String {
        localized("no_foods_yet", en: "No foods yet", de: "Noch keine Lebensmittel")
    }

    static var noResults: String {
        localized("no_results", en: "No results", de: "Keine Ergebnisse")
    }

    static var openFoodFacts: String {
        localized("open_food_facts", en: "Open Food Facts", de: "Open Food Facts")
    }

    static var enrichFromOpenFoodFacts: String {
        localized(
            "enrich_from_open_food_facts",
            en: "Enrich from Open Food Facts",
            de: "Mit Open Food Facts anreichern"
        )
    }

    static var enrichSuccess: String {
        localized(
            "enrich_success",
            en: "Food enriched with Open Food Facts data",
            de: "Lebensmittel mit Open-Food-Facts-Daten angereichert"
        )
    }

    static var enrichFailed: String {
        localized("enrich_failed", en: "Failed to enrich food", de: "Anreicherung fehlgeschlagen")
    }

    static var labels: String {
        localized("labels", en: "Labels", de: "Labels")
    }

    static var labelsHint: String {
        localized(
            "labels_hint",
            en: "English nouns for what the food is, e.g. banana, bread, bottle. Searching for one finds this food.",
            de: "Englische Begriffe für das, was das Lebensmittel ist, z. B. banana, bread, bottle. Die Suche danach findet dieses Lebensmittel."
        )
    }

    static var addLabel: String {
        localized("add_label", en: "Add label", de: "Label hinzufügen")
    }

    static var removeLabel: String {
        localized("remove_label", en: "Remove label", de: "Label entfernen")
    }

    static var openFoodFactsAddFailed: String {
        localized(
            "open_food_facts_add_failed",
            en: "Couldn't add from Open Food Facts",
            de: "Konnte nicht von Open Food Facts hinzugefügt werden"
        )
    }

    static var openFoodFactsUnavailable: String {
        localized(
            "open_food_facts_unavailable",
            en: "Open Food Facts can't be reached right now.",
            de: "Open Food Facts ist gerade nicht erreichbar."
        )
    }

    static var noRecentFoods: String {
        localized(
            "no_recent_foods",
            en: "Foods you log will appear here",
            de: "Eingetragene Lebensmittel erscheinen hier"
        )
    }

    static var createFood: String {
        localized("create_food", en: "Create Food", de: "Lebensmittel erstellen")
    }

    static var editFood: String {
        localized("edit_food", en: "Edit Food", de: "Lebensmittel bearbeiten")
    }

    static var servingSize: String {
        localized("serving_size", en: "Serving Size", de: "Portionsgröße")
    }

    static var servingSizeEstimated: String {
        localized(
            "serving_size_estimated",
            en: "Estimated from the ingredient weights",
            de: "Aus den Zutatengewichten geschätzt"
        )
    }

    static var brand: String {
        localized("brand", en: "Brand", de: "Marke")
    }

    static var barcode: String {
        localized("barcode", en: "Barcode", de: "Barcode")
    }

    static var foodFormNameRequired: String {
        localized("food_form_name_required", en: "Name is required", de: "Name ist erforderlich")
    }

    static var foodFormRequiredFields: String {
        localized(
            "food_form_required_fields",
            en: "Calories, protein, carbs, fat, and serving size are required",
            de: "Kalorien, Protein, Kohlenhydrate, Fett und Portionsgröße sind erforderlich"
        )
    }

    static var foodFormNotANumber: String {
        localized(
            "food_form_not_a_number",
            en: "Serving size and nutrient values must be numbers",
            de: "Portionsgröße und Nährwerte müssen Zahlen sein"
        )
    }

    static var foodFormInvalidValues: String {
        localized(
            "food_form_invalid_values",
            en: "Serving size must be greater than 0 and nutrient values cannot be negative",
            de: "Die Portionsgröße muss größer als 0 sein und Nährwerte dürfen nicht negativ sein"
        )
    }

    static func fieldTooLong(_ field: String, max: Int) -> String {
        localized(
            "field_too_long",
            en: "\(field) can be at most \(max) characters",
            de: "\(field) darf höchstens \(max) Zeichen lang sein"
        )
    }

    static var foodsMerge: String {
        localized("foods_merge", en: "Merge into…", de: "Zusammenführen mit…")
    }

    static var foodsMergeTitle: String {
        localized("foods_merge_title", en: "Merge foods", de: "Lebensmittel zusammenführen")
    }

    static var foodsMergeConfirm: String {
        localized("foods_merge_confirm", en: "Merge", de: "Zusammenführen")
    }

    static var foodsMergeSuccess: String {
        localized("foods_merge_success", en: "Foods merged.", de: "Lebensmittel zusammengeführt.")
    }

    static var foodsMergeFailed: String {
        localized(
            "foods_merge_failed",
            en: "Could not merge foods.",
            de: "Lebensmittel konnten nicht zusammengeführt werden."
        )
    }

    static var foodsDuplicatesTitle: String {
        localized("foods_duplicates_title", en: "Duplicate foods", de: "Doppelte Lebensmittel")
    }

    static var foodsDuplicatesViewAll: String {
        localized("foods_duplicates_view_all", en: "Review all", de: "Alle ansehen")
    }

    static var foodsDuplicatesDescription: String {
        localized(
            "foods_duplicates_description",
            en: "Foods that look like the same product. Pick one to keep — the others will be merged into it.",
            de: "Lebensmittel, die wie dasselbe Produkt aussehen. Wähle eines zum Behalten — " +
                "die anderen werden hineingeführt."
        )
    }

    static var foodsDuplicatesEmpty: String {
        localized(
            "foods_duplicates_empty",
            en: "No duplicates detected. Nice and tidy.",
            de: "Keine Duplikate gefunden. Alles aufgeräumt."
        )
    }

    static var foodsDuplicatesReasonBarcode: String {
        localized("foods_duplicates_reason_barcode", en: "Same barcode", de: "Gleicher Barcode")
    }

    static var foodsDuplicatesReasonNameBrand: String {
        localized("foods_duplicates_reason_name_brand", en: "Same name and brand", de: "Gleicher Name und Marke")
    }

    static var foodsDuplicatesReasonSimilar: String {
        localized(
            "foods_duplicates_reason_similar",
            en: "Similar name and macros",
            de: "Ähnlicher Name und Nährwerte"
        )
    }

    static var foodsDuplicatesResolve: String {
        localized("foods_duplicates_resolve", en: "Resolve", de: "Zusammenführen")
    }

    // MARK: - Nutrition

    static var mainMacros: String {
        localized("main_macros", en: "Main Macros", de: "Hauptnährstoffe")
    }

    static var fatBreakdown: String {
        localized("fat_breakdown", en: "Fat Breakdown", de: "Fettaufschlüsselung")
    }

    static var sugarsCarbs: String {
        localized("sugars_carbs", en: "Sugars & Carbs", de: "Zucker & Kohlenhydrate")
    }

    static var minerals: String {
        localized("minerals", en: "Minerals", de: "Mineralstoffe")
    }

    static var vitamins: String {
        localized("vitamins", en: "Vitamins", de: "Vitamine")
    }

    static var other: String {
        localized("other", en: "Other", de: "Sonstige")
    }

    static var nutrition: String {
        localized("nutrition", en: "Nutrition", de: "Nährwerte")
    }

    static func nutritionTotal(_ servings: String) -> String {
        localized(
            "nutrition_total",
            en: "Total (\(servings) servings)",
            de: "Gesamt (\(servings) Portionen)"
        )
    }

    static var nutritionPerServing: String {
        localized(
            "nutrition_per_serving",
            en: "Nutrition (per serving)",
            de: "Nährwerte (pro Portion)"
        )
    }

    static var caloriesRequired: String {
        localized("calories_required", en: "A quick entry needs calories.", de: "Ein Schnelleintrag braucht Kalorien.")
    }

    static var quality: String {
        localized("quality", en: "Quality", de: "Qualität")
    }

    static var ingredients: String {
        localized("ingredients", en: "Ingredients", de: "Zutaten")
    }

    static var nutriScore: String {
        localized("nutri_score", en: "Nutri-Score", de: "Nutri-Score")
    }

    static var novaGroup: String {
        localized("nova_group", en: "NOVA Group", de: "NOVA-Gruppe")
    }

    static var logged: String {
        localized("logged", en: "logged", de: "eingetragen")
    }

    static var failedToLog: String {
        localized("failed_to_log", en: "Failed to log", de: "Eintragung fehlgeschlagen")
    }

    /// Spoken/shown confirmation after a Siri / Shortcuts log.
    static func intentLoggedFood(_ name: String, meal: String, calories: Int) -> String {
        localized(
            "intent_logged_food",
            en: "Logged \(name) — \(mealName(meal)), \(calories) kcal",
            de: "\(name) eingetragen — \(mealName(meal)), \(calories) kcal"
        )
    }

    // MARK: - Siri Data Queries

    static func intentDayStatus(
        day: String, calories: String, protein: String, carbs: String, fat: String
    ) -> String {
        localized(
            "intent_day_status",
            en: "\(day): \(calories) kcal, \(protein) g protein, \(carbs) g carbs, \(fat) g fat.",
            de: "\(day): \(calories) kcal, \(protein) g Eiweiß, \(carbs) g Kohlenhydrate, \(fat) g Fett."
        )
    }

    static func intentDayStatusWithGoal(
        day: String, calories: String, goal: String, protein: String, carbs: String, fat: String
    ) -> String {
        localized(
            "intent_day_status_goal",
            en: "\(day): \(calories) of \(goal) kcal, \(protein) g protein, \(carbs) g carbs, \(fat) g fat.",
            de: "\(day): \(calories) von \(goal) kcal, \(protein) g Eiweiß, \(carbs) g Kohlenhydrate, \(fat) g Fett."
        )
    }

    static func intentActivityBonus(_ value: String) -> String {
        localized(
            "intent_activity_bonus",
            en: "The goal includes \(value) kcal from activity.",
            de: "Das Ziel enthält \(value) kcal aus Aktivität."
        )
    }

    static func intentCaloriesLeft(_ value: String) -> String {
        localized("intent_calories_left", en: "\(value) kcal left.", de: "Noch \(value) kcal übrig.")
    }

    static func intentCaloriesOver(_ value: String) -> String {
        localized(
            "intent_calories_over",
            en: "\(value) kcal over the goal.",
            de: "\(value) kcal über dem Ziel."
        )
    }

    static func intentDayNothingLogged(_ day: String) -> String {
        localized(
            "intent_day_nothing_logged",
            en: "\(day): nothing logged yet.",
            de: "\(day): noch nichts eingetragen."
        )
    }

    static func intentDayFasting(_ day: String) -> String {
        localized(
            "intent_day_fasting",
            en: "\(day) is marked as a fasting day.",
            de: "\(day) ist als Fastentag markiert."
        )
    }

    /// The sentence the Spotlight semantic index matches a spoken question
    /// against, so every number is named rather than abbreviated.
    static func intentDayIndexText(
        day: String,
        calories: String,
        protein: String,
        carbs: String,
        fat: String,
        fiber: String,
        entries: Int
    ) -> String {
        localized(
            "intent_day_index_text",
            en: "\(day): \(calories) kcal, \(protein) g protein, \(carbs) g carbs, "
                + "\(fat) g fat, \(fiber) g fiber, \(entries) entries",
            de: "\(day): \(calories) kcal, \(protein) g Eiweiß, \(carbs) g Kohlenhydrate, "
                + "\(fat) g Fett, \(fiber) g Ballaststoffe, \(entries) Einträge"
        )
    }

    static var intentDayGoalMet: String {
        localized("intent_day_goal_met", en: "calorie goal met", de: "Kalorienziel erreicht")
    }

    static var intentDayGoalExceeded: String {
        localized("intent_day_goal_exceeded", en: "calorie goal exceeded", de: "Kalorienziel überschritten")
    }

    static func intentWeekSummary(
        days: Int, calories: String, protein: String, carbs: String, fat: String
    ) -> String {
        localized(
            "intent_week_summary",
            en: "Over the last 7 days you logged \(days) days, averaging \(calories) kcal, "
                + "\(protein) g protein, \(carbs) g carbs and \(fat) g fat.",
            de: "In den letzten 7 Tagen hast du an \(days) Tagen erfasst, im Schnitt \(calories) kcal, "
                + "\(protein) g Eiweiß, \(carbs) g Kohlenhydrate und \(fat) g Fett."
        )
    }

    static func intentWeekGoalsMet(_ met: Int, of days: Int) -> String {
        localized(
            "intent_week_goals_met",
            en: "Calorie goal met on \(met) of \(days).",
            de: "Kalorienziel an \(met) von \(days) Tagen erreicht."
        )
    }

    static var intentWeekNothingLogged: String {
        localized(
            "intent_week_nothing_logged",
            en: "Nothing logged in the last 7 days.",
            de: "In den letzten 7 Tagen wurde nichts eingetragen."
        )
    }

    static var intentWeekAverage: String {
        localized("intent_week_average", en: "Daily average", de: "Tagesdurchschnitt")
    }

    static var intentWeekDaysLogged: String {
        localized("intent_week_days_logged", en: "Days logged", de: "Erfasste Tage")
    }

    // MARK: - Siri Data Queries (weight)

    /// The sentence the Spotlight semantic index matches a spoken question
    /// against for a single weight entry.
    static func intentWeightIndexText(day: String, weight: String) -> String {
        localized(
            "intent_weight_index_text",
            en: "Weight on \(day): \(weight)",
            de: "Gewicht am \(day): \(weight)"
        )
    }

    /// `value` already carries its unit ("0.3 kg").
    static func intentWeightChangeUp(_ value: String) -> String {
        localized(
            "intent_weight_change_up",
            en: "up \(value) since the previous entry",
            de: "\(value) mehr als beim vorherigen Eintrag"
        )
    }

    static func intentWeightChangeDown(_ value: String) -> String {
        localized(
            "intent_weight_change_down",
            en: "down \(value) since the previous entry",
            de: "\(value) weniger als beim vorherigen Eintrag"
        )
    }

    static func intentWeightLatest(weight: String, day: String) -> String {
        localized(
            "intent_weight_latest",
            en: "Your latest weight is \(weight), logged \(day).",
            de: "Dein letztes Gewicht ist \(weight), erfasst \(day)."
        )
    }

    static func intentWeightOn(weight: String, day: String) -> String {
        localized(
            "intent_weight_on",
            en: "\(day): \(weight).",
            de: "\(day): \(weight)."
        )
    }

    static func intentWeightTrendUp(value: String, days: Int) -> String {
        localized(
            "intent_weight_trend_up",
            en: "Up \(value) over the last \(days) days.",
            de: "\(value) mehr in den letzten \(days) Tagen."
        )
    }

    static func intentWeightTrendDown(value: String, days: Int) -> String {
        localized(
            "intent_weight_trend_down",
            en: "Down \(value) over the last \(days) days.",
            de: "\(value) weniger in den letzten \(days) Tagen."
        )
    }

    static func intentWeightTrendSteady(days: Int) -> String {
        localized(
            "intent_weight_trend_steady",
            en: "Unchanged over the last \(days) days.",
            de: "Unverändert in den letzten \(days) Tagen."
        )
    }

    static var intentWeightNoData: String {
        localized(
            "intent_weight_no_data",
            en: "No weight logged yet.",
            de: "Noch kein Gewicht erfasst."
        )
    }

    /// Snippet caption for a windowed delta ("7d change").
    static func intentChangeOverDays(_ days: Int) -> String {
        localized("intent_change_over_days", en: "\(days)d change", de: "\(days)T Differenz")
    }

    // MARK: - Siri Data Queries (sleep)

    static func intentSleepIndexText(duration: String, day: String) -> String {
        localized(
            "intent_sleep_index_text",
            en: "Slept \(duration) on the night to \(day)",
            de: "\(duration) geschlafen in der Nacht auf \(day)"
        )
    }

    static func intentSleepBedtime(_ time: String) -> String {
        localized("intent_sleep_bedtime", en: "bedtime \(time)", de: "Schlafenszeit \(time)")
    }

    static func intentSleepWokeAt(_ time: String) -> String {
        localized("intent_sleep_woke_at", en: "woke \(time)", de: "aufgewacht \(time)")
    }

    /// Quality on the app's 1–10 scale, as a spoken phrase.
    static func intentSleepQualityOf(_ value: String) -> String {
        localized("intent_sleep_quality_of", en: "quality \(value) of 10", de: "Qualität \(value) von 10")
    }

    /// Opening clause of the spoken sleep answer — no trailing period, the
    /// bedtime/wake clauses are appended to the same sentence.
    static func intentSleepLastNight(duration: String) -> String {
        localized(
            "intent_sleep_last_night",
            en: "Last night you slept \(duration)",
            de: "Letzte Nacht hast du \(duration) geschlafen"
        )
    }

    static func intentSleepOn(duration: String, day: String) -> String {
        localized(
            "intent_sleep_on",
            en: "On the night to \(day) you slept \(duration)",
            de: "In der Nacht auf \(day) hast du \(duration) geschlafen"
        )
    }

    static func intentSleepAverage(duration: String, nights: Int) -> String {
        localized(
            "intent_sleep_average",
            en: "\(nights)-night average \(duration).",
            de: "Schnitt aus \(nights) Nächten: \(duration)."
        )
    }

    static var intentSleepNoData: String {
        localized(
            "intent_sleep_no_data",
            en: "No sleep logged yet.",
            de: "Noch kein Schlaf erfasst."
        )
    }

    /// A sleep length in words, for the spoken answer and the Spotlight text.
    static func intentSleepDurationSpoken(hours: Int, minutes: Int) -> String {
        let hourText = hours == 1
            ? localized("intent_duration_hour_one", en: "1 hour", de: "1 Stunde")
            : localized("intent_duration_hour_many", en: "\(hours) hours", de: "\(hours) Stunden")
        guard minutes > 0 else { return hourText }
        let minuteText = minutes == 1
            ? localized("intent_duration_minute_one", en: "1 minute", de: "1 Minute")
            : localized("intent_duration_minute_many", en: "\(minutes) minutes", de: "\(minutes) Minuten")
        guard hours > 0 else { return minuteText }
        return "\(hourText) \(minuteText)"
    }

    /// Compact duration units for titles and cards ("7 h 10 min").
    static var intentUnitHourShort: String {
        localized("intent_unit_hour_short", en: "h", de: "Std.")
    }

    static var intentUnitMinuteShort: String {
        localized("intent_unit_minute_short", en: "min", de: "Min.")
    }

    // MARK: - Entries

    static var logFood: String {
        localized("log_food", en: "Log Food", de: "Essen eintragen")
    }

    static var servings: String {
        localized("servings", en: "Servings", de: "Portionen")
    }

    static var meal: String {
        localized("meal", en: "Meal", de: "Mahlzeit")
    }

    static var time: String {
        localized("time", en: "Time", de: "Uhrzeit")
    }

    static var quickEntry: String {
        localized("quick_entry", en: "Quick Entry", de: "Schnelleintrag")
    }

    static var editEntry: String {
        localized("edit_entry", en: "Edit Entry", de: "Eintrag bearbeiten")
    }

    static var logRecipe: String {
        localized("log_recipe", en: "Log Recipe", de: "Rezept eintragen")
    }

    static var noEntries: String {
        localized("no_entries", en: "No entries", de: "Keine Einträge")
    }

    static var noFavorites: String {
        localized("no_favorites", en: "No favorites", de: "Keine Favoriten")
    }

    static var markFavoritesHint: String {
        localized(
            "mark_favorites_hint",
            en: "Mark foods as favorites to see them here",
            de: "Markiere Lebensmittel als Favoriten"
        )
    }

    static var markRecipeFavoritesHint: String {
        localized(
            "mark_recipe_favorites_hint",
            en: "Mark recipes as favorites to see them here",
            de: "Markiere Rezepte als Favoriten"
        )
    }

    static var addFood: String {
        localized("add_food", en: "Add Food", de: "Essen hinzufügen")
    }

    static var searchFood: String {
        localized("search_food", en: "Search Food", de: "Essen suchen")
    }

    // MARK: - Recipes

    static var recipes: String {
        localized("recipes", en: "Recipes", de: "Rezepte")
    }

    static var recipe: String {
        localized("recipe", en: "Recipe", de: "Rezept")
    }

    static var createRecipe: String {
        localized("create_recipe", en: "Create Recipe", de: "Rezept erstellen")
    }

    static var editRecipe: String {
        localized("edit_recipe", en: "Edit Recipe", de: "Rezept bearbeiten")
    }

    static var totalServings: String {
        localized("total_servings", en: "Total Servings", de: "Gesamtportionen")
    }

    static var cookedWeight: String {
        localized("cooked_weight", en: "Cooked Weight (g)", de: "Fertiggewicht (g)")
    }

    static var cookedWeightHint: String {
        localized(
            "cooked_weight_hint",
            en: "Weigh the finished dish to log by grams",
            de: "Wiege das fertige Gericht, um in Gramm zu protokollieren"
        )
    }

    static func cookedWeightPer100g(_ kcal: Int) -> String {
        localized("cooked_weight_per_100g", en: "~\(kcal) kcal per 100 g", de: "~\(kcal) kcal pro 100 g")
    }

    static func recipeCookedWeightSummary(grams: Int, kcalPer100g: Int) -> String {
        localized(
            "recipe_cooked_weight_summary",
            en: "\(grams) g cooked \u{00B7} ~\(kcalPer100g) kcal/100g",
            de: "\(grams) g gegart \u{00B7} ~\(kcalPer100g) kcal/100g"
        )
    }

    static func recipeCookedWeightSummaryNoCalories(grams: Int) -> String {
        localized("recipe_cooked_weight_summary_no_calories", en: "\(grams) g cooked", de: "\(grams) g gegart")
    }

    static var duplicateRecipe: String {
        localized("duplicate_recipe", en: "Duplicate Recipe", de: "Rezept duplizieren")
    }

    static func recipeCopyName(_ name: String) -> String {
        localized("recipe_copy_name", en: "\(name) (copy)", de: "\(name) (Kopie)")
    }

    static var duplicateRecipeFailed: String {
        localized("duplicate_recipe_failed", en: "Failed to duplicate recipe", de: "Rezept konnte nicht dupliziert werden")
    }

    static var logByWeight: String {
        localized("log_by_weight", en: "Grams", de: "Gramm")
    }

    static var logByServings: String {
        localized("log_by_servings", en: "Servings", de: "Portionen")
    }

    static var gramsEaten: String {
        localized("grams_eaten", en: "Grams eaten", de: "Gegessene Gramm")
    }

    static var perServing: String {
        localized("per_serving", en: "Per Serving", de: "Pro Portion")
    }

    static var per100: String {
        localized("per_100", en: "Per 100 g", de: "Pro 100 g")
    }

    static var per100Ml: String {
        localized("per_100_ml", en: "Per 100 ml", de: "Pro 100 ml")
    }

    static var valuesPer: String {
        localized("values_per", en: "Values per", de: "Werte pro")
    }

    static var macroBasisFooter: String {
        localized(
            "macro_basis_footer",
            en: "Enter the macros per serving or per 100 g/ml — the values are converted for you.",
            de: "Makros pro Portion oder pro 100 g/ml eingeben — die Werte werden für dich umgerechnet."
        )
    }

    static var totals: String {
        localized("totals", en: "Totals", de: "Gesamt")
    }

    static var addIngredient: String {
        localized("add_ingredient", en: "Add Ingredient", de: "Zutat hinzufügen")
    }

    static var addFromRecipe: String {
        localized("add_from_recipe", en: "Add from Recipe", de: "Aus Rezept hinzufügen")
    }

    static var addFromRecipeSelectTitle: String {
        localized("add_from_recipe_select_title", en: "Select Recipe", de: "Rezept auswählen")
    }

    static var addFromRecipeSearchPrompt: String {
        localized("add_from_recipe_search_prompt", en: "Search recipes", de: "Rezepte suchen")
    }

    static func addFromRecipeOfServings(_ servings: String) -> String {
        localized("add_from_recipe_of_servings", en: "of \(servings) servings", de: "von \(servings) Portionen")
    }

    static func addFromRecipeOfGrams(_ grams: String) -> String {
        localized("add_from_recipe_of_grams", en: "of \(grams) g", de: "von \(grams) g")
    }

    static func addFromRecipePreview(_ kcal: Int) -> String {
        localized(
            "add_from_recipe_preview",
            en: "About \(kcal) kcal will be added",
            de: "Etwa \(kcal) kcal werden hinzugefügt"
        )
    }

    static var addFromRecipeConfirm: String {
        localized("add_from_recipe_confirm", en: "Add Ingredients", de: "Zutaten hinzufügen")
    }

    static var addFromRecipeSnapshotFooter: String {
        localized(
            "add_from_recipe_snapshot_footer",
            en: "The ingredients are copied once. Later changes to the source recipe don't affect this one.",
            de: "Die Zutaten werden einmalig kopiert. Spätere Änderungen am Quellrezept wirken sich nicht auf dieses aus."
        )
    }

    static var addFromRecipeNoIngredients: String {
        localized(
            "add_from_recipe_no_ingredients",
            en: "This recipe has no ingredients to copy.",
            de: "Dieses Rezept hat keine Zutaten zum Kopieren."
        )
    }

    static var addFromRecipeFailed: String {
        localized(
            "add_from_recipe_failed",
            en: "Couldn't load the recipe's ingredients",
            de: "Die Zutaten des Rezepts konnten nicht geladen werden"
        )
    }

    static func addFromRecipeTooMany(_ max: Int) -> String {
        localized(
            "add_from_recipe_too_many",
            en: "A recipe can have at most \(max) ingredients.",
            de: "Ein Rezept kann höchstens \(max) Zutaten haben."
        )
    }

    static var recipeNameRequired: String {
        localized("recipe_name_required", en: "Recipe name is required", de: "Rezeptname ist erforderlich")
    }

    static var recipeNeedsIngredient: String {
        localized(
            "recipe_needs_ingredient",
            en: "Add at least one ingredient",
            de: "Füge mindestens eine Zutat hinzu"
        )
    }

    static var recipeServingsInvalid: String {
        localized(
            "recipe_servings_invalid",
            en: "Total servings must be a number greater than 0",
            de: "Die Gesamtportionen müssen eine Zahl größer als 0 sein"
        )
    }

    static var recipeAmountInvalid: String {
        localized(
            "recipe_amount_invalid",
            en: "Every ingredient needs an amount greater than 0",
            de: "Jede Zutat braucht eine Menge größer als 0"
        )
    }

    static var recipeCookedWeightInvalid: String {
        localized(
            "recipe_cooked_weight_invalid",
            en: "Cooked weight must be a number greater than 0, or left empty",
            de: "Das Fertiggewicht muss eine Zahl größer als 0 sein oder leer bleiben"
        )
    }

    /// Shown for a recipe ingredient whose food couldn't be resolved (deleted, or
    /// offline with nothing cached) — the ingredient is never dropped, only its name.
    static var unknownIngredient: String {
        localized("unknown_ingredient", en: "Food", de: "Lebensmittel")
    }

    static var ingredientOpenFoodHint: String {
        localized("ingredient_open_food_hint", en: "Opens the food", de: "Öffnet das Lebensmittel")
    }

    static var sortBy: String {
        localized("sort_by", en: "Sort by", de: "Sortieren nach")
    }

    static var sortRecentlyUpdated: String {
        localized("sort_recently_updated", en: "Recently updated", de: "Zuletzt aktualisiert")
    }

    static var sortCaloriesPerServing: String {
        localized("sort_calories_per_serving", en: "Calories per serving", de: "Kalorien pro Portion")
    }

    /// Mirrors the web's ForceDeleteDialog title.
    static var stillInUse: String {
        localized("still_in_use", en: "Still in use", de: "Noch in Verwendung")
    }

    static var deleteAnyway: String {
        localized("delete_anyway", en: "Delete anyway", de: "Trotzdem löschen")
    }

    static func deleteConflictEntries(_ count: Int) -> String {
        localized(
            "delete_conflict_entries",
            en: "This is used in \(count) food log entries. Delete it anyway?",
            de: "Wird in \(count) Einträgen verwendet. Trotzdem löschen?"
        )
    }

    static func deleteConflictRecipes(_ count: Int) -> String {
        localized(
            "delete_conflict_recipes",
            en: "This is used in \(count) recipes. Deleting it will remove it from those recipes too.",
            de: "Wird in \(count) Rezepten verwendet. Beim Löschen wird es auch aus diesen Rezepten entfernt."
        )
    }

    static func deleteConflictEntriesAndRecipes(entries: Int, recipes: Int) -> String {
        localized(
            "delete_conflict_entries_and_recipes",
            en: "This is used in \(entries) food log entries and \(recipes) recipes. " +
                "Deleting it will remove it from all of them.",
            de: "Wird in \(entries) Einträgen und \(recipes) Rezepten verwendet. " +
                "Beim Löschen wird es aus allen entfernt."
        )
    }

    static func deleteConflictSummary(entries: Int, recipes: Int, supplements: Int) -> String {
        localized(
            "delete_conflict_summary",
            en: "This is still used in \(entries) food log entries, \(recipes) recipes and \(supplements) supplements.",
            de: "Wird noch in \(entries) Einträgen, \(recipes) Rezepten und \(supplements) Supplementen verwendet."
        )
    }

    static func deleteConflictLastIngredient(recipes: String) -> String {
        localized(
            "delete_conflict_last_ingredient",
            en: "It is the only ingredient of \(recipes). A recipe needs at least one ingredient, " +
                "so it can't be deleted. Add another ingredient to those recipes or delete them first.",
            de: "Es ist die einzige Zutat von \(recipes). Ein Rezept braucht mindestens eine Zutat, " +
                "deshalb kann es nicht gelöscht werden. Füge diesen Rezepten eine weitere Zutat hinzu " +
                "oder lösche sie zuerst."
        )
    }

    static func deleteConflictSupplements(_ count: Int) -> String {
        localized(
            "delete_conflict_supplements",
            en: "It is an ingredient of \(count) supplements. Remove it from those supplements first.",
            de: "Es ist Zutat von \(count) Supplementen. Entferne es zuerst aus diesen Supplementen."
        )
    }

    static var recipeDeleteBlockedTitle: String {
        localized(
            "recipe_delete_blocked_title",
            en: "Can't delete this recipe",
            de: "Rezept kann nicht gelöscht werden"
        )
    }

    static func recipeDeleteBlockedMessage(_ count: Int) -> String {
        localized(
            "recipe_delete_blocked_message",
            en: "This recipe is logged in \(count) food log entries. " +
                "Remove or change those entries first, then delete the recipe.",
            de: "Dieses Rezept ist in \(count) Einträgen eingetragen. " +
                "Entferne oder ändere zuerst diese Einträge und lösche dann das Rezept."
        )
    }

    // MARK: - Where used

    static var whereItsLogged: String {
        localized("where_its_logged", en: "Where it's logged", de: "Wo es eingetragen ist")
    }

    static var whereItsUsed: String {
        localized("where_its_used", en: "Where it's used", de: "Wo es verwendet wird")
    }

    static var whereUsedFailed: String {
        localized("where_used_failed", en: "Couldn't load this list.", de: "Die Liste konnte nicht geladen werden.")
    }

    static var whereUsedEmpty: String {
        localized("where_used_empty", en: "Not used anywhere.", de: "Wird nirgends verwendet.")
    }

    static func whereUsedEntriesHeading(_ count: Int) -> String {
        localized("where_used_entries_heading", en: "Food log entries (\(count))", de: "Einträge (\(count))")
    }

    static func whereUsedRecipesHeading(_ count: Int) -> String {
        localized("where_used_recipes_heading", en: "Recipes (\(count))", de: "Rezepte (\(count))")
    }

    static func whereUsedSupplementsHeading(_ count: Int) -> String {
        localized("where_used_supplements_heading", en: "Supplements (\(count))", de: "Supplemente (\(count))")
    }

    static func whereUsedShowingNewest(shown: Int, total: Int) -> String {
        localized(
            "where_used_showing_newest",
            en: "Showing the newest \(shown) of \(total) entries.",
            de: "Die neuesten \(shown) von \(total) Einträgen werden angezeigt."
        )
    }

    static func whereUsedServings(_ servings: String) -> String {
        localized("where_used_servings", en: "\(servings) servings", de: "\(servings) Portionen")
    }

    static var whereUsedLastIngredient: String {
        localized("where_used_last_ingredient", en: "Only ingredient", de: "Einzige Zutat")
    }

    // MARK: - Goals

    static var goals: String {
        localized("goals", en: "Goals", de: "Ziele")
    }

    static var editGoals: String {
        localized("edit_goals", en: "Edit Goals", de: "Ziele bearbeiten")
    }

    static var dailyGoals: String {
        localized("daily_goals", en: "Daily Goals", de: "Tagesziele")
    }

    static func goalsMacroSum(_ kcal: Int) -> String {
        localized(
            "goals_macro_sum",
            en: "Protein, carbs and fat add up to \(kcal) kcal.",
            de: "Protein, Kohlenhydrate und Fett ergeben \(kcal) kcal."
        )
    }

    static func goalsMacroShort(_ kcal: Int, goal: Int) -> String {
        localized(
            "goals_macro_short",
            en: "That is \(kcal) kcal short of your \(goal) kcal goal.",
            de: "Das sind \(kcal) kcal weniger als dein Ziel von \(goal) kcal."
        )
    }

    static func goalsMacroOver(_ kcal: Int, goal: Int) -> String {
        localized(
            "goals_macro_over",
            en: "That is \(kcal) kcal over your \(goal) kcal goal.",
            de: "Das sind \(kcal) kcal mehr als dein Ziel von \(goal) kcal."
        )
    }

    static var goalsMacroFactors: String {
        localized(
            "goals_macro_factors",
            en: "Protein and carbs count 4 kcal per gram, fat 9 kcal.",
            de: "Protein und Kohlenhydrate zählen 4 kcal pro Gramm, Fett 9 kcal."
        )
    }

    static var biologicalSex: String {
        localized("biological_sex", en: "Biological Sex", de: "Biologisches Geschlecht")
    }

    static var biologicalSexHint: String {
        localized(
            "biological_sex_hint",
            en: "Used for reference intakes — improves nutrient gap accuracy.",
            de: "Wird für Referenzwerte genutzt — verbessert die Genauigkeit der Nährstofflücken."
        )
    }

    static var biologicalSexNotSet: String {
        localized("biological_sex_not_set", en: "Not set", de: "Nicht festgelegt")
    }

    static var biologicalSexMale: String {
        localized("biological_sex_male", en: "Male", de: "Männlich")
    }

    static var biologicalSexFemale: String {
        localized("biological_sex_female", en: "Female", de: "Weiblich")
    }

    // MARK: - Weight

    static var weight: String {
        localized("weight", en: "Weight", de: "Gewicht")
    }

    static var logWeight: String {
        localized("log_weight", en: "Log Weight", de: "Gewicht eintragen")
    }

    static var current: String {
        localized("current", en: "Current", de: "Aktuell")
    }

    static var change: String {
        localized("change", en: "Change", de: "Änderung")
    }

    static var history: String {
        localized("history", en: "History", de: "Verlauf")
    }

    static var trend: String {
        localized("trend", en: "Trend", de: "Trend")
    }

    static var range: String {
        localized("range", en: "Range", de: "Zeitraum")
    }

    // MARK: - Supplements

    static var supplements: String {
        localized("supplements", en: "Supplements", de: "Nahrungsergänzung")
    }

    // MARK: - Supplement reminders

    static var reminders: String {
        localized("supplement_reminders", en: "Reminders", de: "Erinnerungen")
    }

    static var addReminderTime: String {
        localized(
            "supplement_add_reminder",
            en: "Add reminder time",
            de: "Erinnerungszeit hinzufügen"
        )
    }

    static var removeReminderTime: String {
        localized(
            "supplement_remove_reminder",
            en: "Remove reminder time",
            de: "Erinnerungszeit entfernen"
        )
    }

    static var noReminders: String {
        localized("supplement_reminders_none", en: "No reminders", de: "Keine Erinnerungen")
    }

    static var snoozeDuration: String {
        localized(
            "supplement_snooze_duration",
            en: "Remind me again after",
            de: "Erneut erinnern nach"
        )
    }

    static var markTaken: String {
        localized("supplement_mark_taken", en: "Mark taken", de: "Als genommen markieren")
    }

    static var remindLater: String {
        localized("supplement_remind_later", en: "Remind later", de: "Später erinnern")
    }

    static var skipToday: String {
        localized("supplement_skip_today", en: "Skip today", de: "Heute überspringen")
    }

    static var notificationsDisabled: String {
        localized(
            "supplement_notifications_disabled",
            en: "Notifications are turned off, so reminders won't appear.",
            de: "Benachrichtigungen sind deaktiviert, daher erscheinen keine Erinnerungen."
        )
    }

    static func supplementReminderTitle(_ name: String) -> String {
        localized(
            "supplement_reminder_title",
            en: "Time for \(name)",
            de: "Zeit für \(name)"
        )
    }

    static func snoozeMinutes(_ minutes: Int) -> String {
        localized("supplement_snooze_minutes", en: "\(minutes) min", de: "\(minutes) Min.")
    }

    static func snoozeHours(_ hours: Int) -> String {
        localized("supplement_snooze_hours", en: "\(hours) h", de: "\(hours) Std.")
    }

    // MARK: - Logging reminders

    static var remindersTitle: String {
        localized("reminders_title", en: "Reminders", de: "Erinnerungen")
    }

    static var remindersAdd: String {
        localized("reminders_add", en: "Add reminder", de: "Erinnerung hinzufügen")
    }

    static var remindersEdit: String {
        localized("reminders_edit", en: "Edit reminder", de: "Erinnerung bearbeiten")
    }

    static var remindersDelete: String {
        localized("reminders_delete", en: "Delete reminder", de: "Erinnerung löschen")
    }

    static var remindersDeleteConfirm: String {
        localized(
            "reminders_delete_confirm",
            en: "This reminder will be permanently deleted.",
            de: "Diese Erinnerung wird dauerhaft gelöscht."
        )
    }

    static var remindersEmpty: String {
        localized(
            "reminders_empty",
            en: "No reminders yet. Add one to get a nudge when it's time to log.",
            de: "Noch keine Erinnerungen. Füge eine hinzu, um beim Loggen erinnert zu werden."
        )
    }

    static var remindersEnabled: String {
        localized("reminders_enabled", en: "Enabled", de: "Aktiv")
    }

    static var remindersEveryDay: String {
        localized("reminders_every_day", en: "Every day", de: "Jeden Tag")
    }

    static var remindersKind: String {
        localized("reminders_kind", en: "Remind me to", de: "Erinnere mich an")
    }

    static var remindersKindWeight: String {
        localized("reminders_kind_weight", en: "Log weight", de: "Gewicht loggen")
    }

    static var remindersKindMeal: String {
        localized("reminders_kind_meal", en: "Log a meal", de: "Mahlzeit loggen")
    }

    static var remindersKindSleep: String {
        localized("reminders_kind_sleep", en: "Log sleep", de: "Schlaf loggen")
    }

    static var remindersMealType: String {
        localized("reminders_meal_type", en: "Meal", de: "Mahlzeit")
    }

    static var remindersTime: String {
        localized("reminders_time", en: "Time", de: "Uhrzeit")
    }

    static var remindersWeekdays: String {
        localized("reminders_weekdays", en: "Days", de: "Tage")
    }

    static var remindersSave: String {
        localized("reminders_save", en: "Save", de: "Speichern")
    }

    static var remindersSupplementsTitle: String {
        localized("reminders_supplements_title", en: "Supplement reminders", de: "Supplement-Erinnerungen")
    }

    static var remindersSupplementsDesc: String {
        localized(
            "reminders_supplements_desc",
            en: "Set per supplement — tap one to change its reminder times.",
            de: "Pro Supplement festgelegt — tippe eines an, um die Erinnerungszeiten zu ändern."
        )
    }

    static var remindersSupplementsEmpty: String {
        localized(
            "reminders_supplements_empty",
            en: "No supplements have reminders set.",
            de: "Für kein Supplement sind Erinnerungen eingerichtet."
        )
    }

    /// Hint shown on weight/sleep reminders when the matching Apple Health
    /// import is already on — logging happens automatically in that case.
    static var remindersHealthKitHint: String {
        localized(
            "reminders_healthkit_hint",
            en: "Apple Health import is on for this — it's usually logged automatically.",
            de: "Der Import aus Apple Health ist dafür aktiv — es wird meist automatisch erfasst."
        )
    }

    static var reminderWeightTitle: String {
        localized("push_reminder_weight_title", en: "Time to log your weight", de: "Zeit, dein Gewicht zu loggen")
    }

    static var reminderWeightBody: String {
        localized(
            "push_reminder_weight_body",
            en: "Tap to log today's weight.",
            de: "Tippen, um das heutige Gewicht zu loggen."
        )
    }

    static var reminderSleepTitle: String {
        localized("push_reminder_sleep_title", en: "Time to log your sleep", de: "Zeit, deinen Schlaf zu loggen")
    }

    static var reminderSleepBody: String {
        localized(
            "push_reminder_sleep_body",
            en: "Tap to log last night's sleep.",
            de: "Tippen, um den letzten Schlaf zu loggen."
        )
    }

    static func reminderMealTitle(_ mealType: String) -> String {
        localized("push_reminder_meal_title", en: "Time to log \(mealType)", de: "Zeit für \(mealType)")
    }

    static func reminderMealBody(_ mealType: String) -> String {
        localized(
            "push_reminder_meal_body",
            en: "Tap to log your \(mealType).",
            de: "Tippen, um \(mealType) zu loggen."
        )
    }

    static var createSupplement: String {
        localized(
            "create_supplement",
            en: "Create Supplement",
            de: "Supplement erstellen"
        )
    }

    static var editSupplement: String {
        localized("edit_supplement", en: "Edit Supplement", de: "Supplement bearbeiten")
    }

    static var daily: String {
        localized("daily", en: "Daily", de: "Täglich")
    }

    static var everyOtherDay: String {
        localized("every_other_day", en: "Every other day", de: "Jeden zweiten Tag")
    }

    static var weekly: String {
        localized("weekly", en: "Weekly", de: "Wöchentlich")
    }

    static var custom: String {
        localized("custom", en: "Custom", de: "Benutzerdefiniert")
    }

    static var supplementDaysRequired: String {
        localized("supplement_days_required", en: "Pick at least one day.", de: "Mindestens einen Tag auswählen.")
    }

    static var morning: String {
        localized("morning", en: "Morning", de: "Morgens")
    }

    static var noon: String {
        localized("noon", en: "Noon", de: "Mittags")
    }

    static var evening: String {
        localized("evening", en: "Evening", de: "Abends")
    }

    static var anytime: String {
        localized("anytime", en: "Anytime", de: "Jederzeit")
    }

    static var supplementHistory: String {
        localized(
            "supplement_history",
            en: "Supplement History",
            de: "Supplement-Verlauf"
        )
    }

    static var adherence: String {
        localized("adherence", en: "Adherence", de: "Einhaltung")
    }

    // MARK: - Insights

    static var streaks: String {
        localized("streaks", en: "Streaks", de: "Serien")
    }

    static var currentStreak: String {
        localized("current_streak", en: "Current", de: "Aktuell")
    }

    static var longestStreak: String {
        localized("longest_streak", en: "Longest", de: "Längste")
    }

    static var weeklyAvg: String {
        localized("weekly_avg", en: "Weekly Average", de: "Wochendurchschnitt")
    }

    static var monthlyAvg: String {
        localized("monthly_avg", en: "Monthly Average", de: "Monatsdurchschnitt")
    }

    static var monthly: String {
        localized("monthly", en: "Monthly", de: "Monatlich")
    }

    static var topFoods: String {
        localized("top_foods", en: "Top Foods", de: "Top-Lebensmittel")
    }

    static var mealBreakdown: String {
        localized("meal_breakdown", en: "Meal Breakdown", de: "Mahlzeitenverteilung")
    }

    static var caloriesTrend: String {
        localized("calories_trend", en: "Calorie Trend", de: "Kalorientrend")
    }

    static var macroTrends: String {
        localized("macro_trends", en: "Macro Trends", de: "Makro-Trends")
    }

    static var goalAchievement: String {
        localized("goal_achievement", en: "Goal Achievement", de: "Zielerreichung")
    }

    static var insightsGoalActivityNote: String {
        localized(
            "insights_goal_activity_note",
            en: "Goals include activity credit",
            de: "Ziele inkl. Aktivitätsgutschrift"
        )
    }

    static var daysWithinGoal: String {
        localized(
            "days_within_goal",
            en: "Days within goal range",
            de: "Tage im Zielbereich"
        )
    }

    static var dayPeriod: String {
        localized("day_period", en: "day period", de: "Tage Zeitraum")
    }

    static var last7Days: String {
        localized("last_7_days", en: "Last 7 days", de: "Letzte 7 Tage")
    }

    static var avgComparison: String {
        localized(
            "avg_comparison",
            en: "Average Comparison",
            de: "Durchschnittsvergleich"
        )
    }

    static var favoriteLogging: String {
        localized(
            "favorite_logging",
            en: "Favorite Logging",
            de: "Favoriten-Eintragung"
        )
    }

    static var autoAssignByTime: String {
        localized(
            "auto_assign_by_time",
            en: "Auto-assign by time",
            de: "Automatisch nach Uhrzeit"
        )
    }

    static var alwaysAsk: String {
        localized("always_ask", en: "Always ask", de: "Immer nachfragen")
    }

    static var quickLog: String {
        localized("quick_log", en: "Quick Log", de: "Schnelleintrag")
    }

    static var additives: String {
        localized("additives", en: "Additives", de: "Zusatzstoffe")
    }

    static var inactive: String {
        localized("inactive", en: "Inactive", de: "Inaktiv")
    }

    // MARK: - Calendar

    static var calendar: String {
        localized("calendar", en: "Calendar", de: "Kalender")
    }

    static var daysLogged: String {
        localized("days_logged", en: "Days Logged", de: "Tage eingetragen")
    }

    static var daysOnTarget: String {
        localized("days_on_target", en: "Days on Target", de: "Tage im Ziel")
    }

    // MARK: - Maintenance

    static var maintenance: String {
        localized("maintenance", en: "Maintenance", de: "Erhaltung")
    }

    static var maintenanceCalories: String {
        localized(
            "maintenance_calories",
            en: "Maintenance Calories",
            de: "Erhaltungskalorien"
        )
    }

    static var calculate: String {
        localized("calculate", en: "Calculate", de: "Berechnen")
    }

    static var period: String {
        localized("period", en: "Period", de: "Zeitraum")
    }

    static var weeks: String {
        localized("weeks", en: "weeks", de: "Wochen")
    }

    static var bodyComposition: String {
        localized(
            "body_composition",
            en: "Body Composition",
            de: "Körperzusammensetzung"
        )
    }

    static var dataCoverage: String {
        localized("data_coverage", en: "Data Coverage", de: "Datenabdeckung")
    }

    // MARK: - Settings

    static var signOut: String {
        localized("sign_out", en: "Sign Out", de: "Abmelden")
    }

    static var signOutConfirmation: String {
        localized(
            "sign_out_confirmation",
            en: "Data stored on this device will be removed, including changes that have not been synced yet. You will need to sign in again to use the app.",
            de: "Auf diesem Gerät gespeicherte Daten werden entfernt, einschliesslich noch nicht synchronisierter Änderungen. Du musst dich erneut anmelden, um die App zu nutzen."
        )
    }

    static var exportData: String {
        localized("export_data", en: "Export My Data", de: "Meine Daten exportieren")
    }

    static var exportDataFirst: String {
        localized(
            "export_data_first",
            en: "Download My Data First",
            de: "Zuerst meine Daten herunterladen"
        )
    }

    static var exportDataFailed: String {
        localized(
            "export_data_failed",
            en: "Export failed. Please try again.",
            de: "Export fehlgeschlagen. Bitte versuche es erneut."
        )
    }

    static var downgradeOption: String {
        localized(
            "downgrade_option",
            en: "Keep My Data on This Device",
            de: "Meine Daten auf diesem Gerät behalten"
        )
    }

    static var downgradeTitle: String {
        localized("downgrade_title", en: "Switch to Local-Only?", de: "Zu lokalem Modus wechseln?")
    }

    static var downgradeMessage: String {
        localized(
            "downgrade_message",
            en: "All your data is first downloaded to this device, then your account is deleted. "
                + "The app keeps working without an account — but without sync, the web app, or "
                + "other devices. You can sign in again later to move the data back to an account.",
            de: "Alle deine Daten werden zuerst auf dieses Gerät heruntergeladen, danach wird dein "
                + "Konto gelöscht. Die App funktioniert weiter ohne Konto — aber ohne "
                + "Synchronisierung, Web-App oder andere Geräte. Du kannst dich später wieder "
                + "anmelden, um die Daten zurück in ein Konto zu übertragen."
        )
    }

    static var downgradeConfirm: String {
        localized(
            "downgrade_confirm",
            en: "Download & Delete Account",
            de: "Herunterladen & Konto löschen"
        )
    }

    static var downgradeProgressSync: String {
        localized(
            "downgrade_progress_sync",
            en: "Uploading pending changes…",
            de: "Ausstehende Änderungen werden hochgeladen…"
        )
    }

    static var downgradeProgressDownload: String {
        localized(
            "downgrade_progress_download",
            en: "Downloading your data…",
            de: "Deine Daten werden heruntergeladen…"
        )
    }

    static var downgradeProgressDelete: String {
        localized(
            "downgrade_progress_delete",
            en: "Deleting account…",
            de: "Konto wird gelöscht…"
        )
    }

    static var downgradeDone: String {
        localized(
            "downgrade_done",
            en: "Done — your data now lives on this device only.",
            de: "Fertig — deine Daten sind jetzt nur noch auf diesem Gerät."
        )
    }

    static var downgradePendingChanges: String {
        localized(
            "downgrade_pending_changes",
            en: "Some changes could not be uploaded yet. Check pending changes and try again.",
            de: "Einige Änderungen konnten noch nicht hochgeladen werden. Prüfe die ausstehenden Änderungen und versuche es erneut."
        )
    }

    static var downgradeFailed: String {
        localized(
            "downgrade_failed",
            en: "Switching to local-only failed. Your account was not deleted.",
            de: "Der Wechsel zum lokalen Modus ist fehlgeschlagen. Dein Konto wurde nicht gelöscht."
        )
    }

    static var deleteAccount: String {
        localized("delete_account", en: "Delete Account", de: "Konto löschen")
    }

    static var deleteAccountTitle: String {
        localized("delete_account_title", en: "Delete your account?", de: "Konto wirklich löschen?")
    }

    static var deleteAccountConfirmation: String {
        localized(
            "delete_account_confirmation",
            en: "Your account and all data on the server will be permanently deleted — food log, foods, recipes, weight, sleep and settings. This cannot be undone.",
            de: "Dein Konto und alle Daten auf dem Server werden endgültig gelöscht — Ernährungstagebuch, Lebensmittel, Rezepte, Gewicht, Schlaf und Einstellungen. Dies kann nicht rückgängig gemacht werden."
        )
    }

    static var deleteAccountConfirm: String {
        localized("delete_account_confirm", en: "Delete Permanently", de: "Endgültig löschen")
    }

    static var deleteAccountFailed: String {
        localized(
            "delete_account_failed",
            en: "Account deletion failed. Please try again.",
            de: "Konto konnte nicht gelöscht werden. Bitte versuche es erneut."
        )
    }

    static var privacyPolicy: String {
        localized("privacy_policy", en: "Privacy Policy", de: "Datenschutzerklärung")
    }

    static func pendingSyncCount(_ count: Int) -> String {
        localized(
            "pending_sync_count",
            en: count == 1 ? "1 change waiting to sync" : "\(count) changes waiting to sync",
            de: count == 1 ? "1 Änderung wartet auf Synchronisierung" : "\(count) Änderungen warten auf Synchronisierung"
        )
    }

    // MARK: - Sync conflicts

    static func syncConflictBanner(_ count: Int) -> String {
        localized(
            "sync_conflict_banner",
            en: count == 1 ? "1 change was not applied" : "\(count) changes were not applied",
            de: count == 1 ? "1 Änderung wurde nicht übernommen" : "\(count) Änderungen wurden nicht übernommen"
        )
    }

    static var dismiss: String {
        localized("dismiss", en: "Dismiss", de: "Schließen")
    }

    static func syncDroppedEntryMissingFood(name: String, day: String) -> String {
        localized(
            "sync_dropped_entry_missing_food",
            en: "Couldn't save \(name) for \(day): the food no longer exists.",
            de: "\(name) für \(day) konnte nicht gespeichert werden: Das Lebensmittel existiert nicht mehr."
        )
    }

    static var syncDroppedEntryUnknownFood: String {
        localized("sync_dropped_entry_unknown_food", en: "that food", de: "dieses Lebensmittel")
    }

    static var syncRecoveredEntryNote: String {
        localized(
            "sync_recovered_entry_note",
            en: "The original food could not be synced.",
            de: "Das ursprüngliche Lebensmittel konnte nicht synchronisiert werden."
        )
    }

    static func syncRecoveredAsQuickEntry(name: String, day: String) -> String {
        localized(
            "sync_recovered_as_quick_entry",
            en: "\(name) for \(day) was saved as a quick entry because its food could not be synced.",
            de: "\(name) für \(day) wurde als Schnelleintrag gespeichert, weil das Lebensmittel " +
                "nicht synchronisiert werden konnte."
        )
    }

    static var syncDependencyDiscarded: String {
        localized(
            "sync_dependency_discarded",
            en: "a food or recipe it depended on was discarded",
            de: "ein Lebensmittel oder Rezept, von dem es abhängt, wurde verworfen"
        )
    }

    // MARK: - Update required

    static var updateRequiredTitle: String {
        localized("update_required_title", en: "Update required", de: "Update erforderlich")
    }

    static func updateRequiredMessage(minVersion: String) -> String {
        localized(
            "update_required_message",
            en: "A new version of Bissbilanz (\(minVersion) or later) is required to continue. " +
                "Update from the App Store to keep using the app and syncing your data.",
            de: "Eine neue Version von Bissbilanz (\(minVersion) oder höher) wird benötigt, um fortzufahren. " +
                "Aktualisiere über den App Store, um die App weiter zu nutzen und deine Daten zu synchronisieren."
        )
    }

    static var updateRequiredButton: String {
        localized("update_required_button", en: "Open App Store", de: "App Store öffnen")
    }

    // MARK: - Pending changes (sync queue) screen

    static var pendingChanges: String {
        localized("pending_changes", en: "Pending changes", de: "Ausstehende Änderungen")
    }

    static var pendingChangesEmpty: String {
        localized("pending_changes_empty", en: "Everything is synced", de: "Alles synchronisiert")
    }

    static var pendingChangesEmptyDetail: String {
        localized(
            "pending_changes_empty_detail",
            en: "Changes you make offline appear here until they sync.",
            de: "Offline vorgenommene Änderungen erscheinen hier, bis sie synchronisiert werden."
        )
    }

    static var retryNow: String {
        localized("retry_now", en: "Retry now", de: "Jetzt erneut versuchen")
    }

    static var syncWaiting: String {
        localized("sync_waiting", en: "Waiting", de: "Wartet")
    }

    static func syncRetryStatus(_ count: Int) -> String {
        localized(
            "sync_retry_status",
            en: "Retried \(count)x",
            de: "\(count)x erneut versucht"
        )
    }

    static var pendingChangesParkedTitle: String {
        localized("pending_changes_parked_title", en: "Needs your attention", de: "Braucht deine Aufmerksamkeit")
    }

    static var pendingChangesParkedDetail: String {
        localized(
            "pending_changes_parked_detail",
            en: "The server rejected these changes. They are kept here until you retry or discard them.",
            de: "Der Server hat diese Änderungen abgelehnt. Sie bleiben hier gespeichert, bis du sie erneut versuchst oder verwirfst."
        )
    }

    static func syncParkedReason(_ reason: String) -> String {
        localized("sync_parked_reason", en: "Rejected: \(reason)", de: "Abgelehnt: \(reason)")
    }

    static func syncBarcodeInUse(by name: String) -> String {
        localized(
            "sync_barcode_in_use_by",
            en: "This barcode is already used by \"\(name)\". Merge the two foods or remove the barcode.",
            de: "Dieser Barcode wird bereits von \"\(name)\" verwendet. " +
                "Führe die beiden Lebensmittel zusammen oder entferne den Barcode."
        )
    }

    static var syncBarcodeInUse: String {
        localized(
            "sync_barcode_in_use",
            en: "This barcode is already used by another food. Merge the two foods or remove the barcode.",
            de: "Dieser Barcode wird bereits von einem anderen Lebensmittel verwendet. " +
                "Führe die beiden Lebensmittel zusammen oder entferne den Barcode."
        )
    }

    static var syncServerTooOld: String {
        localized(
            "sync_server_too_old",
            en: "This server is too old for it. It uploads once the server is updated and you retry.",
            de: "Dieser Server ist zu alt dafür. Nach einem Update des Servers kannst du es nochmals versuchen."
        )
    }

    static var syncConflictGeneric: String {
        localized(
            "sync_conflict_generic",
            en: "The server found a conflict with existing data",
            de: "Der Server hat einen Konflikt mit bestehenden Daten festgestellt"
        )
    }

    // MARK: - Pending change details

    static var pendingDetailsTitle: String {
        localized("pending_detail_title", en: "Change details", de: "Details zur Änderung")
    }

    static var pendingDetailStatus: String {
        localized("pending_detail_status", en: "Status", de: "Status")
    }

    static var pendingDetailRejected: String {
        localized("pending_detail_rejected", en: "Rejected by the server", de: "Vom Server abgelehnt")
    }

    static var pendingDetailRetrying: String {
        localized("pending_detail_retrying", en: "Waiting to retry", de: "Wartet auf neuen Versuch")
    }

    static var pendingDetailCreated: String {
        localized("pending_detail_created", en: "Created", de: "Erstellt")
    }

    static var pendingDetailEdited: String {
        localized("pending_detail_edited", en: "Last edited", de: "Zuletzt bearbeitet")
    }

    static var pendingDetailRetries: String {
        localized("pending_detail_retries", en: "Retries", de: "Versuche")
    }

    static var pendingDetailNextAttempt: String {
        localized("pending_detail_next_attempt", en: "Next attempt", de: "Nächster Versuch")
    }

    static var pendingDetailRejectedOn: String {
        localized("pending_detail_rejected_on", en: "Rejected on", de: "Abgelehnt am")
    }

    static var pendingDetailReason: String {
        localized("pending_detail_reason", en: "Reason", de: "Grund")
    }

    static var pendingDetailReference: String {
        localized("pending_detail_reference", en: "Reference", de: "Referenz")
    }

    static var pendingDetailChanges: String {
        localized("pending_detail_changes", en: "Changes", de: "Änderungen")
    }

    static var pendingDetailSubmitted: String {
        localized("pending_detail_submitted", en: "Submitted values", de: "Gesendete Werte")
    }

    static var pendingDetailCreatedWith: String {
        localized("pending_detail_created_with", en: "Created with", de: "Erstellt mit")
    }

    static var pendingDetailWillDelete: String {
        localized("pending_detail_will_delete", en: "Will be deleted", de: "Wird gelöscht")
    }

    static var pendingDetailDetails: String {
        localized("pending_detail_details", en: "Details", de: "Details")
    }

    static var pendingDetailAlreadyLocal: String {
        localized(
            "pending_detail_already_local",
            en: "This device already shows these values. The server has not received them yet.",
            de: "Dieses Gerät zeigt diese Werte bereits an. Der Server hat sie noch nicht erhalten."
        )
    }

    static var pendingDetailForced: String {
        localized(
            "pending_detail_forced",
            en: "Deleted even though it is used elsewhere.",
            de: "Wird gelöscht, auch wenn es anderswo verwendet wird."
        )
    }

    static var pendingDetailCleared: String {
        localized("pending_detail_cleared", en: "cleared", de: "entfernt")
    }

    static var pendingDetailYes: String {
        localized("pending_detail_yes", en: "Yes", de: "Ja")
    }

    static var pendingDetailNo: String {
        localized("pending_detail_no", en: "No", de: "Nein")
    }

    static var pendingDetailPhotoSet: String {
        localized("pending_detail_photo_set", en: "Photo set", de: "Foto gesetzt")
    }

    static var pendingDetailPhotoRemoved: String {
        localized("pending_detail_photo_removed", en: "Photo removed", de: "Foto entfernt")
    }

    static var pendingDetailPhoto: String {
        localized("pending_detail_photo", en: "Photo", de: "Foto")
    }

    static var pendingDetailFood: String {
        localized("pending_detail_food", en: "Food", de: "Lebensmittel")
    }

    static var pendingDetailRecipe: String {
        localized("pending_detail_recipe", en: "Recipe", de: "Rezept")
    }

    static var pendingDetailUnknownFood: String {
        localized("pending_detail_unknown_food", en: "Unknown food", de: "Unbekanntes Lebensmittel")
    }

    static var pendingDetailOtherNutrients: String {
        localized("pending_detail_other_nutrients", en: "Other nutrients", de: "Weitere Nährstoffe")
    }

    static var pendingDetailNutriScore: String {
        localized("pending_detail_nutri_score", en: "Nutri-Score", de: "Nutri-Score")
    }

    static var pendingDetailNova: String {
        localized("pending_detail_nova", en: "NOVA group", de: "NOVA-Gruppe")
    }

    static var pendingDetailAdditives: String {
        localized("pending_detail_additives", en: "Additives", de: "Zusatzstoffe")
    }

    static var pendingDetailIngredientsText: String {
        localized("pending_detail_ingredients_text", en: "Ingredients text", de: "Zutatenliste")
    }

    static var pendingDetailCookedWeight: String {
        localized("pending_detail_cooked_weight", en: "Cooked weight", de: "Gekochtes Gewicht")
    }

    static var pendingDetailSteps: String {
        localized("pending_detail_steps", en: "Steps", de: "Schritte")
    }

    static var pendingDetailLabels: String {
        localized("pending_detail_labels", en: "Labels", de: "Labels")
    }

    static var pendingDetailSummary: String {
        localized("pending_detail_summary", en: "Summary", de: "Zusammenfassung")
    }

    static var pendingDetailEntries: String {
        localized("pending_detail_entries", en: "Entries", de: "Einträge")
    }

    static func pendingServingsCount(_ text: String, plural: Bool) -> String {
        plural
            ? localized("pending_servings_plural", en: "\(text) servings", de: "\(text) Portionen")
            : localized("pending_servings_singular", en: "\(text) serving", de: "\(text) Portion")
    }

    static func pendingIngredientCount(_ count: Int) -> String {
        count == 1
            ? localized("pending_ingredient_singular", en: "1 ingredient", de: "1 Zutat")
            : localized("pending_ingredient_plural", en: "\(count) ingredients", de: "\(count) Zutaten")
    }

    static func pendingMoreChanges(_ count: Int) -> String {
        localized("pending_more_changes", en: "+\(count) more", de: "+\(count) weitere")
    }

    static var pendingDiscardTitle: String {
        localized("pending_discard_title", en: "Discard this change?", de: "Diese Änderung verwerfen?")
    }

    static func pendingDiscardCreate(_ name: String) -> String {
        localized(
            "pending_discard_create",
            en: "\"\(name)\" only exists on this device. If you discard it, it is lost for good.",
            de: "\"\(name)\" existiert nur auf diesem Gerät. Wenn du es verwirfst, geht es endgültig verloren."
        )
    }

    static func pendingDiscardUpdate(_ name: String) -> String {
        localized(
            "pending_discard_update",
            en: "Your edit of \"\(name)\" will not be uploaded. The server keeps its current version.",
            de: "Deine Änderung an \"\(name)\" wird nicht hochgeladen. Der Server behält seine aktuelle Version."
        )
    }

    static func pendingDiscardDelete(_ name: String) -> String {
        localized(
            "pending_discard_delete",
            en: "\"\(name)\" will not be deleted on the server and may come back on the next sync.",
            de: "\"\(name)\" wird auf dem Server nicht gelöscht und kann beim nächsten Abgleich zurückkehren."
        )
    }

    static func pendingDiscardDependents(_ count: Int) -> String {
        count == 1
            ? localized(
                "pending_discard_dependents_singular",
                en: "1 other queued change depends on it. It is kept; an entry becomes a quick entry.",
                de: "1 weitere wartende Änderung hängt davon ab. Sie bleibt erhalten; ein Eintrag wird zum Schnelleintrag."
            )
            : localized(
                "pending_discard_dependents_plural",
                en: "\(count) other queued changes depend on it. They are kept; entries become quick entries.",
                de: "\(count) weitere wartende Änderungen hängen davon ab. Sie bleiben erhalten; Einträge werden zu Schnelleinträgen."
            )
    }

    static func pendingDiscardOther(_ name: String) -> String {
        localized(
            "pending_discard_other",
            en: "\"\(name)\" will not be uploaded and the change is lost.",
            de: "\"\(name)\" wird nicht hochgeladen und die Änderung geht verloren."
        )
    }

    /// Human-readable title for a queued sync operation, keyed by its stored
    /// `typeName` (see `SyncOperation.typeName`).
    static func pendingChangeTitle(forType type: String) -> String {
        switch type {
        case "create_food": localized("sync_create_food", en: "Added food", de: "Lebensmittel hinzugefügt")
        case "update_food": localized("sync_update_food", en: "Edited food", de: "Lebensmittel bearbeitet")
        case "delete_food": localized("sync_delete_food", en: "Deleted food", de: "Lebensmittel gelöscht")
        case "toggle_favorite": localized("sync_toggle_favorite", en: "Changed favorite", de: "Favorit geändert")
        case "rate_food": localized("sync_rate_food", en: "Rated food", de: "Lebensmittel bewertet")
        case "create_entry": localized("sync_create_entry", en: "Logged food", de: "Mahlzeit protokolliert")
        case "update_entry": localized("sync_update_entry", en: "Edited log entry", de: "Eintrag bearbeitet")
        case "delete_entry": localized("sync_delete_entry", en: "Deleted log entry", de: "Eintrag gelöscht")
        case "create_recipe": localized("sync_create_recipe", en: "Added recipe", de: "Rezept hinzugefügt")
        case "update_recipe": localized("sync_update_recipe", en: "Edited recipe", de: "Rezept bearbeitet")
        case "delete_recipe": localized("sync_delete_recipe", en: "Deleted recipe", de: "Rezept gelöscht")
        case "rate_recipe": localized("sync_rate_recipe", en: "Rated recipe", de: "Rezept bewertet")
        case "set_goals": localized("sync_set_goals", en: "Updated goals", de: "Ziele aktualisiert")
        case "create_weight": localized(
                "sync_create_weight",
                en: "Added weight entry",
                de: "Gewichtseintrag hinzugefügt"
            )
        case "update_weight": localized(
                "sync_update_weight",
                en: "Edited weight entry",
                de: "Gewichtseintrag bearbeitet"
            )
        case "delete_weight": localized(
                "sync_delete_weight",
                en: "Deleted weight entry",
                de: "Gewichtseintrag gelöscht"
            )
        case "create_sleep": localized("sync_create_sleep", en: "Added sleep entry", de: "Schlafeintrag hinzugefügt")
        case "update_sleep": localized("sync_update_sleep", en: "Edited sleep entry", de: "Schlafeintrag bearbeitet")
        case "delete_sleep": localized("sync_delete_sleep", en: "Deleted sleep entry", de: "Schlafeintrag gelöscht")
        case "create_supplement": localized(
                "sync_create_supplement",
                en: "Added supplement",
                de: "Supplement hinzugefügt"
            )
        case "update_supplement": localized(
                "sync_update_supplement",
                en: "Edited supplement",
                de: "Supplement bearbeitet"
            )
        case "delete_supplement": localized(
                "sync_delete_supplement",
                en: "Deleted supplement",
                de: "Supplement gelöscht"
            )
        case "log_supplement": localized("sync_log_supplement", en: "Logged supplement", de: "Supplement protokolliert")
        case "unlog_supplement": localized(
                "sync_unlog_supplement",
                en: "Unlogged supplement",
                de: "Supplement-Protokoll entfernt"
            )
        case "set_day_properties": localized(
                "sync_set_day_properties",
                en: "Updated fasting day",
                de: "Fastentag aktualisiert"
            )
        case "delete_day_properties": localized(
                "sync_delete_day_properties",
                en: "Cleared fasting day",
                de: "Fastentag entfernt"
            )
        case "upsert_fast": localized(
                "sync_upsert_fast",
                en: "Saved fast",
                de: "Fasten gespeichert"
            )
        case "delete_fast": localized(
                "sync_delete_fast",
                en: "Deleted fast",
                de: "Fasten gelöscht"
            )
        case "upsert_training": localized(
                "sync_save_training",
                en: "Saved training",
                de: "Training gespeichert"
            )
        case "delete_training": localized(
                "sync_delete_training",
                en: "Deleted workout",
                de: "Workout gelöscht"
            )
        case "update_preferences": localized(
                "sync_update_preferences",
                en: "Updated settings",
                de: "Einstellungen aktualisiert"
            )
        case "create_planned_meal": localized(
                "sync_create_planned_meal", en: "Planned a meal", de: "Mahlzeit eingeplant"
            )
        case "upsert_shopping_item": localized(
                "sync_upsert_shopping_item", en: "Added to the shopping list", de: "Auf die Einkaufsliste gesetzt"
            )
        case "update_shopping_item": localized(
                "sync_update_shopping_item", en: "Edited shopping item", de: "Einkauf bearbeitet"
            )
        case "delete_shopping_item": localized(
                "sync_delete_shopping_item", en: "Removed from the shopping list", de: "Von der Einkaufsliste entfernt"
            )
        case "set_shopping_pref": localized(
                "sync_set_shopping_pref", en: "Remembered for the shopping list", de: "Für die Einkaufsliste gemerkt"
            )
        case "update_planned_meal": localized(
                "sync_update_planned_meal",
                en: "Edited planned meal",
                de: "Geplante Mahlzeit bearbeitet"
            )
        case "delete_planned_meal": localized(
                "sync_delete_planned_meal",
                en: "Removed planned meal",
                de: "Geplante Mahlzeit entfernt"
            )
        default: localized("sync_generic_change", en: "Pending change", de: "Ausstehende Änderung")
        }
    }

    static var account: String {
        localized("account", en: "Account", de: "Konto")
    }

    static var about: String {
        localized("about", en: "About", de: "Über")
    }

    static var version: String {
        localized("version", en: "Version", de: "Version")
    }

    static var language: String {
        localized("language", en: "Language", de: "Sprache")
    }

    static var customMealTypes: String {
        localized(
            "custom_meal_types",
            en: "Custom Meal Types",
            de: "Eigene Mahlzeittypen"
        )
    }

    static var visibleNutrients: String {
        localized(
            "visible_nutrients",
            en: "Visible Nutrients",
            de: "Sichtbare Nährstoffe"
        )
    }

    static var dashboardWidgets: String {
        localized(
            "dashboard_widgets",
            en: "Dashboard Widgets",
            de: "Dashboard-Widgets"
        )
    }

    static var settingsSectionTracking: String {
        localized("settings_section_tracking", en: "Tracking", de: "Erfassung")
    }

    static var settingsSectionPersonalization: String {
        localized("settings_section_personalization", en: "Personalization", de: "Personalisierung")
    }

    static var settingsSectionIntegrations: String {
        localized("settings_section_integrations", en: "Integrations", de: "Integrationen")
    }

    static var settingsSectionHelp: String {
        localized("settings_section_help", en: "Help", de: "Hilfe")
    }

    // MARK: - Dashboard Layout

    static var dashboardLayout: String {
        localized("dashboard_layout", en: "Dashboard layout", de: "Dashboard-Layout")
    }

    static var editDashboard: String {
        localized("edit_dashboard", en: "Edit dashboard", de: "Dashboard bearbeiten")
    }

    static var dashboardSectionFastingDescription: String {
        localized(
            "dashboard_section_fasting_description",
            en: "Fasting day toggle and the running fast",
            de: "Fastentag-Umschalter und der laufende Fastenzeitraum"
        )
    }

    static var dashboardSectionWaterDescription: String {
        localized(
            "dashboard_section_water_description",
            en: "Water intake with quick-add buttons",
            de: "Wasseraufnahme mit Schnellwahl-Tasten"
        )
    }

    static var dashboardSectionActivityDescription: String {
        localized(
            "dashboard_section_activity_description",
            en: "Activity calories and a short note",
            de: "Aktivitätskalorien und eine kurze Notiz"
        )
    }

    static var dashboardSectionNotesDescription: String {
        localized(
            "dashboard_section_notes_description",
            en: "Free-form notes for the day",
            de: "Freie Notizen für den Tag"
        )
    }

    static var dashboardSectionDayLogTitle: String {
        localized("dashboard_section_day_log_title", en: "Day log", de: "Tagesprotokoll")
    }

    static var dashboardSectionDayLogDescription: String {
        localized(
            "dashboard_section_day_log_description",
            en: "Meals and their entries",
            de: "Mahlzeiten und ihre Einträge"
        )
    }

    static var dashboardSectionChartDescription: String {
        localized(
            "dashboard_section_chart_description",
            en: "7-day calorie trend",
            de: "7-Tage-Kalorientrend"
        )
    }

    static var dashboardSectionFavoritesDescription: String {
        localized(
            "dashboard_section_favorites_description",
            en: "Quick-log your favorite foods",
            de: "Favoriten schnell eintragen"
        )
    }

    static var dashboardSectionSupplementsDescription: String {
        localized(
            "dashboard_section_supplements_description",
            en: "Today's supplement checklist",
            de: "Heutige Nahrungsergänzungs-Checkliste"
        )
    }

    static var dashboardSectionWeightDescription: String {
        localized(
            "dashboard_section_weight_description",
            en: "Your latest logged weight",
            de: "Dein zuletzt erfasstes Gewicht"
        )
    }

    static var dashboardSectionSleepDescription: String {
        localized(
            "dashboard_section_sleep_description",
            en: "Your latest logged night",
            de: "Deine zuletzt erfasste Nacht"
        )
    }

    static var dashboardSectionMealBreakdownDescription: String {
        localized(
            "dashboard_section_meal_breakdown_description",
            en: "Where today's calories went",
            de: "Wohin die heutigen Kalorien gingen"
        )
    }

    static var dashboardSectionTopFoodsDescription: String {
        localized(
            "dashboard_section_top_foods_description",
            en: "Your most logged foods this week",
            de: "Deine meistgeloggten Lebensmittel diese Woche"
        )
    }

    static var dashboardSectionRecipeSuggestionsDescription: String {
        localized(
            "dashboard_section_recipe_suggestions_description",
            en: "Recipes that fit your remaining macros",
            de: "Rezepte, die in dein verbleibendes Budget passen"
        )
    }

    // MARK: - Recipe Suggestions

    static var recipeSuggestions: String {
        localized("recipe_suggestions", en: "Recipe suggestions", de: "Rezeptvorschläge")
    }

    static var recipeSuggestionsCardTitle: String {
        localized("recipe_suggestions_card_title", en: "What fits today", de: "Was heute noch passt")
    }

    static var recipeSuggestionsRemainingLabel: String {
        localized("recipe_suggestions_remaining_label", en: "Remaining today", de: "Heute noch übrig")
    }

    static var recipeSuggestionsGoalReachedTitle: String {
        localized("recipe_suggestions_goal_reached_title", en: "Goal reached", de: "Ziel erreicht")
    }

    static var recipeSuggestionsGoalReachedDescription: String {
        localized(
            "recipe_suggestions_goal_reached_description",
            en: "You've hit today's goal — nothing left to fit in.",
            de: "Du hast dein heutiges Ziel erreicht — nichts bleibt mehr übrig."
        )
    }

    static var recipeSuggestionsNoRecipesTitle: String {
        localized("recipe_suggestions_no_recipes_title", en: "No recipes yet", de: "Noch keine Rezepte")
    }

    static var recipeSuggestionsNoRecipesDescription: String {
        localized(
            "recipe_suggestions_no_recipes_description",
            en: "Create a recipe to get suggestions.",
            de: "Erstelle ein Rezept, um Vorschläge zu erhalten."
        )
    }

    static var recipeSuggestionsNoGoalsTitle: String {
        localized("recipe_suggestions_no_goals_title", en: "No goals set", de: "Keine Ziele festgelegt")
    }

    static var recipeSuggestionsNoGoalsDescription: String {
        localized(
            "recipe_suggestions_no_goals_description",
            en: "Set your daily goals in Settings to see suggestions.",
            de: "Lege deine Tagesziele in den Einstellungen fest, um Vorschläge zu sehen."
        )
    }

    static var recipeSuggestionsNoMatchesTitle: String {
        localized("recipe_suggestions_no_matches_title", en: "Nothing fits right now", de: "Gerade passt nichts")
    }

    static var recipeSuggestionsNoMatchesDescription: String {
        localized(
            "recipe_suggestions_no_matches_description",
            en: "None of your recipes fit your remaining budget.",
            de: "Keines deiner Rezepte passt in dein verbleibendes Budget."
        )
    }

    static func recipeSuggestionsFitPercent(_ percent: Int) -> String {
        localized("recipe_suggestions_fit_percent", en: "\(percent)% fit", de: "\(percent)% passend")
    }

    static var favoriteBehavior: String {
        localized(
            "favorite_behavior",
            en: "Favorite Behavior",
            de: "Favoriten-Verhalten"
        )
    }

    static var appleHealth: String {
        localized("apple_health", en: "Apple Health", de: "Apple Health")
    }

    static var healthConnected: String {
        localized("health_connected", en: "Connected", de: "Verbunden")
    }

    static var healthNotConnected: String {
        localized("health_not_connected", en: "Not connected", de: "Nicht verbunden")
    }

    static var healthConnect: String {
        localized("health_connect", en: "Connect", de: "Verbinden")
    }

    static var healthDisconnect: String {
        localized("health_disconnect", en: "Disconnect", de: "Trennen")
    }

    static var healthActivityCalories: String {
        localized("health_activity_calories", en: "Activity Calories", de: "Aktivitätskalorien")
    }

    static var healthActivityScope: String {
        localized("health_activity_scope", en: "What counts", de: "Was zählt")
    }

    static var healthActivityScopeWorkouts: String {
        localized("health_activity_scope_workouts", en: "Workouts only", de: "Nur Trainings")
    }

    static var healthActivityScopeAll: String {
        localized("health_activity_scope_all", en: "All active energy", de: "Gesamte Aktivitätsenergie")
    }

    static var healthActivityScopeDesc: String {
        localized(
            "health_activity_scope_desc",
            en: "All active energy includes everyday movement such as walking, as Apple Health shows it. If your goal already covers that, credit a smaller share of it in your daily goals. A change recalculates the last 90 days; days you entered by hand stay as they are.",
            de: "Die gesamte Aktivitätsenergie enthält auch Alltagsbewegung wie Gehen, so wie Apple Health sie zeigt. Wenn dein Ziel sie schon einrechnet, rechne in den Tageszielen einen kleineren Anteil an. Eine Änderung berechnet die letzten 90 Tage neu. Von Hand erfasste Tage bleiben, wie sie sind."
        )
    }

    static var healthReadingSection: String {
        localized("health_reading_section", en: "Reading from Health", de: "Aus Health lesen")
    }

    static var healthWritingSection: String {
        localized("health_writing_section", en: "Writing to Health", de: "In Health schreiben")
    }

    static var healthNutrientsSection: String {
        localized(
            "health_nutrients_section",
            en: "Nutrients (Writing to Health)",
            de: "Nährstoffe (in Health schreiben)"
        )
    }

    static func healthLastSynced(_ when: String) -> String {
        localized(
            "health_last_synced",
            en: "Last synced \(when)",
            de: "Zuletzt synchronisiert \(when)"
        )
    }

    static var healthConnectFooter: String {
        localized(
            "health_connect_footer",
            en: "Connecting enables the weight import from Apple Health. Each data type below can be enabled individually — its permission is requested when you turn it on.",
            de: "Beim Verbinden wird der Gewichtsimport aus Apple Health aktiviert. Jeder Datentyp unten lässt sich einzeln aktivieren — die Berechtigung wird erst beim Einschalten angefragt."
        )
    }

    static var healthDisconnectFooter: String {
        localized(
            "health_disconnect_footer",
            en: "Disconnecting turns off all syncing with Apple Health. To revoke granted permissions, use the Health app.",
            de: "Beim Trennen wird die gesamte Synchronisierung mit Apple Health deaktiviert. Um erteilte Berechtigungen zu widerrufen, verwende die Health-App."
        )
    }

    static var healthReadingFooter: String {
        localized(
            "health_reading_footer",
            en: "Data recorded in Apple Health (e.g. by a smart scale or Apple Watch) is imported automatically. Apple doesn't share its own Sleep Score with other apps, so nights arrive with an estimate based on their duration, your usual bedtime and how often you woke — close to Apple's number, but not identical. You can edit it.",
            de: "In Apple Health aufgezeichnete Daten (z. B. von einer smarten Waage oder der Apple Watch) werden automatisch importiert. Apple gibt den eigenen Schlafscore nicht an andere Apps weiter — Nächte erhalten deshalb einen Schätzwert aus Dauer, üblicher Schlafenszeit und Aufwachvorgängen. Er liegt nahe an Apples Wert, ist aber nicht identisch, und lässt sich bearbeiten."
        )
    }

    static var healthReimportSleep: String {
        localized(
            "health_reimport_sleep",
            en: "Re-import Nights from Health",
            de: "Nächte aus Health neu importieren"
        )
    }

    static var healthReimportSleepConfirm: String {
        localized(
            "health_reimport_sleep_confirm",
            en: "Replace the last 90 days of sleep entries with what Apple Health has recorded. Nights you edited by hand and nights Health has no record of will be overwritten or left behind.",
            de: "Ersetzt die Schlafeinträge der letzten 90 Tage durch die Aufzeichnungen aus Apple Health. Von Hand bearbeitete Nächte und Nächte ohne Health-Aufzeichnung werden überschrieben bzw. bleiben unverändert."
        )
    }

    static func healthReimportSleepResult(_ count: Int) -> String {
        localized(
            "health_reimport_sleep_result",
            en: count == 1 ? "1 night updated" : "\(count) nights updated",
            de: count == 1 ? "1 Nacht aktualisiert" : "\(count) Nächte aktualisiert"
        )
    }

    static var healthWritingFooter: String {
        localized(
            "health_writing_footer",
            en: "Weight and sleep logged in the app and the day's total of your water counter are saved to Apple Health. Leave these off if another device or app already records them — you would get duplicates.",
            de: "In der App erfasstes Gewicht, erfasster Schlaf und die Tagessumme deines Wasserzählers werden in Apple Health gespeichert. Lass dies aus, wenn ein anderes Gerät oder eine andere App sie bereits aufzeichnet — sonst entstehen Duplikate."
        )
    }

    static var healthWaterCounter: String {
        localized("health_water_counter", en: "Water Counter", de: "Wasserzähler")
    }

    static var healthNutrientsFooter: String {
        localized(
            "health_nutrients_footer",
            en: "What each meal contains of the enabled nutrients is written to Apple Health with its time, whenever you log, edit or delete food entries.",
            de: "Die aktivierten Nährstoffe jeder Mahlzeit werden mit ihrer Uhrzeit in Apple Health geschrieben, sobald du Einträge erfasst, bearbeitest oder löschst."
        )
    }

    // MARK: - Scanner

    static var scanBarcode: String {
        localized("scan_barcode", en: "Scan Barcode", de: "Barcode scannen")
    }

    static var lookingUp: String {
        localized("looking_up", en: "Looking up barcode...", de: "Barcode wird gesucht...")
    }

    static var notFound: String {
        localized(
            "not_found",
            en: "No food found for this barcode",
            de: "Kein Lebensmittel für diesen Barcode gefunden"
        )
    }

    static var barcodeLookupFailed: String {
        localized(
            "barcode_lookup_failed",
            en: "Couldn't look up the barcode",
            de: "Barcode konnte nicht nachgeschlagen werden"
        )
    }

    static var barcodeLookupFailedHint: String {
        localized(
            "barcode_lookup_failed_hint",
            en: "Check your connection and try again",
            de: "Verbindung prüfen und erneut versuchen"
        )
    }

    static var scanAgain: String {
        localized("scan_again", en: "Scan again", de: "Erneut scannen")
    }

    static var cameraRequired: String {
        localized(
            "camera_required",
            en: "Camera access required",
            de: "Kamerazugriff erforderlich"
        )
    }

    static var openSettings: String {
        localized("open_settings", en: "Open Settings", de: "Einstellungen öffnen")
    }

    static var enableCameraHint: String {
        localized(
            "enable_camera_hint",
            en: "Enable camera access in Settings to scan barcodes.",
            de: "Aktiviere den Kamerazugriff in den Einstellungen, um Barcodes zu scannen."
        )
    }

    static var createFoodForBarcode: String {
        localized(
            "create_food_for_barcode",
            en: "Create food for this barcode",
            de: "Lebensmittel für diesen Barcode erstellen"
        )
    }

    static var torch: String {
        localized("torch", en: "Torch", de: "Taschenlampe")
    }

    static var torchOn: String {
        localized("torch_on", en: "Turn on torch", de: "Taschenlampe einschalten")
    }

    static var torchOff: String {
        localized("torch_off", en: "Turn off torch", de: "Taschenlampe ausschalten")
    }

    // MARK: - Nutrition label scanner

    static var scanLabel: String {
        localized("scan_label", en: "Scan nutrition label", de: "Nährwerte scannen")
    }

    static var scanLabelFooter: String {
        localized(
            "scan_label_footer",
            en: "Photograph a nutrition facts panel to prefill the values below.",
            de: "Fotografiere eine Nährwerttabelle, um die Werte unten zu übernehmen."
        )
    }

    static var scanLabelHint: String {
        localized(
            "scan_label_hint",
            en: "Capture or choose a clear, straight-on photo of the nutrition facts panel.",
            de: "Nimm ein klares, gerades Foto der Nährwerttabelle auf oder wähle eines aus."
        )
    }

    static var scanningLabel: String {
        localized("scanning_label", en: "Reading nutrition facts...", de: "Nährwerte werden gelesen...")
    }

    static var takePhoto: String {
        localized("take_photo", en: "Take Photo", de: "Foto aufnehmen")
    }

    static var choosePhoto: String {
        localized("choose_photo", en: "Choose Photo", de: "Foto auswählen")
    }

    // MARK: - Food image

    static var foodPhoto: String {
        localized("food_photo", en: "Food photo", de: "Lebensmittelfoto")
    }

    static var recipePhoto: String {
        localized("recipe_photo", en: "Recipe photo", de: "Rezeptfoto")
    }

    static var removePhoto: String {
        localized("remove_photo", en: "Remove photo", de: "Foto entfernen")
    }

    static var cropPhoto: String {
        localized("crop_photo", en: "Crop photo", de: "Foto zuschneiden")
    }

    static var useThisPhoto: String {
        localized("use_this_photo", en: "Use photo", de: "Foto verwenden")
    }

    static var cropPhotoHint: String {
        localized(
            "crop_photo_hint",
            en: "Drag and pinch to frame the square",
            de: "Ziehen und zoomen, um den Ausschnitt zu wählen"
        )
    }

    static var removeBackground: String {
        localized("remove_background", en: "Remove background", de: "Hintergrund entfernen")
    }

    static var noSubjectFound: String {
        localized("no_subject_found", en: "No subject found", de: "Kein Motiv gefunden")
    }

    static var removeBackgroundFailed: String {
        localized(
            "remove_background_failed",
            en: "Couldn't remove the background.",
            de: "Der Hintergrund konnte nicht entfernt werden."
        )
    }

    static var reviewPhoto: String {
        localized("review_photo", en: "Review photo", de: "Foto prüfen")
    }

    static var photoSaveFailed: String {
        localized(
            "photo_save_failed",
            en: "Couldn't save the photo.",
            de: "Das Foto konnte nicht gespeichert werden."
        )
    }

    static var scanLabelNoData: String {
        localized(
            "scan_label_no_data",
            en: "Couldn't read the nutrition values. Try a clearer, straight-on photo.",
            de: "Die Nährwerte konnten nicht gelesen werden. Versuche ein klareres, gerades Foto."
        )
    }

    static var scanLabelFailed: String {
        localized(
            "scan_label_failed",
            en: "Couldn't process the image.",
            de: "Das Bild konnte nicht verarbeitet werden."
        )
    }

    static var additionalNutrients: String {
        localized("additional_nutrients", en: "Additional Nutrients", de: "Weitere Nährstoffe")
    }

    static var addNutrient: String {
        localized("add_nutrient", en: "Add Nutrient", de: "Nährstoff hinzufügen")
    }

    static var sugar: String {
        localized("sugar", en: "Sugar", de: "Zucker")
    }

    static var saturatedFat: String {
        localized("saturated_fat", en: "Saturated Fat", de: "Gesättigte Fettsäuren")
    }

    static var salt: String {
        localized("salt", en: "Salt", de: "Salz")
    }

    static var sodium: String {
        localized("sodium", en: "Sodium", de: "Natrium")
    }

    // MARK: - Login

    static var trackNutrition: String {
        localized(
            "track_nutrition",
            en: "Track your nutrition",
            de: "Verfolge deine Ernährung"
        )
    }

    static var signIn: String {
        localized("sign_in", en: "Sign in", de: "Anmelden")
    }

    static var signInWithInfomaniak: String {
        localized(
            "sign_in_with_infomaniak",
            en: "Continue with Infomaniak",
            de: "Mit Infomaniak fortfahren"
        )
    }

    static var signInWithGoogle: String {
        localized("sign_in_with_google", en: "Continue with Google", de: "Mit Google fortfahren")
    }

    static var signInWithPasswordOrPasskey: String {
        localized("sign_in_with_password_or_passkey", en: "Password or passkey", de: "Passwort oder Passkey")
    }

    static var signInWithPasskey: String {
        localized("sign_in_with_passkey", en: "Continue with a passkey", de: "Mit Passkey fortfahren")
    }

    static var signInChooseProvider: String {
        localized("sign_in_choose_provider", en: "Choose sign-in method", de: "Anmeldemethode wählen")
    }

    static var signInChooseProviderHint: String {
        localized(
            "sign_in_choose_provider_hint",
            en: "Use the same method as your existing account. A different method opens a separate account.",
            de: "Verwende dieselbe Methode wie bei deinem bestehenden Konto. Eine andere Methode öffnet ein separates Konto."
        )
    }

    static var appleSignInUnavailable: String {
        localized(
            "apple_sign_in_unavailable",
            en: "Sign in with Apple isn't available. Make sure you're signed in to your Apple Account in Settings, or use another sign-in option or continue without an account.",
            de: "Anmelden mit Apple ist nicht verfügbar. Stelle sicher, dass du in den Einstellungen bei deinem Apple-Account angemeldet bist, oder nutze eine andere Anmeldeoption oder fahre ohne Konto fort."
        )
    }

    static var appleSignInFailed: String {
        localized(
            "apple_sign_in_failed",
            en: "Sign in with Apple failed. Please try again, use another sign-in option or continue without an account.",
            de: "Anmelden mit Apple ist fehlgeschlagen. Versuche es erneut, nutze eine andere Anmeldeoption oder fahre ohne Konto fort."
        )
    }

    static var continueWithoutAccount: String {
        localized(
            "continue_without_account",
            en: "Continue without account",
            de: "Ohne Konto fortfahren"
        )
    }

    static var localModeExplainer: String {
        localized(
            "local_mode_explainer",
            en: "Your data stays on this device. Sign in later anytime to sync.",
            de: "Deine Daten bleiben auf diesem Gerät. Du kannst dich jederzeit später anmelden, um zu synchronisieren."
        )
    }

    static var sessionExpiredTitle: String {
        localized("session_expired_title", en: "Session expired", de: "Sitzung abgelaufen")
    }

    static var sessionExpiredMessage: String {
        localized(
            "session_expired_message",
            en: "Your data is safe on this device. Sign in again to keep syncing.",
            de: "Deine Daten sind auf diesem Gerät gespeichert. Melde dich erneut an, um weiter zu synchronisieren."
        )
    }

    static var notNow: String {
        localized("not_now", en: "Not now", de: "Nicht jetzt")
    }

    // MARK: - Local mode / Account

    static var localModeStatus: String {
        localized(
            "local_mode_status",
            en: "Local mode — data only on this device",
            de: "Lokaler Modus — Daten nur auf diesem Gerät"
        )
    }

    static var signInToSync: String {
        localized("sign_in_to_sync", en: "Sign in to sync", de: "Anmelden zum Synchronisieren")
    }

    // MARK: - Migration

    static var migrationAccountHasData: String {
        localized(
            "migration_account_has_data",
            en: "Your account already has data",
            de: "Dein Konto enthält bereits Daten"
        )
    }

    static var migrationChoiceDescription: String {
        localized(
            "migration_choice_description",
            en: "You can upload the data stored on this device to your account, "
                + "or discard it and continue with your account data only.",
            de: "Du kannst die auf diesem Gerät gespeicherten Daten in dein Konto hochladen "
                + "oder sie verwerfen und nur mit deinen Kontodaten fortfahren."
        )
    }

    static func migrationUploadItems(_ count: Int) -> String {
        localized(
            "migration_upload_items",
            en: "Upload local data (\(count) items)",
            de: "Lokale Daten hochladen (\(count) Einträge)"
        )
    }

    static var migrationStartFresh: String {
        localized(
            "migration_start_fresh",
            en: "Start fresh (discard local data)",
            de: "Neu beginnen (lokale Daten verwerfen)"
        )
    }

    static var migrationDiscardTitle: String {
        localized(
            "migration_discard_title",
            en: "Discard local data?",
            de: "Lokale Daten verwerfen?"
        )
    }

    static var migrationDiscardMessage: String {
        localized(
            "migration_discard_message",
            en: "All foods, recipes, log entries and other data stored on this device "
                + "will be permanently deleted. The data in your account is kept.",
            de: "Alle Lebensmittel, Rezepte, Einträge und sonstigen Daten auf diesem Gerät "
                + "werden dauerhaft gelöscht. Die Daten in deinem Konto bleiben erhalten."
        )
    }

    static var discard: String {
        localized("discard", en: "Discard", de: "Verwerfen")
    }

    static var migrationUploading: String {
        localized("migration_uploading", en: "Uploading your data", de: "Deine Daten werden hochgeladen")
    }

    static var migrationFailedTitle: String {
        localized("migration_failed_title", en: "Upload failed", de: "Hochladen fehlgeschlagen")
    }

    static var migrationFailureSafe: String {
        localized(
            "migration_failure_safe",
            en: "Your local data is safe — already uploaded items are not lost and the "
                + "upload continues where it stopped.",
            de: "Deine lokalen Daten sind sicher — bereits hochgeladene Einträge gehen nicht "
                + "verloren und das Hochladen wird dort fortgesetzt, wo es aufgehört hat."
        )
    }

    static func migrationStepLabel(_ step: MigrationStep) -> String {
        switch step {
        case .prepare:
            localized("migration_step_prepare", en: "Preparing", de: "Vorbereiten")
        case .foods:
            localized("migration_step_foods", en: "Uploading foods", de: "Lebensmittel hochladen")
        case .recipes:
            localized("migration_step_recipes", en: "Uploading recipes", de: "Rezepte hochladen")
        case .mealPlan:
            localized("migration_step_meal_plan", en: "Uploading the meal plan", de: "Menüplan hochladen")
        case .entries:
            localized("migration_step_entries", en: "Uploading entries", de: "Einträge hochladen")
        case .weights:
            localized("migration_step_weights", en: "Uploading weight entries", de: "Gewichtseinträge hochladen")
        case .sleep:
            localized("migration_step_sleep", en: "Uploading sleep entries", de: "Schlafeinträge hochladen")
        case .supplements:
            localized("migration_step_supplements", en: "Uploading supplements", de: "Supplements hochladen")
        case .supplementLogs:
            localized(
                "migration_step_supplement_logs",
                en: "Uploading supplement logs",
                de: "Supplement-Einnahmen hochladen"
            )
        case .goals:
            localized("migration_step_goals", en: "Uploading goals", de: "Ziele hochladen")
        case .preferences:
            localized("migration_step_preferences", en: "Uploading preferences", de: "Einstellungen hochladen")
        case .dayProperties:
            localized(
                "migration_step_day_properties",
                en: "Uploading day properties",
                de: "Tageseigenschaften hochladen"
            )
        case .reminders:
            localized("migration_step_reminders", en: "Uploading reminders", de: "Erinnerungen hochladen")
        case .training:
            localized("migration_step_training", en: "Uploading workouts", de: "Workouts hochladen")
        }
    }

    // MARK: - Day Properties

    static var fastingDay: String {
        localized("fasting_day", en: "Fasting Day", de: "Fastentag")
    }

    static var fastingDayToggle: String {
        localized(
            "fasting_day_toggle",
            en: "Mark as fasting day",
            de: "Als Fastentag markieren"
        )
    }

    static var fastingDayDescription: String {
        localized(
            "fasting_day_description",
            en: "Include this 0-calorie day in statistics and predictions",
            de: "Diesen 0-Kalorien-Tag in Statistiken und Prognosen einbeziehen"
        )
    }

    // MARK: - Fasting Tracker

    static var fasting: String {
        localized("fasting", en: "Fasting", de: "Fasten")
    }

    static var startFast: String {
        localized("start_fast", en: "Start Fast", de: "Fasten starten")
    }

    static var endFast: String {
        localized("end_fast", en: "End Fast", de: "Fasten beenden")
    }

    static var fastingProtocol: String {
        localized("fasting_protocol", en: "Protocol", de: "Protokoll")
    }

    static var fastingStarted: String {
        localized("fasting_started", en: "Started", de: "Gestartet")
    }

    static var fastingEnds: String {
        localized("fasting_ends", en: "Ends", de: "Endet")
    }

    static var fastingChangeTarget: String {
        localized("fasting_change_target", en: "Change Target", de: "Ziel ändern")
    }

    static var fastingTargetReached: String {
        localized("fasting_target_reached", en: "Target reached", de: "Ziel erreicht")
    }

    static var fastingNoHistory: String {
        localized("fasting_no_history", en: "No fasts yet", de: "Noch kein Fasten")
    }

    static var fastingNotRunning: String {
        localized(
            "fasting_not_running",
            en: "Pick a protocol and start your fast",
            de: "Wähle ein Protokoll und starte dein Fasten"
        )
    }

    static var fastingLiveActivityHint: String {
        localized(
            "fasting_live_activity_hint",
            en: "Enable Live Activities in Settings to see the timer on your Lock Screen",
            de: "Aktiviere Live-Aktivitäten in den Einstellungen, um den Timer auf dem Sperrbildschirm zu sehen"
        )
    }

    static var fastingEndConfirmation: String {
        localized(
            "fasting_end_confirmation",
            en: "End your fast? Ending saves it to your history and marks today as a fasting day. Discarding removes it without saving.",
            de: "Fasten beenden? Beim Beenden wird es im Verlauf gespeichert und heute als Fastentag markiert. Beim Verwerfen wird nichts gespeichert."
        )
    }

    static var fastingDiscard: String {
        localized("fasting_discard", en: "Discard Without Saving", de: "Verwerfen ohne Speichern")
    }

    static var fastingHistoryHint: String {
        localized(
            "fasting_history_hint",
            en: "Tap a fast to edit or delete it",
            de: "Tippe auf ein Fasten, um es zu bearbeiten oder zu löschen"
        )
    }

    static var fastingStartedAt: String {
        localized("fasting_started_at", en: "Started at", de: "Gestartet um")
    }

    static var fastingStartNow: String {
        localized("fasting_start_now", en: "Now", de: "Jetzt")
    }

    static var fastingAdjustStart: String {
        localized("fasting_adjust_start", en: "Adjust Start", de: "Start anpassen")
    }

    static var fastingAdjustStartHint: String {
        localized(
            "fasting_adjust_start_hint",
            en: "Forgot to start the timer? Move the start back and the timer, Lock Screen and history all count from there.",
            de: "Timer vergessen? Verschiebe den Start nach hinten – Timer, Sperrbildschirm und Verlauf zählen dann ab dort."
        )
    }

    static var fastingEditFast: String {
        localized("fasting_edit_fast", en: "Edit Fast", de: "Fasten bearbeiten")
    }

    static var fastingEnded: String {
        localized("fasting_ended", en: "Ended", de: "Beendet")
    }

    static var fastingTarget: String {
        localized("fasting_target", en: "Target", de: "Ziel")
    }

    static var fastingInvalidRange: String {
        localized(
            "fasting_invalid_range",
            en: "The end must be after the start",
            de: "Das Ende muss nach dem Start liegen"
        )
    }

    static func fastingTargetHours(_ hours: Int) -> String {
        localized("fasting_target_hours", en: "\(hours) h target", de: "\(hours) h Ziel")
    }

    static func fastingOfTargetHours(_ hours: Int) -> String {
        localized("fasting_of_target_hours", en: "of \(hours) h", de: "von \(hours) h")
    }

    static func fastingProtocolDescription(fasting: Int, eating: Int) -> String {
        localized(
            "fasting_protocol_description",
            en: "Fast for \(fasting) h, eat within \(eating) h",
            de: "\(fasting) h fasten, innerhalb von \(eating) h essen"
        )
    }

    static func fastingCustomDescription(_ hours: Int) -> String {
        localized(
            "fasting_custom_description",
            en: "Fast for \(hours) h",
            de: "\(hours) h fasten"
        )
    }

    // MARK: - Weight (additional)

    static var latestWeight: String {
        localized("latest_weight", en: "Latest", de: "Aktuell")
    }

    static var trendWeight: String {
        localized("trend_weight", en: "Trend", de: "Trend")
    }

    static var delta7d: String {
        localized("delta_7d", en: "7d Change", de: "7-Tage-Änderung")
    }

    static var showAll: String {
        localized("show_all", en: "Show all", de: "Alle anzeigen")
    }

    static var trendRising: String {
        localized("trend_rising", en: "Rising", de: "Steigend")
    }

    static var trendFalling: String {
        localized("trend_falling", en: "Falling", de: "Fallend")
    }

    static var trendSteady: String {
        localized("trend_steady", en: "Steady", de: "Stabil")
    }

    static func deltaPerWeek(_ formatted: String) -> String {
        localized("delta_per_week", en: "\(formatted) / 7d", de: "\(formatted) / 7T")
    }

    static var projected: String {
        localized("projected", en: "Projected", de: "Prognose")
    }

    static var projection14d: String {
        localized("projection_14d", en: "14d", de: "14T")
    }

    static var projection30d: String {
        localized("projection_30d", en: "30d", de: "30T")
    }

    static var projection60d: String {
        localized("projection_60d", en: "60d", de: "60T")
    }

    static var movingAverage7d: String {
        localized("moving_average_7d", en: "7d avg", de: "7T Ø")
    }

    static var notes: String {
        localized("notes", en: "Notes", de: "Notizen")
    }

    // MARK: - Sleep

    static var sleep: String {
        localized("sleep", en: "Sleep", de: "Schlaf")
    }

    static var logSleep: String {
        localized("log_sleep", en: "Log Sleep", de: "Schlaf erfassen")
    }

    static var sleepDuration: String {
        localized("sleep_duration", en: "Duration", de: "Dauer")
    }

    static var sleepQuality: String {
        localized("sleep_quality", en: "Quality", de: "Qualität")
    }

    static var sleepQualityPoor: String {
        localized("sleep_quality_poor", en: "Poor", de: "Schlecht")
    }

    static var sleepQualityGreat: String {
        localized("sleep_quality_great", en: "Great", de: "Gut")
    }

    static var bedtime: String {
        localized("sleep_bedtime", en: "Bedtime", de: "Schlafenszeit")
    }

    static var wakeTime: String {
        localized("sleep_wake_time", en: "Wake time", de: "Aufwachzeit")
    }

    static var wakeUps: String {
        localized("sleep_wake_ups", en: "Wake-ups", de: "Aufwachphasen")
    }

    static var bedAndWakeTimes: String {
        localized("bed_and_wake_times", en: "Bed & wake times", de: "Schlafens- & Aufwachzeit")
    }

    static var lastNight: String {
        localized("last_night", en: "Last night", de: "Letzte Nacht")
    }

    static var sevenDayAverage: String {
        localized("seven_day_average", en: "7d average", de: "7T-Schnitt")
    }

    static var hours: String {
        localized("hours", en: "Hours", de: "Stunden")
    }

    static var minutes: String {
        localized("minutes", en: "Minutes", de: "Minuten")
    }

    static var hoursShort: String {
        localized("hours_short", en: "hr", de: "Std")
    }

    static var minutesShort: String {
        localized("minutes_short", en: "min", de: "Min")
    }

    // MARK: - Insights (additional)

    static var calendarHeatmap: String {
        localized("calendar_heatmap", en: "Calendar", de: "Kalender")
    }

    static var macroBalance: String {
        localized("macro_balance", en: "Macro Balance", de: "Makro-Balance")
    }

    static var onTarget: String {
        localized("on_target", en: "On Target", de: "Im Ziel")
    }

    static var hasEntries: String {
        localized("has_entries", en: "Has Entries", de: "Einträge vorhanden")
    }

    static var noData: String {
        localized("no_data", en: "No data", de: "Keine Daten")
    }

    static var average: String {
        localized("average", en: "Avg", de: "Ø")
    }

    static var avgCalories: String {
        localized("avg_calories", en: "Avg Calories", de: "Ø Kalorien")
    }

    // MARK: - Visible Nutrients (additional)

    static var selectAll: String {
        localized("select_all", en: "Select All", de: "Alle auswählen")
    }

    static var deselectAll: String {
        localized("deselect_all", en: "Deselect All", de: "Alle abwählen")
    }

    static var fatBreakdownCategory: String {
        localized(
            "fat_breakdown_category",
            en: "Fat Breakdown",
            de: "Fettaufschlüsselung"
        )
    }

    static var sugarsAndCarbs: String {
        localized("sugars_and_carbs", en: "Sugars & Carbs", de: "Zucker & Kohlenhydrate")
    }

    // MARK: - Maintenance (additional)

    static var avgDailyIntake: String {
        localized("avg_daily_intake", en: "Avg Daily Intake", de: "Ø Tagesaufnahme")
    }

    static var dailyDeficitSurplus: String {
        localized(
            "daily_deficit_surplus",
            en: "Daily Surplus/Deficit",
            de: "Täglicher Überschuss/Defizit"
        )
    }

    static var weightChange: String {
        localized("weight_change", en: "Weight Change", de: "Gewichtsänderung")
    }

    static var fatChange: String {
        localized("fat_change", en: "Fat Change", de: "Fettänderung")
    }

    static var muscleChange: String {
        localized("muscle_change", en: "Muscle Change", de: "Muskeländerung")
    }

    static var totalDays: String {
        localized("total_days", en: "Total Days", de: "Gesamttage")
    }

    static var weightEntries: String {
        localized("weight_entries", en: "Weight Entries", de: "Gewichtseinträge")
    }

    static var foodEntryDays: String {
        localized("food_entry_days", en: "Food Entry Days", de: "Tage mit Einträgen")
    }

    static var coverage: String {
        localized("coverage", en: "Coverage", de: "Abdeckung")
    }

    static var startWeight: String {
        localized("start_weight", en: "Start Weight", de: "Startgewicht")
    }

    static var endWeight: String {
        localized("end_weight", en: "End Weight", de: "Endgewicht")
    }

    static var lowCoverageWarning: String {
        localized(
            "low_coverage_warning",
            en: "Low data coverage may affect accuracy",
            de: "Geringe Datenabdeckung kann die Genauigkeit beeinflussen"
        )
    }

    static var maintenanceInsufficientData: String {
        localized(
            "maintenance_insufficient_data",
            en: "Not enough data. Log at least two weights and some food in this range.",
            de: "Nicht genug Daten. Erfasse mindestens zwei Gewichte und einige Mahlzeiten in diesem Zeitraum."
        )
    }

    static var kcalPerDay: String {
        localized("kcal_per_day", en: "kcal/day", de: "kcal/Tag")
    }

    static var fatLabel: String {
        localized("fat_label", en: "Fat", de: "Fett")
    }

    static var muscleLabel: String {
        localized("muscle_label", en: "Muscle", de: "Muskel")
    }

    // MARK: - Supplement History (additional)

    static var taken: String {
        localized("taken", en: "Taken", de: "Eingenommen")
    }

    static var noHistoryForPeriod: String {
        localized(
            "no_history_for_period",
            en: "No history for this period",
            de: "Kein Verlauf für diesen Zeitraum"
        )
    }

    static var from: String {
        localized("from", en: "From", de: "Von")
    }

    static var to: String {
        localized("to", en: "To", de: "Bis")
    }

    static var dateRange: String {
        localized("date_range", en: "Date Range", de: "Zeitraum")
    }

    // MARK: - Navigation Tabs

    static var navigationTabs: String {
        localized("navigation_tabs", en: "Navigation Tabs", de: "Navigationsleiste")
    }

    // MARK: - Entries (additional)

    static func entriesCopied(_ count: Int) -> String {
        localized("entries_copied", en: "\(count) entries copied", de: "\(count) Einträge kopiert")
    }

    static var failedToCopy: String {
        localized(
            "failed_to_copy",
            en: "Failed to copy entries",
            de: "Einträge konnten nicht kopiert werden"
        )
    }

    static func copyConfirmation(to date: String) -> String {
        localized(
            "copy_confirmation",
            en: "Copy all entries from yesterday to \(date)?",
            de: "Alle Einträge von gestern nach \(date) kopieren?"
        )
    }

    // MARK: - NOVA Groups

    static var novaUnprocessed: String {
        localized("nova_unprocessed", en: "Unprocessed", de: "Unverarbeitet")
    }

    static var novaProcessedIngredients: String {
        localized(
            "nova_processed_ingredients",
            en: "Processed ingredients",
            de: "Verarbeitete Zutaten"
        )
    }

    static var novaProcessed: String {
        localized("nova_processed", en: "Processed", de: "Verarbeitet")
    }

    static var novaUltraProcessed: String {
        localized(
            "nova_ultra_processed",
            en: "Ultra-processed",
            de: "Hochverarbeitet"
        )
    }

    static func novaGroupDescription(_ group: Int) -> String {
        switch group {
        case 1: novaUnprocessed
        case 2: novaProcessedIngredients
        case 3: novaProcessed
        case 4: novaUltraProcessed
        default: localized("nova_unknown", en: "Unknown", de: "Unbekannt")
        }
    }

    // MARK: - AI Meal Estimation

    static var date: String {
        localized("date", en: "Date", de: "Datum")
    }

    static var aiMealEstimate: String {
        localized("ai_meal_estimate", en: "AI Meal Estimate", de: "KI-Mahlzeitenschätzung")
    }

    static var aiMealWhatDidYouEat: String {
        localized("ai_meal_what_did_you_eat", en: "What did you eat?", de: "Was hast du gegessen?")
    }

    static var aiMealDescriptionPlaceholder: String {
        localized(
            "ai_meal_description_placeholder",
            en: "Describe your meal, e.g. \"2 eggs and a slice of toast\"",
            de: "Beschreibe deine Mahlzeit, z. B. \"2 Eier und eine Scheibe Toast\""
        )
    }

    static var aiMealEstimateButton: String {
        localized("ai_meal_estimate_button", en: "Estimate & Review", de: "Schätzen & prüfen")
    }

    static var aiMealEstimating: String {
        localized("ai_meal_estimating", en: "Estimating...", de: "Wird geschätzt...")
    }

    static var aiMealDeviceNotEligible: String {
        localized(
            "ai_meal_device_not_eligible",
            en: "This device doesn't support Apple Intelligence.",
            de: "Dieses Gerät unterstützt Apple Intelligence nicht."
        )
    }

    static var aiMealAppleIntelligenceDisabled: String {
        localized(
            "ai_meal_apple_intelligence_disabled",
            en: "Enable Apple Intelligence in Settings to use this feature.",
            de: "Aktiviere Apple Intelligence in den Einstellungen, um diese Funktion zu nutzen."
        )
    }

    static var aiMealModelNotReady: String {
        localized(
            "ai_meal_model_not_ready",
            en: "The on-device model is still downloading. Try again soon.",
            de: "Das Modell auf dem Gerät wird noch heruntergeladen. Versuche es bald erneut."
        )
    }

    static var aiMealOsUnsupported: String {
        localized(
            "ai_meal_os_unsupported",
            en: "This feature requires iOS 26 or later.",
            de: "Diese Funktion benötigt iOS 26 oder neuer."
        )
    }

    static var aiMealGuardrailError: String {
        localized(
            "ai_meal_guardrail_error",
            en: "Couldn't process that description. Try rephrasing it.",
            de: "Diese Beschreibung konnte nicht verarbeitet werden. Formuliere sie anders."
        )
    }

    static var aiMealContextWindowError: String {
        localized(
            "ai_meal_context_window_error",
            en: "That description is too long. Try a shorter one.",
            de: "Diese Beschreibung ist zu lang. Versuche eine kürzere."
        )
    }

    static var aiMealUnsupportedLanguageError: String {
        localized(
            "ai_meal_unsupported_language_error",
            en: "Try describing your meal in English or German.",
            de: "Beschreibe deine Mahlzeit auf Englisch oder Deutsch."
        )
    }

    static var aiMealGenerationError: String {
        localized(
            "ai_meal_generation_error",
            en: "Couldn't estimate this meal. Try again.",
            de: "Diese Mahlzeit konnte nicht geschätzt werden. Versuche es erneut."
        )
    }

    static var aiMealDecodingError: String {
        localized(
            "ai_meal_decoding_error",
            en: "The on-device model returned an answer that couldn't be read, even after trying again. "
                + "Try again, or describe the meal in fewer words.",
            de: "Das Modell auf dem Gerät hat auch nach einem erneuten Versuch eine unlesbare Antwort geliefert. "
                + "Versuche es erneut oder beschreibe die Mahlzeit kürzer."
        )
    }

    static var aiMealReviewTitle: String {
        localized("ai_meal_review_title", en: "Review Estimate", de: "Schätzung überprüfen")
    }

    static var aiMealDisclaimer: String {
        localized(
            "ai_meal_disclaimer",
            en: "AI estimate — verify before logging.",
            de: "KI-Schätzung — vor dem Eintragen überprüfen."
        )
    }

    static func aiMealMatched(_ foodName: String) -> String {
        localized("ai_meal_matched", en: "Matched: \(foodName)", de: "Zugeordnet: \(foodName)")
    }

    static var aiMealLowConfidence: String {
        localized("ai_meal_low_confidence", en: "Low confidence", de: "Geringe Sicherheit")
    }

    /// What `AIMealReviewView` says under an item `MealEstimateValidator`
    /// doubts (or corrected). Phrased for someone about to edit the numbers.
    static func aiMealWarning(_ warning: MealEstimateWarning) -> String {
        switch warning {
        case .macrosExceedPortion:
            localized(
                "ai_meal_warning_macros_exceed_portion",
                en: "Protein, carbs, fat and fiber add up to more than the portion weighs. Check these values.",
                de: "Eiweiß, Kohlenhydrate, Fett und Ballaststoffe wiegen zusammen mehr als die Portion. "
                    + "Bitte Werte prüfen."
            )
        case .caloriesExceedPortion:
            localized(
                "ai_meal_warning_calories_exceed_portion",
                en: "More calories than this portion can hold. Check these values.",
                de: "Mehr Kalorien, als diese Portion enthalten kann. Bitte Werte prüfen."
            )
        case .caloriesInconsistent:
            localized(
                "ai_meal_warning_calories_inconsistent",
                en: "Calories don't match the macros. Check these values.",
                de: "Die Kalorien passen nicht zu den Makros. Bitte Werte prüfen."
            )
        case .duplicatesListedIngredients:
            localized(
                "ai_meal_warning_duplicates_ingredients",
                en: "Probably already counted in the ingredients below, so it is switched off.",
                de: "Vermutlich schon in den Zutaten unten enthalten und deshalb ausgeschaltet."
            )
        case .caloriesRecalculated:
            localized(
                "ai_meal_warning_calories_recalculated",
                en: "Calories were recalculated from the macros.",
                de: "Die Kalorien wurden aus den Makros neu berechnet."
            )
        }
    }

    static var aiMealNoItemsFound: String {
        localized(
            "ai_meal_no_items_found",
            en: "No items were found in that description",
            de: "In dieser Beschreibung wurden keine Einträge gefunden"
        )
    }

    static func aiMealLogItems(_ count: Int) -> String {
        localized(
            "ai_meal_log_items",
            en: count == 1 ? "Log 1 Item" : "Log \(count) Items",
            de: count == 1 ? "1 Eintrag protokollieren" : "\(count) Einträge protokollieren"
        )
    }

    static func aiMealItemsLogged(_ count: Int) -> String {
        localized(
            "ai_meal_items_logged",
            en: count == 1 ? "1 item logged" : "\(count) items logged",
            de: count == 1 ? "1 Eintrag protokolliert" : "\(count) Einträge protokolliert"
        )
    }

    // MARK: - AI Task Queue

    static var aiTaskPhotoSectionTitle: String {
        localized("ai_task_photo_section_title", en: "Attach a Photo", de: "Foto anhängen")
    }

    static func aiTaskPhotoHint(_ count: Int) -> String {
        localized(
            "ai_task_photo_hint",
            en: "Add up to \(count) photos — the dish, the packaging, a nutrition label.",
            de: "Bis zu \(count) Fotos – das Gericht, die Verpackung, eine Nährwerttabelle."
        )
    }

    static var aiTaskSendButton: String {
        localized("ai_task_send_button", en: "Send to My Assistant", de: "An meinen Assistenten senden")
    }

    static var aiTaskSetTime: String {
        localized("ai_task_set_time", en: "Set time", de: "Uhrzeit festlegen")
    }

    static var aiTaskTimeHint: String {
        localized(
            "ai_task_time_hint",
            en: "Off means the time you send it.",
            de: "Aus bedeutet: der Sendezeitpunkt."
        )
    }

    static func aiTaskTimeOnDayHint(_ day: String) -> String {
        localized(
            "ai_task_time_on_day_hint",
            en: "The meal is logged at this time on \(day).",
            de: "Die Mahlzeit wird um diese Uhrzeit am \(day) eingetragen."
        )
    }

    static var aiTaskUploadSending: String {
        localized("ai_task_upload_sending", en: "Sending to your assistant…", de: "Wird an deinen Assistenten gesendet…")
    }

    static var aiTaskUploadFailedTitle: String {
        localized(
            "ai_task_upload_failed_title",
            en: "Could not send meal to your assistant",
            de: "Mahlzeit konnte nicht an den Assistenten gesendet werden"
        )
    }

    static var aiTaskUploadFailedBody: String {
        localized(
            "ai_task_upload_failed_body",
            en: "Check your connection and send it again from AI Tasks.",
            de: "Prüfe deine Verbindung und sende sie unter KI-Aufgaben erneut."
        )
    }

    static var aiTaskSending: String {
        localized("ai_task_sending", en: "Sending...", de: "Wird gesendet...")
    }

    static var aiTaskQueued: String {
        localized(
            "ai_task_queued",
            en: "Queued — your assistant will log it later",
            de: "In Warteschlange — dein Assistent trägt es später ein"
        )
    }

    static func aiTaskPendingCount(_ count: Int) -> String {
        localized(
            "ai_task_pending_count",
            en: count == 1 ? "1 task waiting" : "\(count) tasks waiting",
            de: count == 1 ? "1 Aufgabe wartet" : "\(count) Aufgaben warten"
        )
    }

    static var aiTasks: String {
        localized("ai_tasks", en: "AI Tasks", de: "KI-Aufgaben")
    }

    static var aiTasksFilterOpen: String {
        localized("ai_tasks_filter_open", en: "Open", de: "Offen")
    }

    static var aiTasksFilterCompleted: String {
        localized("ai_tasks_filter_completed", en: "Completed", de: "Erledigt")
    }

    static var aiTasksFilterDismissed: String {
        localized("ai_tasks_filter_dismissed", en: "Dismissed", de: "Verworfen")
    }

    static var aiTasksEmptyOpen: String {
        localized(
            "ai_tasks_empty_open",
            en: "No open tasks — you're all caught up",
            de: "Keine offenen Aufgaben — alles erledigt"
        )
    }

    static var aiTasksEmptyCompleted: String {
        localized("ai_tasks_empty_completed", en: "Nothing completed yet", de: "Noch nichts erledigt")
    }

    static var aiTasksEmptyDismissed: String {
        localized("ai_tasks_empty_dismissed", en: "Nothing dismissed", de: "Nichts verworfen")
    }

    static var aiTasksPhotoOnly: String {
        localized(
            "ai_tasks_photo_only",
            en: "Photo only, no description",
            de: "Nur Foto, keine Beschreibung"
        )
    }

    static func aiTasksPhotosOnly(_ count: Int) -> String {
        localized(
            "ai_tasks_photos_only",
            en: "\(count) photos, no description",
            de: "\(count) Fotos, keine Beschreibung"
        )
    }

    static var aiTasksAgentComment: String {
        localized("ai_tasks_agent_comment", en: "From your assistant", de: "Von deinem Assistenten")
    }

    /// Who resolved a completed/dismissed task — mirrors the web `AiTaskCard`
    /// and Android `AiTasksScreen`'s own label, same wording across all three.
    static func aiTasksProcessedBy(_ processedBy: String) -> String? {
        switch processedBy {
        case "assistant":
            localized(
                "ai_tasks_processed_by_assistant",
                en: "Processed by your AI assistant",
                de: "Verarbeitet von deinem KI-Assistenten"
            )
        case "on_device":
            localized(
                "ai_tasks_processed_by_on_device",
                en: "Processed on your iPhone",
                de: "Auf deinem iPhone verarbeitet"
            )
        case "private_cloud":
            localized(
                "ai_tasks_processed_by_private_cloud",
                en: "Processed via Private Cloud Compute",
                de: "Über Private Cloud Compute verarbeitet"
            )
        default:
            nil
        }
    }

    static var aiTasksUnread: String {
        localized("ai_tasks_unread", en: "New", de: "Neu")
    }

    static func aiTasksPhotoIndex(_ index: Int, _ count: Int) -> String {
        localized("ai_tasks_photo_index", en: "Photo \(index) of \(count)", de: "Foto \(index) von \(count)")
    }

    static var aiTaskDismissedTitle: String {
        localized("ai_task_dismissed_title", en: "AI task dismissed", de: "KI-Aufgabe verworfen")
    }

    static var aiTaskDismissedBodyFallback: String {
        localized(
            "ai_task_dismissed_body_fallback",
            en: "Your assistant could not log this meal.",
            de: "Dein Assistent konnte diese Mahlzeit nicht erfassen."
        )
    }

    static var aiTaskEditTitle: String {
        localized("ai_task_edit_title", en: "Edit Task", de: "Aufgabe bearbeiten")
    }

    static var aiTaskMealNone: String {
        localized("ai_task_meal_none", en: "No specific meal", de: "Keine bestimmte Mahlzeit")
    }

    static var aiTaskDescriptionOrPhotoRequired: String {
        localized(
            "ai_task_description_or_photo_required",
            en: "Add a description or at least one photo.",
            de: "Füge eine Beschreibung oder mindestens ein Foto hinzu."
        )
    }

    // MARK: - Connect an assistant

    static var connectAssistantTitle: String {
        localized("connect_assistant_title", en: "Connect an assistant", de: "KI-Assistent verbinden")
    }

    static var connectAssistantIntro: String {
        localized(
            "connect_assistant_intro",
            en: "Connect an AI assistant to log meals by chatting, get daily and weekly reviews, "
                + "and build meal plans — right from the assistant you already use.",
            de: "Verbinde einen KI-Assistenten, um Mahlzeiten im Chat zu erfassen, tägliche und "
                + "wöchentliche Rückblicke zu erhalten und Essenspläne zu erstellen — direkt in dem "
                + "Assistenten, den du schon nutzt."
        )
    }

    static var connectAssistantStatusTitle: String {
        localized("connect_assistant_status_title", en: "Status", de: "Status")
    }

    static func connectAssistantConnected(_ names: [String]) -> String {
        let list = names.joined(separator: ", ")
        switch currentLocale {
        case .en: return list.isEmpty ? "Connected" : "Connected: \(list)"
        case .de: return list.isEmpty ? "Verbunden" : "Verbunden: \(list)"
        }
    }

    static var connectAssistantNotConnected: String {
        localized("connect_assistant_not_connected", en: "Not connected", de: "Nicht verbunden")
    }

    static var connectAssistantClaudeTitle: String {
        localized("connect_assistant_claude_title", en: "Claude", de: "Claude")
    }

    static var connectAssistantClaudeButton: String {
        localized("connect_assistant_claude_button", en: "Connect to Claude", de: "Mit Claude verbinden")
    }

    static var connectAssistantClaudeNote: String {
        localized(
            "connect_assistant_claude_note",
            en: "Opens Claude with Bissbilanz ready to add. Once added, it also works in the Claude app.",
            de: "Öffnet Claude mit vorbereitetem Bissbilanz-Connector. Nach dem Hinzufügen funktioniert er "
                + "auch in der Claude-App."
        )
    }

    static var connectAssistantOpensInBrowser: String {
        localized("connect_assistant_opens_in_browser", en: "Opens in your browser", de: "Öffnet im Browser")
    }

    static var connectAssistantChatGptTitle: String {
        localized("connect_assistant_chatgpt_title", en: "ChatGPT", de: "ChatGPT")
    }

    static var connectAssistantChatGptIntro: String {
        localized(
            "connect_assistant_chatgpt_intro",
            en: "Works on the web with ChatGPT Plus and Pro. Set it up once on chatgpt.com:",
            de: "Funktioniert im Web mit ChatGPT Plus und Pro. Einmalig auf chatgpt.com einrichten:"
        )
    }

    static var connectAssistantChatGptStep1: String {
        localized(
            "connect_assistant_chatgpt_step_1",
            en: "Open chatgpt.com, go to Settings → Security and login and turn on Developer mode.",
            de: "Öffne chatgpt.com, gehe zu Einstellungen → Sicherheit und Anmeldung und aktiviere den "
                + "Entwicklermodus."
        )
    }

    static var connectAssistantChatGptStep2: String {
        localized(
            "connect_assistant_chatgpt_step_2",
            en: "Open chatgpt.com/plugins and tap \"+\".",
            de: "Öffne chatgpt.com/plugins und tippe auf \"+\"."
        )
    }

    static var connectAssistantChatGptStep3: String {
        localized(
            "connect_assistant_chatgpt_step_3",
            en: "Paste the server URL and choose OAuth with CIMD as the authentication.",
            de: "Füge die Server-URL ein und wähle OAuth mit CIMD als Authentifizierung."
        )
    }

    static var connectAssistantChatGptStep4: String {
        localized(
            "connect_assistant_chatgpt_step_4",
            en: "Create the connector and approve access on the Bissbilanz page that opens.",
            de: "Erstelle den Connector und bestätige den Zugriff auf der Bissbilanz-Seite, die sich öffnet."
        )
    }

    static var connectAssistantChatGptStep5: String {
        localized(
            "connect_assistant_chatgpt_step_5",
            en: "In a chat, turn on Bissbilanz from the \"+\" menu next to the message field.",
            de: "Aktiviere Bissbilanz in einem Chat über das \"+\"-Menü neben dem Nachrichtenfeld."
        )
    }

    static var connectAssistantChatGptOpen: String {
        localized("connect_assistant_chatgpt_open", en: "Open ChatGPT", de: "ChatGPT öffnen")
    }

    static var connectAssistantChatGptNote: String {
        localized(
            "connect_assistant_chatgpt_note",
            en: "Not available in the ChatGPT iPhone app yet.",
            de: "In der ChatGPT-iPhone-App noch nicht verfügbar."
        )
    }

    static var connectAssistantGeminiTitle: String {
        localized("connect_assistant_gemini_title", en: "Gemini", de: "Gemini")
    }

    static var connectAssistantGeminiNote: String {
        localized(
            "connect_assistant_gemini_note",
            en: "Not available in Switzerland yet.",
            de: "In der Schweiz noch nicht verfügbar."
        )
    }

    static var connectAssistantDesktopTitle: String {
        localized("connect_assistant_desktop_title", en: "Set up on a computer", de: "Am Computer einrichten")
    }

    static var connectAssistantDesktopBody: String {
        localized(
            "connect_assistant_desktop_body",
            en: "Scan the code or copy the link to finish connecting Claude on a computer. "
                + "Other assistants need the server URL.",
            de: "Scanne den Code oder kopiere den Link, um Claude am Computer zu verbinden. "
                + "Andere Assistenten brauchen die Server-URL."
        )
    }

    static var connectAssistantQrLabel: String {
        localized(
            "connect_assistant_qr_label",
            en: "QR code that opens the Claude connector setup for Bissbilanz",
            de: "QR-Code, der die Claude-Connector-Einrichtung für Bissbilanz öffnet"
        )
    }

    static var connectAssistantCopyLink: String {
        localized("connect_assistant_copy_link", en: "Copy link", de: "Link kopieren")
    }

    static var connectAssistantServerUrlTitle: String {
        localized("connect_assistant_server_url_title", en: "Server URL", de: "Server-URL")
    }

    static var connectAssistantCopy: String {
        localized("connect_assistant_copy", en: "Copy", de: "Kopieren")
    }

    static var connectAssistantCopied: String {
        localized("connect_assistant_copied", en: "Copied", de: "Kopiert")
    }

    static var connectAssistantCopyUrl: String {
        localized("connect_assistant_copy_url", en: "Copy URL", de: "URL kopieren")
    }

    static var connectAssistantMoreTitle: String {
        localized(
            "connect_assistant_more_title",
            en: "Claude Code and other clients",
            de: "Claude Code und andere Clients"
        )
    }

    static var connectAssistantClaudeCodeTitle: String {
        localized("connect_assistant_claude_code_title", en: "Claude Code", de: "Claude Code")
    }

    static var connectAssistantClaudeCodeThenMcp: String {
        localized(
            "connect_assistant_claude_code_then_mcp",
            en: "Then run /mcp to sign in.",
            de: "Führe danach /mcp aus, um dich anzumelden."
        )
    }

    static var connectAssistantOtherClientsTitle: String {
        localized("connect_assistant_other_clients_title", en: "Other MCP clients", de: "Andere MCP-Clients")
    }

    static var connectAssistantOtherClientsBody: String {
        localized(
            "connect_assistant_other_clients_body",
            en: "Any client that supports remote Streamable HTTP with OAuth works the same way — "
                + "advanced options, like using your own OAuth client, are on the website under "
                + "Settings → MCP.",
            de: "Jeder Client, der Remote Streamable HTTP mit OAuth unterstützt, funktioniert genauso — "
                + "erweiterte Optionen wie ein eigener OAuth-Client finden sich auf der Website unter "
                + "Einstellungen → MCP."
        )
    }

    // MARK: - Tips (TipKit)

    static var tipLearnMore: String {
        localized("tip_learn_more", en: "Learn more", de: "Mehr erfahren")
    }

    static var helpAndGuides: String {
        localized("help_and_guides", en: "Help & guides", de: "Hilfe & Anleitungen")
    }

    static var showTips: String {
        localized("show_tips", en: "Show tips", de: "Tipps anzeigen")
    }

    static var showTipsOnFooter: String {
        localized(
            "show_tips_on_footer",
            en: "Hints about features appear around the app. Turning this back on also brings back tips you already closed, after the next restart.",
            de: "Hinweise zu Funktionen erscheinen in der App. Wieder eingeschaltet kommen nach dem nächsten Neustart auch bereits geschlossene Tipps zurück."
        )
    }

    static var showTipsOffFooter: String {
        localized(
            "show_tips_off_footer",
            en: "Tips are hidden everywhere in the app.",
            de: "Tipps sind überall in der App ausgeblendet."
        )
    }

    static var tipScanningTitle: String {
        localized("tip_scanning_title", en: "Scan to log faster", de: "Scannen für schnelleres Eintragen")
    }

    static var tipScanningMessage: String {
        localized(
            "tip_scanning_message",
            en: "Tap + and choose Scan Barcode to add packaged foods and nutrition labels instantly.",
            de: "Tippe auf + und wähle Barcode scannen, um verpackte Lebensmittel und Nährwertetiketten sofort hinzuzufügen."
        )
    }

    static var tipFavoritesTitle: String {
        localized("tip_favorites_title", en: "One-tap logging", de: "Eintragen mit einem Tipp")
    }

    static var tipFavoritesMessage: String {
        localized(
            "tip_favorites_message",
            en: "Mark foods as favorites to log them again with a single tap, from the Favorites tab or a widget.",
            de: "Markiere Lebensmittel als Favoriten, um sie mit einem Tipp erneut einzutragen — über den Favoriten-Tab oder ein Widget."
        )
    }

    static var tipWidgetsTitle: String {
        localized("tip_widgets_title", en: "Add widgets to your Home Screen", de: "Widgets zum Homescreen hinzufügen")
    }

    static var tipWidgetsMessage: String {
        localized(
            "tip_widgets_message",
            en: "See today's progress at a glance, or log a favorite in one tap, right from your Home Screen or Lock Screen.",
            de: "Sieh deinen heutigen Fortschritt auf einen Blick oder trage einen Favoriten mit einem Tipp ein — direkt vom Homescreen oder Sperrbildschirm."
        )
    }

    static var tipWatchAppTitle: String {
        localized("tip_watch_app_title", en: "Bissbilanz on your wrist", de: "Bissbilanz am Handgelenk")
    }

    static var tipWatchAppMessage: String {
        localized(
            "tip_watch_app_message",
            en: "Install the Apple Watch app to log food and see your progress without your phone.",
            de: "Installiere die Apple-Watch-App, um Essen einzutragen und deinen Fortschritt ohne dein iPhone zu sehen."
        )
    }

    static var tipFastingLiveActivityTitle: String {
        localized(
            "tip_fasting_live_activity_title",
            en: "Track your fast from the Lock Screen",
            de: "Verfolge dein Fasten vom Sperrbildschirm aus"
        )
    }

    static var tipFastingLiveActivityMessage: String {
        localized(
            "tip_fasting_live_activity_message",
            en: "Start a fast to see a Live Activity with your progress on the Lock Screen and in the Dynamic Island.",
            de: "Starte ein Fasten, um eine Live-Aktivität mit deinem Fortschritt auf dem Sperrbildschirm und in der Dynamic Island zu sehen."
        )
    }

    static var tipHealthImportTitle: String {
        localized("tip_health_import_title", en: "Import from Apple Health", de: "Import aus Apple Health")
    }

    static var tipHealthImportMessage: String {
        localized(
            "tip_health_import_message",
            en: "Turn on Apple Health import in Settings to bring this data in automatically.",
            de: "Aktiviere den Apple-Health-Import in den Einstellungen, um diese Daten automatisch zu übernehmen."
        )
    }

    static var tipDashboardLayoutTitle: String {
        localized("tip_dashboard_layout_title", en: "Customize your dashboard", de: "Passe dein Dashboard an")
    }

    static var tipDashboardLayoutMessage: String {
        localized(
            "tip_dashboard_layout_message",
            en: "Reorder or hide dashboard cards to match how you track.",
            de: "Ordne Dashboard-Karten neu an oder blende sie aus — passend zu deiner Art zu tracken."
        )
    }

    // MARK: - Weekday Abbreviations

    static var weekdayHeaders: [String] {
        switch currentLocale {
        case .en: ["M", "T", "W", "T", "F", "S", "S"]
        case .de: ["M", "D", "M", "D", "F", "S", "S"]
        }
    }

    /// Indexed by the server's Sun=0..Sat=6 `scheduleDays` numbering, so a label's
    /// position is the value that gets stored. Not the Monday-first `weekdayHeaders`.
    static var supplementWeekdays: [String] {
        supplementWeekdayNames(in: currentLocale)
    }

    /// `supplementWeekdays` in a given language, for text that is built for one.
    static func supplementWeekdayNames(in locale: AppLocale) -> [String] {
        switch locale {
        case .en: ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"]
        case .de: ["So", "Mo", "Di", "Mi", "Do", "Fr", "Sa"]
        }
    }

    // MARK: - Private

    /// Observable so a Settings change redraws every view that read a string —
    /// a plain static isn't tracked, and the switch only showed up after the
    /// app came back to the foreground.
    @Observable
    fileprivate final class LocaleCache: @unchecked Sendable {
        var value = UserDefaults.standard.string(forKey: "app_locale") ?? L10n.systemLocale().rawValue
    }

    private static let localeCache = LocaleCache()

    /// Memoized on first read, not only on write: with the number of `L10n`
    /// call sites in the view layer this was a `UserDefaults` lookup per string
    /// per body evaluation.
    ///
    /// Seeded from the device's preferred languages when nothing has been
    /// chosen. Only the Settings picker ever writes this, so before the seed a
    /// German device started the app in English — and the widgets inherited
    /// that — until the user found the language row. An explicit choice still
    /// wins, because it is what's stored.
    private static var storedLocale: String {
        get {
            localeCache.value
        }
        set {
            localeCache.value = newValue
            UserDefaults.standard.set(newValue, forKey: "app_locale")
        }
    }

    /// The shipped locale matching the device's preferred languages, or English
    /// for anything the app doesn't have.
    private static func systemLocale() -> AppLocale {
        for language in Locale.preferredLanguages {
            if let locale = AppLocale(rawValue: String(language.prefix(2))) {
                return locale
            }
        }
        return .en
    }

    static var currentLocale: AppLocale {
        get {
            AppLocale(rawValue: storedLocale) ?? .en
        }
        set {
            storedLocale = newValue.rawValue
        }
    }

    static var foodDetailExpand: String {
        localized("food_detail_expand", en: "Expand", de: "Ausklappen")
    }

    static var foodDetailCollapse: String {
        localized("food_detail_collapse", en: "Collapse", de: "Einklappen")
    }

    static var insightsTabOverview: String {
        localized("insights_tab_overview", en: "Overview", de: "Übersicht")
    }

    static var insightsTabNutrition: String {
        localized("insights_tab_nutrition", en: "Nutrition", de: "Ernährung")
    }

    static var weightWidgetTitle: String {
        localized("weight_widget_title", en: "Weight", de: "Gewicht")
    }

    static var sleepSectionTitle: String {
        localized("sleep_section_title", en: "Sleep", de: "Schlaf")
    }

    static var macroSourcesTitle: String {
        localized("macro_sources_title", en: "Top Sources", de: "Hauptquellen")
    }

    static func macroSourcesSubtitle(days: Int) -> String {
        localized(
            "macro_sources_subtitle",
            en: "Foods that contributed the most over the last \(days) days",
            de: "Lebensmittel mit dem größten Anteil in den letzten \(days) Tagen"
        )
    }

    static var macroSourcesEmpty: String {
        localized(
            "macro_sources_empty",
            en: "Nothing logged with this nutrient in this period.",
            de: "In diesem Zeitraum nichts mit diesem Nährstoff erfasst."
        )
    }

    static var macroSourcesShareHint: String {
        localized("macro_sources_share_hint", en: "of total", de: "der Gesamtmenge")
    }

    static var insightsMoreWithAccount: String {
        localized(
            "insights_more_with_account",
            en: "More insights available with an account",
            de: "Weitere Auswertungen mit einem Konto verfügbar"
        )
    }

    // MARK: - Insights (analytics cards)

    // Mirrors the insights_* keys in the Android app's strings.xml one-for-one,
    // so a card's copy can be compared across platforms by key. Android formats
    // with positional placeholders; here they become interpolated parameters.

    static var foodDetailNova2: String {
        localized("food_detail_nova_2", en: "Processed culinary ingredients", de: "Verarbeitete kulinarische Zutaten")
    }

    static var foodDetailNova3: String {
        localized("food_detail_nova_3", en: "Processed foods", de: "Verarbeitete Lebensmittel")
    }

    static func formatKcal(_ a1: String) -> String {
        localized("format_kcal", en: "\(a1) kcal", de: "\(a1) kcal")
    }

    static var insightsAvgDaily: String {
        localized("insights_avg_daily", en: "avg daily", de: "Ø täglich")
    }

    static var insightsAvgEatingWindow: String {
        localized("insights_avg_eating_window", en: "avg eating window", de: "Ø Essfenster")
    }

    static var insightsAvgIntake: String {
        localized("insights_avg_intake", en: "Avg intake", de: "Ø Aufnahme")
    }

    static var insightsBetterSleep: String {
        localized("insights_better_sleep", en: "Better sleep", de: "Besserer Schlaf")
    }

    static var insightsCaffeineSleepTitle: String {
        localized("insights_caffeine_sleep_title", en: "Caffeine & Sleep", de: "Koffein & Schlaf")
    }

    static func insightsCaloricLagDay(_ a1: Int) -> String {
        localized("insights_caloric_lag_day", en: "Day \(a1)", de: "Tag \(a1)")
    }

    static func insightsCaloricLagDays(_ a1: Int) -> String {
        localized("insights_caloric_lag_days", en: "\(a1) day lag", de: "\(a1) Tage Verzögerung")
    }

    static var insightsCaloricLagNone: String {
        localized("insights_caloric_lag_none", en: "No significant lag pattern found", de: "Kein signifikantes Verzögerungsmuster gefunden")
    }

    static var insightsCaloricLagTitle: String {
        localized("insights_caloric_lag_title", en: "Caloric Lag", de: "Kalorien-Verzögerung")
    }

    static var insightsCalorieCyclingTitle: String {
        localized("insights_calorie_cycling_title", en: "Calorie Cycling", de: "Kalorienzyklen")
    }

    static var insightsCyclingConsistent: String {
        localized("insights_cycling_consistent", en: "Consistent", de: "Konstant")
    }

    static var insightsCyclingHigh: String {
        localized("insights_cycling_high", en: "High cycling", de: "Starke Schwankung")
    }

    static var insightsCyclingModerate: String {
        localized("insights_cycling_moderate", en: "Moderate cycling", de: "Mäßige Schwankung")
    }

    static var insightsDiiAntiInflammatory: String {
        localized("insights_dii_anti_inflammatory", en: "Anti-inflammatory", de: "Entzündungshemmend")
    }

    static var insightsDiiMildlyProInflammatory: String {
        localized("insights_dii_mildly_pro_inflammatory", en: "Mildly pro-inflammatory", de: "Leicht entzündungsfördernd")
    }

    static var insightsDiiNeutral: String {
        localized("insights_dii_neutral", en: "Neutral", de: "Neutral")
    }

    static var insightsDiiProInflammatory: String {
        localized("insights_dii_pro_inflammatory", en: "Pro-inflammatory", de: "Entzündungsfördernd")
    }

    static var insightsDiiScoreLabel: String {
        localized("insights_dii_score_label", en: "DII score", de: "DII-Score")
    }

    static var insightsDiiTitle: String {
        localized("insights_dii_title", en: "Dietary Inflammatory Index", de: "Entzündungsindex (DII)")
    }

    static var insightsDiiTopContributors: String {
        localized("insights_dii_top_contributors", en: "Top contributors", de: "Hauptfaktoren")
    }

    static func insightsDiversityBasedOn(_ a1: Int) -> String {
        localized("insights_diversity_based_on", en: "Based on \(a1) food entries", de: "Basierend auf \(a1) Lebensmitteleinträgen")
    }

    static var insightsDiversityDecreasing: String {
        localized("insights_diversity_decreasing", en: "Decreasing", de: "Sinkend")
    }

    static var insightsDiversityIncreasing: String {
        localized("insights_diversity_increasing", en: "Increasing", de: "Steigend")
    }

    static var insightsDiversityStable: String {
        localized("insights_diversity_stable", en: "Stable", de: "Stabil")
    }

    static var insightsEatingWindow: String {
        localized("insights_eating_window", en: "Eating window", de: "Essfenster")
    }

    static var insightsFirstMeal: String {
        localized("insights_first_meal", en: "First meal", de: "Erste Mahlzeit")
    }

    static var insightsFoodDiversityTitle: String {
        localized("insights_food_diversity_title", en: "Food Diversity", de: "Lebensmittelvielfalt")
    }

    static var insightsFoodSleepTitle: String {
        localized("insights_food_sleep_title", en: "Food & Sleep", de: "Ernährung & Schlaf")
    }

    static var insightsForecast30Days: String {
        localized("insights_forecast_30_days", en: "30 days", de: "30 Tage")
    }

    static var insightsForecast60Days: String {
        localized("insights_forecast_60_days", en: "60 days", de: "60 Tage")
    }

    static var insightsForecast90Days: String {
        localized("insights_forecast_90_days", en: "90 days", de: "90 Tage")
    }

    static var insightsFrontLoadingBefore2pm: String {
        localized("insights_front_loading_before_2pm", en: "of calories before 2pm", de: "der Kalorien vor 14 Uhr")
    }

    static func insightsFrontLoadingDays(_ a1: Int, _ a2: Int) -> String {
        localized("insights_front_loading_days", en: "\(a1) of \(a2) days front-loaded", de: "\(a1) von \(a2) Tagen vorverlagert")
    }

    static var insightsFrontLoadingTitle: String {
        localized("insights_front_loading_title", en: "Calorie Front-Loading", de: "Kalorien-Vorverlagerung")
    }

    static var insightsGCarbs: String {
        localized("insights_g_carbs", en: "g carbs", de: "g Kohlenhydrate")
    }

    static var insightsGFat: String {
        localized("insights_g_fat", en: "g fat", de: "g Fett")
    }

    static var insightsGProtein: String {
        localized("insights_g_protein", en: "g protein", de: "g Protein")
    }

    static func insightsGramsPerDay(_ a1: String) -> String {
        localized("insights_grams_per_day", en: "\(a1) g/day", de: "\(a1) g/Tag")
    }

    static func insightsHighDays(_ a1: Int) -> String {
        localized("insights_high_days", en: "\(a1) high days", de: "\(a1) hohe Tage")
    }

    static func insightsHourWindow(_ a1: Int) -> String {
        localized("insights_hour_window", en: "\(a1)h window", de: "\(a1)h Fenster")
    }

    static func insightsHourWindowDecimal(_ a1: String) -> String {
        localized("insights_hour_window_decimal", en: "\(a1)h window", de: "\(a1)h Fenster")
    }

    static var insightsImpactWeightSuffix: String {
        localized("insights_impact_weight_suffix", en: "weight", de: "Gewicht")
    }

    static func insightsKcalPerDay(_ a1: Int) -> String {
        localized("insights_kcal_per_day", en: "\(a1) kcal/day", de: "\(a1) kcal/Tag")
    }

    static var insightsKcalUnit: String {
        localized("insights_kcal_unit", en: "kcal", de: "kcal")
    }

    static func insightsKgPerWeek(_ a1: String, _ a2: String) -> String {
        localized("insights_kg_per_week", en: "\(a1)\(a2) kg/week", de: "\(a1)\(a2) kg/Woche")
    }

    static var insightsLastMeal: String {
        localized("insights_last_meal", en: "Last meal", de: "Letzte Mahlzeit")
    }

    static func insightsLastMealValue(_ a1: String) -> String {
        localized("insights_last_meal_value", en: "Last meal: \(a1)", de: "Letzte Mahlzeit: \(a1)")
    }

    static var insightsLateNightEating: String {
        localized("insights_late_night_eating", en: "Late-night eating", de: "Spätes Essen")
    }

    static func insightsLateNightPct(_ a1: Int) -> String {
        localized("insights_late_night_pct", en: "\(a1)% of days with late-night meals", de: "\(a1)% der Tage mit späten Mahlzeiten")
    }

    static func insightsLowDays(_ a1: Int) -> String {
        localized("insights_low_days", en: "\(a1) low days", de: "\(a1) niedrige Tage")
    }

    static var insightsMacroImpactTitle: String {
        localized("insights_macro_impact_title", en: "Macro Impact on Weight", de: "Makro-Einfluss auf Gewicht")
    }

    static var insightsMealRegularityTitle: String {
        localized("insights_meal_regularity_title", en: "Meal Regularity", de: "Mahlzeitenregelmäßigkeit")
    }

    static var insightsMealTimingTitle: String {
        localized("insights_meal_timing_title", en: "Meal Timing", de: "Mahlzeitenzeitpunkt")
    }

    static func insightsMgPerDay(_ a1: Int) -> String {
        localized("insights_mg_per_day", en: "\(a1) mg/day", de: "\(a1) mg/Tag")
    }

    static func insightsNightsCount(_ a1: String, _ a2: Int) -> String {
        localized("insights_nights_count", en: "\(a1) · \(a2) nights", de: "\(a1) · \(a2) Nächte")
    }

    static var insightsNoRecentWeightEntries: String {
        localized("insights_no_recent_weight_entries", en: "No recent weight entries", de: "Keine kürzlichen Gewichtseinträge")
    }

    static var insightsNeedsTimedFoodEntries: String {
        localized("insights_needs_timed_food_entries", en: "Needs food entries with a time of day.", de: "Braucht Mahlzeiten inklusive Uhrzeit.")
    }

    static var insightsNotEnoughData: String {
        localized("insights_not_enough_data", en: "Not enough data yet.", de: "Noch nicht genug Daten.")
    }

    static var insightsNeedsFoodEntries7: String {
        localized("insights_needs_food_entries_7", en: "Needs at least 7 food entries.", de: "Braucht mindestens 7 Lebensmitteleinträge.")
    }

    static func insightsNeedsOmegaDays(_ count: Int) -> String {
        localized(
            "insights_needs_omega_days",
            en: "Needs \(count) days where most logged foods carry omega-3 and omega-6 values.",
            de: "Braucht \(count) Tage, an denen die meisten erfassten Lebensmittel Omega-3- und Omega-6-Werte haben."
        )
    }

    static var insightsNeedsWeighIns7: String {
        localized("insights_needs_weigh_ins_7", en: "Needs 7 weigh-ins over at least 10 days within the last 14 days.", de: "Braucht 7 Gewichtseinträge über mindestens 10 Tage innerhalb der letzten 14 Tage.")
    }

    static var insightsNeedsSodiumWeightDays7: String {
        localized("insights_needs_sodium_weight_days_7", en: "Needs 7 days with sodium data plus a weigh-in on that day and the next.", de: "Braucht 7 Tage mit Natriumwerten sowie einem Gewichtseintrag an diesem und am folgenden Tag.")
    }

    static var insightsNeedsMacroWeightDays7: String {
        localized("insights_needs_macro_weight_days_7", en: "Needs 7 days with food logged and weigh-ins on consecutive days. Shown once a clear pattern emerges.", de: "Braucht 7 Tage mit Mahlzeiten und Gewichtseinträgen an aufeinanderfolgenden Tagen. Erscheint, sobald ein klares Muster erkennbar ist.")
    }

    static var insightsNeedsFoodSleepDays7: String {
        localized("insights_needs_food_sleep_days_7", en: "Needs 7 days with both food and sleep logged. Shown once a clear pattern emerges.", de: "Braucht 7 Tage mit erfassten Mahlzeiten und Schlaf. Erscheint, sobald ein klares Muster erkennbar ist.")
    }

    static var insightsNeedsLateFoodNights: String {
        localized("insights_needs_late_food_nights", en: "Needs a food eaten after 19:00 on at least 5 nights with sleep logged, plus 3 nights without it.", de: "Braucht ein Lebensmittel, das an mindestens 5 Nächten mit erfasstem Schlaf nach 19:00 gegessen wurde, plus 3 Nächte ohne.")
    }

    static var insightsNeedsCaffeineNights7: String {
        localized("insights_needs_caffeine_nights_7", en: "Needs 7 days with a timed caffeine entry followed by a logged night of sleep.", de: "Braucht 7 Tage mit einem Koffeineintrag inklusive Uhrzeit, gefolgt von einer erfassten Nacht Schlaf.")
    }

    static func insightsNovaBasedOn(_ a1: Int, _ a2: Int) -> String {
        localized("insights_nova_based_on", en: "Based on \(a1) food entries (\(a2)% tagged)", de: "Basierend auf \(a1) Lebensmitteleinträgen (\(a2)% erfasst)")
    }

    static var insightsNovaGroup1: String {
        localized("insights_nova_group_1", en: "Unprocessed / Minimally processed", de: "Unverarbeitet / minimal verarbeitet")
    }

    static var insightsNovaGroup4: String {
        localized("insights_nova_group_4", en: "Ultra-processed foods", de: "Hochverarbeitete Lebensmittel")
    }

    static func insightsNovaRowFormat(_ a1: Int, _ a2: String) -> String {
        localized("insights_nova_row_format", en: "NOVA \(a1) · \(a2)", de: "NOVA \(a1) · \(a2)")
    }

    static var insightsNovaScoreTitle: String {
        localized("insights_nova_score_title", en: "NOVA Score", de: "NOVA-Score")
    }

    static func insightsNovaTaggedPct(_ a1: Int) -> String {
        localized("insights_nova_tagged_pct", en: "\(a1)% tagged", de: "\(a1)% erfasst")
    }

    static var insightsNovaUltraProcessedLabel: String {
        localized("insights_nova_ultra_processed_label", en: "ultra-processed", de: "hochverarbeitet")
    }

    static var insightsNutrientAdequacyTitle: String {
        localized("insights_nutrient_adequacy_title", en: "Nutrient Adequacy", de: "Nährstoff-Versorgung")
    }

    static var insightsNutrientSleepTitle: String {
        localized("insights_nutrient_sleep_title", en: "Nutrients & Sleep", de: "Nährstoffe & Schlaf")
    }

    static var insightsOmegaRatioLabel: String {
        localized("insights_omega_ratio_label", en: "Omega-6 : Omega-3", de: "Omega-6 : Omega-3")
    }

    static var insightsOmegaRatioTitle: String {
        localized("insights_omega_ratio_title", en: "Omega Ratio", de: "Omega-Verhältnis")
    }

    static var insightsOverallAvgQuality: String {
        localized("insights_overall_avg_quality", en: "Overall avg quality", de: "Ø Gesamtqualität")
    }

    static var insightsOverallRegularityScore: String {
        localized("insights_overall_regularity_score", en: "overall regularity score", de: "Gesamt-Regelmäßigkeitswert")
    }

    static func insightsPctOfDays(_ a1: Int) -> String {
        localized("insights_pct_of_days", en: "\(a1)% of days", de: "\(a1)% der Tage")
    }

    static var insightsPlateauCauseAdaptiveMetabolism: String {
        localized("insights_plateau_cause_adaptive_metabolism", en: "Adaptive metabolism", de: "Adaptiver Stoffwechsel")
    }

    static var insightsPlateauCauseIntakeVariance: String {
        localized("insights_plateau_cause_intake_variance", en: "Intake variance", de: "Schwankende Kalorienzufuhr")
    }

    static var insightsPlateauCauseNone: String {
        localized("insights_plateau_cause_none", en: "None", de: "Keine")
    }

    static var insightsPlateauCauseWaterRetention: String {
        localized("insights_plateau_cause_water_retention", en: "Water retention", de: "Wassereinlagerung")
    }

    static var insightsPlateauDays: String {
        localized("insights_plateau_days", en: "Plateau days", de: "Plateau-Tage")
    }

    static var insightsPlateauDetected: String {
        localized("insights_plateau_detected", en: "Plateau detected", de: "Plateau erkannt")
    }

    static var insightsPlateauEstDeficit: String {
        localized("insights_plateau_est_deficit", en: "Est. deficit", de: "Gesch. Defizit")
    }

    static var insightsPlateauNone: String {
        localized("insights_plateau_none", en: "No plateau", de: "Kein Plateau")
    }

    static var insightsPlateauTitle: String {
        localized("insights_plateau_title", en: "Plateau Detection", de: "Plateau-Erkennung")
    }

    static var insightsPreSleepWindowTitle: String {
        localized("insights_pre_sleep_window_title", en: "Pre-Sleep Eating Window", de: "Essfenster vor dem Schlafen")
    }

    static func insightsQualityOutOf10(_ a1: String) -> String {
        localized("insights_quality_out_of_10", en: "\(a1)/10", de: "\(a1)/10")
    }

    static var insightsRegularityHigh: String {
        localized("insights_regularity_high", en: "High", de: "Hoch")
    }

    static var insightsRegularityLow: String {
        localized("insights_regularity_low", en: "Low", de: "Niedrig")
    }

    static var insightsRegularityMedium: String {
        localized("insights_regularity_medium", en: "Medium", de: "Mittel")
    }

    static var insightsSleepQualitySuffix: String {
        localized("insights_sleep_quality_suffix", en: "sleep quality", de: "Schlafqualität")
    }

    static var insightsSodiumAvg: String {
        localized("insights_sodium_avg", en: "Avg sodium", de: "Ø Natrium")
    }

    static var insightsSodiumCorrelationLabel: String {
        localized("insights_sodium_correlation_label", en: "correlation (sodium vs weight)", de: "Korrelation (Natrium vs. Gewicht)")
    }

    static func insightsSodiumWeightDelta(_ a1: String, _ a2: String) -> String {
        localized("insights_sodium_weight_delta", en: "\(a1)\(a2) kg avg next-day weight after high sodium", de: "\(a1)\(a2) kg Ø Gewicht am Folgetag nach hohem Natrium")
    }

    static var insightsSodiumWeightTitle: String {
        localized("insights_sodium_weight_title", en: "Sodium & Weight", de: "Natrium & Gewicht")
    }

    static var insightsStdDeviation: String {
        localized("insights_std_deviation", en: "std deviation", de: "Standardabweichung")
    }

    static var insightsTdeeInsufficientWeightData: String {
        localized("insights_tdee_insufficient_weight_data", en: "Insufficient weight data to estimate TDEE", de: "Nicht genügend Gewichtsdaten für eine Schätzung")
    }

    static var insightsTdeeTitle: String {
        localized("insights_tdee_title", en: "Adaptive TDEE", de: "Adaptiver Gesamtenergiebedarf")
    }

    static var insightsTefExplanation: String {
        localized("insights_tef_explanation", en: "TEF is calories burned digesting food. High protein diets increase it.", de: "TEF sind Kalorien, die bei der Verdauung verbrannt werden. Proteinreiche Ernährung erhöht ihn.")
    }

    static func insightsTefPct(_ a1: Int) -> String {
        localized("insights_tef_pct", en: "\(a1)% of calories burned in digestion", de: "\(a1)% der Kalorien bei der Verdauung verbrannt")
    }

    static var insightsTefTitle: String {
        localized("insights_tef_title", en: "Thermic Effect of Food", de: "Thermischer Effekt der Nahrung")
    }

    static var insightsTrendGain: String {
        localized("insights_trend_gain", en: "Gain", de: "Zunahme")
    }

    static var insightsTrendLoss: String {
        localized("insights_trend_loss", en: "Loss", de: "Abnahme")
    }

    static var insightsTrendMaintenance: String {
        localized("insights_trend_maintenance", en: "Maintenance", de: "Gleichbleibend")
    }

    static var insightsUniqueFoodsPerWeek: String {
        localized("insights_unique_foods_per_week", en: "unique foods / week", de: "verschiedene Lebensmittel / Woche")
    }

    static var insightsWeekday: String {
        localized("insights_weekday", en: "Weekday", de: "Wochentag")
    }

    static var insightsWeekdayWeekendTitle: String {
        localized("insights_weekday_weekend_title", en: "Weekday vs Weekend", de: "Wochentag vs. Wochenende")
    }

    static var insightsWeekend: String {
        localized("insights_weekend", en: "Weekend", de: "Wochenende")
    }

    static func insightsWeekendDelta(_ a1: String, _ a2: String, _ a3: String, _ a4: String) -> String {
        localized("insights_weekend_delta", en: "\(a1)\(a2) kcal on weekends (\(a3)\(a4)%)", de: "\(a1)\(a2) kcal am Wochenende (\(a3)\(a4)%)")
    }

    static var insightsWeeklyRate: String {
        localized("insights_weekly_rate", en: "Weekly rate", de: "Wöchentliche Rate")
    }

    static var insightsWeightForecastTitle: String {
        localized("insights_weight_forecast_title", en: "Weight Forecast", de: "Gewichtsprognose")
    }

    static var insightsWorseSleep: String {
        localized("insights_worse_sleep", en: "Worse sleep", de: "Schlechterer Schlaf")
    }

    static var macroCalories: String {
        localized("macro_calories", en: "Calories", de: "Kalorien")
    }

    static var macroCarbs: String {
        localized("macro_carbs", en: "Carbs", de: "Kohlenhydrate")
    }

    static var macroFat: String {
        localized("macro_fat", en: "Fat", de: "Fett")
    }

    static var macroFiber: String {
        localized("macro_fiber", en: "Fiber", de: "Ballaststoffe")
    }

    static var macroProtein: String {
        localized("macro_protein", en: "Protein", de: "Protein")
    }

    static var nutrientAddedSugars: String {
        localized("nutrient_added_sugars", en: "Added Sugars", de: "Zugesetzter Zucker")
    }

    static var nutrientAlcohol: String {
        localized("nutrient_alcohol", en: "Alcohol", de: "Alkohol")
    }

    static var nutrientCaffeine: String {
        localized("nutrient_caffeine", en: "Caffeine", de: "Koffein")
    }

    static var nutrientCalcium: String {
        localized("nutrient_calcium", en: "Calcium", de: "Calcium")
    }

    static var nutrientChloride: String {
        localized("nutrient_chloride", en: "Chloride", de: "Chlorid")
    }

    static var nutrientCholesterol: String {
        localized("nutrient_cholesterol", en: "Cholesterol", de: "Cholesterin")
    }

    static var nutrientChromium: String {
        localized("nutrient_chromium", en: "Chromium", de: "Chrom")
    }

    static var nutrientCopper: String {
        localized("nutrient_copper", en: "Copper", de: "Kupfer")
    }

    static var nutrientFluoride: String {
        localized("nutrient_fluoride", en: "Fluoride", de: "Fluorid")
    }

    static var nutrientIodine: String {
        localized("nutrient_iodine", en: "Iodine", de: "Jod")
    }

    static var nutrientIron: String {
        localized("nutrient_iron", en: "Iron", de: "Eisen")
    }

    static var nutrientMagnesium: String {
        localized("nutrient_magnesium", en: "Magnesium", de: "Magnesium")
    }

    static var nutrientManganese: String {
        localized("nutrient_manganese", en: "Manganese", de: "Mangan")
    }

    static var nutrientMolybdenum: String {
        localized("nutrient_molybdenum", en: "Molybdenum", de: "Molybdän")
    }

    static var nutrientMonounsaturatedFatFull: String {
        localized("nutrient_monounsaturated_fat_full", en: "Monounsaturated Fat", de: "Einfach ungesättigte Fettsäuren")
    }

    static var nutrientOmega3: String {
        localized("nutrient_omega3", en: "Omega-3", de: "Omega-3")
    }

    static var nutrientOmega6: String {
        localized("nutrient_omega6", en: "Omega-6", de: "Omega-6")
    }

    static var nutrientPhosphorus: String {
        localized("nutrient_phosphorus", en: "Phosphorus", de: "Phosphor")
    }

    static var nutrientPolyunsaturatedFatFull: String {
        localized("nutrient_polyunsaturated_fat_full", en: "Polyunsaturated Fat", de: "Mehrfach ungesättigte Fettsäuren")
    }

    static var nutrientPotassium: String {
        localized("nutrient_potassium", en: "Potassium", de: "Kalium")
    }

    static var nutrientSalt: String {
        localized("nutrient_salt", en: "Salt", de: "Salz")
    }

    static var nutrientSaturatedFat: String {
        localized("nutrient_saturated_fat", en: "Saturated Fat", de: "Gesättigte Fettsäuren")
    }

    static var nutrientSelenium: String {
        localized("nutrient_selenium", en: "Selenium", de: "Selen")
    }

    static var nutrientSodium: String {
        localized("nutrient_sodium", en: "Sodium", de: "Natrium")
    }

    static var nutrientStarch: String {
        localized("nutrient_starch", en: "Starch", de: "Stärke")
    }

    static var nutrientSugar: String {
        localized("nutrient_sugar", en: "Sugar", de: "Zucker")
    }

    static var nutrientSugarAlcohols: String {
        localized("nutrient_sugar_alcohols", en: "Sugar Alcohols", de: "Zuckeralkohole")
    }

    static var nutrientTransFat: String {
        localized("nutrient_trans_fat", en: "Trans Fat", de: "Transfette")
    }

    static var nutrientVitaminA: String {
        localized("nutrient_vitamin_a", en: "Vitamin A", de: "Vitamin A")
    }

    static var nutrientVitaminB1: String {
        localized("nutrient_vitamin_b1", en: "Vitamin B1", de: "Vitamin B1")
    }

    static var nutrientVitaminB12: String {
        localized("nutrient_vitamin_b12", en: "Vitamin B12", de: "Vitamin B12")
    }

    static var nutrientVitaminB2: String {
        localized("nutrient_vitamin_b2", en: "Vitamin B2", de: "Vitamin B2")
    }

    static var nutrientVitaminB3: String {
        localized("nutrient_vitamin_b3", en: "Vitamin B3", de: "Vitamin B3")
    }

    static var nutrientVitaminB5: String {
        localized("nutrient_vitamin_b5", en: "Vitamin B5", de: "Vitamin B5")
    }

    static var nutrientVitaminB6: String {
        localized("nutrient_vitamin_b6", en: "Vitamin B6", de: "Vitamin B6")
    }

    static var nutrientVitaminB7: String {
        localized("nutrient_vitamin_b7", en: "Vitamin B7", de: "Vitamin B7")
    }

    static var nutrientVitaminB9: String {
        localized("nutrient_vitamin_b9", en: "Vitamin B9", de: "Vitamin B9")
    }

    static var nutrientVitaminC: String {
        localized("nutrient_vitamin_c", en: "Vitamin C", de: "Vitamin C")
    }

    static var nutrientVitaminD: String {
        localized("nutrient_vitamin_d", en: "Vitamin D", de: "Vitamin D")
    }

    static var nutrientVitaminE: String {
        localized("nutrient_vitamin_e", en: "Vitamin E", de: "Vitamin E")
    }

    static var nutrientVitaminK: String {
        localized("nutrient_vitamin_k", en: "Vitamin K", de: "Vitamin K")
    }

    static var nutrientWater: String {
        localized("nutrient_water", en: "Water", de: "Wasser")
    }

    static var nutrientZinc: String {
        localized("nutrient_zinc", en: "Zinc", de: "Zink")
    }

    static func weightKgValue(_ a1: String) -> String {
        localized("weight_kg_value", en: "\(a1) kg", de: "\(a1) kg")
    }

    // MARK: - Day Properties (water, activity, notes)

    static var dayCardTitle: String {
        localized("day_card_title", en: "Day", de: "Tag")
    }

    static var dayWaterTitle: String {
        localized("day_water_title", en: "Water", de: "Wasser")
    }

    static func dayWaterProgress(current: Int, goal: Int) -> String {
        localized("day_water_progress", en: "\(current) / \(goal) ml", de: "\(current) / \(goal) ml")
    }

    static func dayWaterAdd(_ amount: Int) -> String {
        localized("day_water_add", en: "+\(amount) ml", de: "+\(amount) ml")
    }

    static var dayWaterInputLabel: String {
        localized("day_water_input_label", en: "Water in millilitres", de: "Wasser in Millilitern")
    }

    static var dayWaterClear: String {
        localized("day_water_clear", en: "Clear water", de: "Wasser zurücksetzen")
    }

    static var dayUnitMl: String {
        localized("day_unit_ml", en: "ml", de: "ml")
    }

    static var dayActivityTitle: String {
        localized("day_activity_title", en: "Activity", de: "Aktivität")
    }

    static var dayActivityInputLabel: String {
        localized("day_activity_input_label", en: "Calories burned", de: "Verbrannte Kalorien")
    }

    static var dayActivityNotePlaceholder: String {
        localized("day_activity_note_placeholder", en: "e.g. 45 min run", de: "z. B. 45 Min. Laufen")
    }

    static var dayActivityClear: String {
        localized("day_activity_clear", en: "Clear activity", de: "Aktivität zurücksetzen")
    }

    static var dayActivityInformational: String {
        localized(
            "day_activity_informational",
            en: "Tracked for reference only — never subtracted from your calorie goal.",
            de: "Nur zur Information erfasst – wird nie von deinem Kalorienziel abgezogen."
        )
    }

    static var dayNotesTitle: String {
        localized("day_notes_title", en: "Notes", de: "Notizen")
    }

    static var dayNotesPlaceholder: String {
        localized("day_notes_placeholder", en: "How did the day go?", de: "Wie war der Tag?")
    }

    static func daySummaryActivity(_ calories: Int) -> String {
        localized("day_summary_activity", en: "Activity: +\(calories) kcal", de: "Aktivität: +\(calories) kcal")
    }

    static var daySummaryActivityHint: String {
        localized(
            "day_summary_activity_hint",
            en: "informational, not counted",
            de: "informativ, nicht verrechnet"
        )
    }

    static var settingsWaterGoal: String {
        localized("settings_water_goal", en: "Water goal", de: "Wasserziel")
    }

    static var settingsWaterGoalDesc: String {
        localized(
            "settings_water_goal_desc",
            en: "Daily hydration target shown in the day log.",
            de: "Tägliches Trinkziel, das im Tagesprotokoll angezeigt wird."
        )
    }

    static var settingsWaterGoalLabel: String {
        localized("settings_water_goal_label", en: "Millilitres per day", de: "Milliliter pro Tag")
    }

    // MARK: - Weight Target

    static var goalsTargetWeightLabel: String {
        localized("goals_target_weight_label", en: "Target weight (kg)", de: "Zielgewicht (kg)")
    }

    static var goalsTargetDateLabel: String {
        localized("goals_target_date_label", en: "Target date (optional)", de: "Zieldatum (optional)")
    }

    static var goalsTargetClear: String {
        localized("goals_target_clear", en: "Clear target", de: "Ziel entfernen")
    }

    static var weightTarget: String {
        localized("weight_target", en: "Weight target", de: "Gewichtsziel")
    }

    static var weightTargetRemaining: String {
        localized("weight_target_remaining", en: "To go", de: "Verbleibend")
    }

    static var weightTargetReached: String {
        localized("weight_target_reached", en: "Target reached", de: "Ziel erreicht")
    }

    static func weightTargetValue(_ kg: String, date: String?) -> String {
        if let date {
            return localized(
                "weight_target_value_by_date",
                en: "Target \(kg) kg by \(date)",
                de: "Ziel \(kg) kg bis \(date)"
            )
        }
        return localized("weight_target_value", en: "Target \(kg) kg", de: "Ziel \(kg) kg")
    }

    // MARK: - Activity Goal Adjustment

    static var goalsActivityAdjustmentToggle: String {
        localized(
            "goals_activity_adjustment_toggle",
            en: "Increase Goals by Activity Calories",
            de: "Ziele um Aktivitätskalorien erhöhen"
        )
    }

    static var goalsActivityAdjustmentFooter: String {
        localized(
            "goals_activity_adjustment_footer",
            en: "Raises a day's calorie budget, and the macro goals in proportion, by a share of the calories burned that day: read from Apple Health or entered on the day. If your goal comes from your maintenance calories, your usual training is already in it, so a lower share fits better.",
            de: "Erhöht das Kalorienbudget eines Tages, und die Makroziele im gleichen Verhältnis, um einen Anteil der an diesem Tag verbrannten Kalorien: aus Apple Health übernommen oder am Tag erfasst. Wenn dein Ziel aus deinem Erhaltungsbedarf stammt, ist dein übliches Training schon drin. Dann passt ein kleinerer Anteil besser."
        )
    }

    static func goalsActivityCreditExample(_ calories: Int) -> String {
        localized(
            "goals_activity_credit_example",
            en: "400 kcal burned adds \(calories) kcal to that day's budget.",
            de: "400 verbrannte kcal erhöhen das Budget dieses Tages um \(calories) kcal."
        )
    }

    static func goalsActivityCreditPercent(_ percent: Int) -> String {
        localized("goals_activity_credit_percent", en: "Credit: \(percent)%", de: "Anrechnung: \(percent)%")
    }

    static func daySummaryActivityBonus(_ calories: Int) -> String {
        localized(
            "day_summary_activity_bonus",
            en: "+\(calories) kcal from activity",
            de: "+\(calories) kcal aus Aktivität"
        )
    }

    // MARK: - Food packages

    static var foodPackageShare: String {
        localized("food_package_share", en: "Share", de: "Teilen")
    }

    static var foodPackageShareFoods: String {
        localized("food_package_share_foods", en: "Share foods", de: "Lebensmittel teilen")
    }

    static var foodPackageShareRecipe: String {
        localized("food_package_share_recipe", en: "Share recipe", de: "Rezept teilen")
    }

    static var foodPackageImport: String {
        localized("food_package_import", en: "Import food package", de: "Lebensmittelpaket importieren")
    }

    static var foodPackageExportTitle: String {
        localized("food_package_export_title", en: "Share foods", de: "Lebensmittel teilen")
    }

    static var foodPackageExportDescription: String {
        localized("food_package_export_description", en: "Export foods and recipes with their photos as one file to send to a friend.", de: "Exportiere Lebensmittel und Rezepte mit Fotos als eine Datei, die du weitergeben kannst.")
    }

    static var foodPackageMode: String {
        localized("food_package_mode", en: "What to share", de: "Was teilen")
    }

    static var foodPackageModeAll: String {
        localized("food_package_mode_all", en: "All", de: "Alle")
    }

    static var foodPackageModeFilter: String {
        localized("food_package_mode_filter", en: "Brand or label", de: "Marke oder Label")
    }

    static var foodPackageBrands: String {
        localized("food_package_brands", en: "Brands", de: "Marken")
    }

    static var foodPackageLabels: String {
        localized("food_package_labels", en: "Labels", de: "Labels")
    }

    static var foodPackageFilterEmpty: String {
        localized("food_package_filter_empty", en: "Nothing to choose from yet", de: "Noch nichts zur Auswahl")
    }

    static var foodPackageFilterNoMatch: String {
        localized("food_package_filter_no_match", en: "No matches", de: "Keine Treffer")
    }

    static var foodPackageIncludeRecipes: String {
        localized("food_package_include_recipes", en: "Include recipes", de: "Rezepte einschliessen")
    }

    static var foodPackageIncludeRelatedRecipes: String {
        localized("food_package_include_related_recipes", en: "Also include recipes that use these foods", de: "Auch Rezepte mit diesen Lebensmitteln einschliessen")
    }

    static var foodPackageTooLarge: String {
        localized("food_package_too_large", en: "Too large to share at once — narrow the selection.", de: "Zu gross für einmal — schränke die Auswahl ein.")
    }

    static var foodPackageNothingSelected: String {
        localized("food_package_nothing_selected", en: "Nothing selected yet.", de: "Noch nichts ausgewählt.")
    }

    static var foodPackageNotUploaded: String {
        localized(
            "food_package_not_uploaded",
            en: "Not uploaded to your account yet. Try again once your changes have synced.",
            de: "Noch nicht in dein Konto hochgeladen. Versuche es erneut, sobald deine Änderungen synchronisiert sind."
        )
    }

    static var foodPackageExportFailed: String {
        localized("food_package_export_failed", en: "Export failed. Please try again.", de: "Export fehlgeschlagen. Bitte versuche es erneut.")
    }

    static var foodPackageImportTitle: String {
        localized("food_package_import_title", en: "Import food package", de: "Lebensmittelpaket importieren")
    }

    static var foodPackageImportDescription: String {
        localized("food_package_import_description", en: "Add foods and recipes someone shared with you. You decide what happens with items you already have.", de: "Füge Lebensmittel und Rezepte hinzu, die jemand mit dir geteilt hat. Du entscheidest, was mit bereits vorhandenen passiert.")
    }

    static var foodPackageChooseFile: String {
        localized("food_package_choose_file", en: "Choose package file", de: "Paketdatei wählen")
    }

    static var foodPackageFileTooLarge: String {
        localized("food_package_file_too_large", en: "The file is larger than 200 MB.", de: "Die Datei ist grösser als 200 MB.")
    }

    static var foodPackageAnalyzing: String {
        localized("food_package_analyzing", en: "Analyzing package…", de: "Paket wird analysiert…")
    }

    static var foodPackageNoConflicts: String {
        localized("food_package_no_conflicts", en: "Nothing conflicts with your database.", de: "Nichts kollidiert mit deiner Datenbank.")
    }

    static var foodPackageApplyAll: String {
        localized("food_package_apply_all", en: "For all", de: "Für alle")
    }

    static var foodPackageSkip: String {
        localized("food_package_skip", en: "Skip", de: "Überspringen")
    }

    static var foodPackageReplace: String {
        localized("food_package_replace", en: "Replace", de: "Ersetzen")
    }

    static var foodPackageKeepBoth: String {
        localized("food_package_keep_both", en: "Keep both", de: "Beide behalten")
    }

    static var foodPackageReasonBarcode: String {
        localized("food_package_reason_barcode", en: "Same barcode", de: "Gleicher Barcode")
    }

    static var foodPackageReasonName: String {
        localized("food_package_reason_name", en: "Same name", de: "Gleicher Name")
    }

    static var foodPackageReasonBarcodeAndName: String {
        localized("food_package_reason_barcode_and_name", en: "Same barcode and name", de: "Gleicher Barcode und Name")
    }

    static var foodPackageIncoming: String {
        localized("food_package_incoming", en: "From package", de: "Aus dem Paket")
    }

    static var foodPackageExisting: String {
        localized("food_package_existing", en: "Yours", de: "Deines")
    }

    static var foodPackageNoteUnitBlocked: String {
        localized("food_package_note_unit_blocked", en: "Can't replace: your recipes measure this food in a different unit.", de: "Ersetzen nicht möglich: Deine Rezepte messen dieses Lebensmittel in einer anderen Einheit.")
    }

    static var foodPackageNoteBarcodeDropped: String {
        localized("food_package_note_barcode_dropped", en: "Keep both imports the copy without its barcode.", de: "Beim Behalten beider wird die Kopie ohne Barcode importiert.")
    }

    static var foodPackageNoteSkipCopy: String {
        localized("food_package_note_skip_copy", en: "If skipped, a copy is still imported for a recipe that needs a different unit.", de: "Beim Überspringen wird trotzdem eine Kopie für ein Rezept mit anderer Einheit importiert.")
    }

    static var foodPackageNoteSharedTarget: String {
        localized("food_package_note_shared_target", en: "Several items in the package match this one; only one can replace it.", de: "Mehrere Einträge im Paket passen hierzu; nur einer kann ihn ersetzen.")
    }

    static var foodPackageImportButton: String {
        localized("food_package_import_button", en: "Import", de: "Importieren")
    }

    static var foodPackageImportFailed: String {
        localized("food_package_import_failed", en: "Import failed. Please try again.", de: "Import fehlgeschlagen. Bitte versuche es erneut.")
    }

    static var foodPackageStale: String {
        localized("food_package_stale", en: "Your data changed meanwhile — please review again.", de: "Deine Daten haben sich inzwischen geändert — bitte erneut prüfen.")
    }

    static var foodPackageResultTitle: String {
        localized("food_package_result_title", en: "Import complete", de: "Import abgeschlossen")
    }

    static func foodPackageModeSelected(_ count: Int) -> String {
        localized("food_package_mode_selected", en: "Selected (\(count))", de: "Ausgewählt (\(count))")
    }

    static func foodPackageSummary(foods: Int, recipes: Int, images: Int, size: String) -> String {
        localized(
            "food_package_summary",
            en: "\(foods) foods · \(recipes) recipes · \(images) photos · ~\(size)",
            de: "\(foods) Lebensmittel · \(recipes) Rezepte · \(images) Fotos · ~\(size)"
        )
    }

    static func foodPackageIngredientsAdded(_ count: Int) -> String {
        localized(
            "food_package_ingredients_added",
            en: "+\(count) ingredient foods needed by the recipes",
            de: "+\(count) Zutaten, die von den Rezepten benötigt werden"
        )
    }

    static func foodPackageNewCounts(foods: Int, recipes: Int) -> String {
        localized(
            "food_package_new_counts",
            en: "\(foods) new foods · \(recipes) new recipes",
            de: "\(foods) neue Lebensmittel · \(recipes) neue Rezepte"
        )
    }

    static func foodPackageIngredientOnly(_ count: Int) -> String {
        localized(
            "food_package_ingredient_only",
            en: "\(count) of them only as recipe ingredients",
            de: "davon \(count) nur als Rezeptzutaten"
        )
    }

    static func foodPackageConflictCount(_ count: Int) -> String {
        localized("food_package_conflict_count", en: "\(count) already exist", de: "\(count) bereits vorhanden")
    }

    static func foodPackageTabFoods(_ count: Int) -> String {
        localized("food_package_tab_foods", en: "Foods (\(count))", de: "Lebensmittel (\(count))")
    }

    static func foodPackageTabRecipes(_ count: Int) -> String {
        localized("food_package_tab_recipes", en: "Recipes (\(count))", de: "Rezepte (\(count))")
    }

    static func foodPackageAlsoMatches(_ names: String) -> String {
        localized("food_package_also_matches", en: "Also matches: \(names)", de: "Passt auch zu: \(names)")
    }

    static func foodPackageNoteHistory(entries: Int, recipes: Int) -> String {
        localized(
            "food_package_note_history",
            en: "Used in \(entries) diary entries and \(recipes) recipes — replacing changes their totals.",
            de: "In \(entries) Tagebucheinträgen und \(recipes) Rezepten verwendet — Ersetzen ändert deren Werte."
        )
    }

    static func foodPackageNoteRecipeHistory(_ entries: Int) -> String {
        localized(
            "food_package_note_recipe_history",
            en: "Logged \(entries) times — replacing changes those totals.",
            de: "\(entries)-mal erfasst — Ersetzen ändert diese Werte."
        )
    }

    static func foodPackageIngredients(_ count: Int) -> String {
        localized("food_package_ingredients", en: "\(count) ingredients", de: "\(count) Zutaten")
    }

    static func foodPackageResultFoods(created: Int, replaced: Int, keptBoth: Int, skipped: Int) -> String {
        localized(
            "food_package_result_foods",
            en: "Foods: \(created) new · \(replaced) replaced · \(keptBoth) kept both · \(skipped) skipped",
            de: "Lebensmittel: \(created) neu · \(replaced) ersetzt · \(keptBoth) beide behalten · \(skipped) übersprungen"
        )
    }

    static func foodPackageResultRecipes(created: Int, replaced: Int, keptBoth: Int, skipped: Int) -> String {
        localized(
            "food_package_result_recipes",
            en: "Recipes: \(created) new · \(replaced) replaced · \(keptBoth) kept both · \(skipped) skipped",
            de: "Rezepte: \(created) neu · \(replaced) ersetzt · \(keptBoth) beide behalten · \(skipped) übersprungen"
        )
    }

    // MARK: - Accessibility

    static var previousMonth: String {
        localized("a11y_previous_month", en: "Previous month", de: "Vorheriger Monat")
    }

    static var nextMonth: String {
        localized("a11y_next_month", en: "Next month", de: "Nächster Monat")
    }

    static var previousDay: String {
        localized("a11y_previous_day", en: "Previous day", de: "Vorheriger Tag")
    }

    static var nextDay: String {
        localized("a11y_next_day", en: "Next day", de: "Nächster Tag")
    }

    static func caloriesAmount(_ value: Int) -> String {
        localized("a11y_calories_amount", en: "\(value) calories", de: "\(value) Kalorien")
    }

    static var overGoal: String {
        localized("a11y_over_goal", en: "over goal", de: "über dem Ziel")
    }

    static var gramsUnit: String {
        localized("a11y_grams_unit", en: "grams", de: "Gramm")
    }

    static func progressOfGoal(current: String, goal: String, unit: String) -> String {
        localized(
            "a11y_progress_of_goal",
            en: "\(current) of \(goal) \(unit)",
            de: "\(current) von \(goal) \(unit)"
        )
    }

    static var notTakenYet: String {
        localized("a11y_not_taken_yet", en: "Not taken", de: "Nicht genommen")
    }

    static func chartAverageValue(_ value: String, unit: String) -> String {
        localized("a11y_chart_average_value", en: "Average \(value) \(unit)", de: "Durchschnitt \(value) \(unit)")
    }

    static var chartTrendingUp: String {
        localized("a11y_chart_trending_up", en: "trending up", de: "steigender Trend")
    }

    static var chartTrendingDown: String {
        localized("a11y_chart_trending_down", en: "trending down", de: "fallender Trend")
    }

    static func quickLogFoodAccessibility(_ name: String) -> String {
        localized("a11y_quick_log_food", en: "Quick log \(name)", de: "\(name) schnell eintragen")
    }

    static func aiMealIncludeItem(_ name: String) -> String {
        localized("a11y_ai_meal_include_item", en: "Include \(name)", de: "\(name) einschließen")
    }

    static var amount: String {
        localized("a11y_amount", en: "Amount", de: "Menge")
    }

    static var macroSourcesHint: String {
        localized(
            "a11y_macro_sources_hint",
            en: "Shows the foods that contributed the most of this macro",
            de: "Zeigt die Lebensmittel, die am meisten zu diesem Makronährstoff beigetragen haben"
        )
    }

    private static func localized(_ key: String, en: String, de: String) -> String {
        switch currentLocale {
        case .en: en
        case .de: de
        }
    }
}

// swiftlint:enable type_body_length
