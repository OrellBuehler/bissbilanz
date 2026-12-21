@testable import Bissbilanz
import Foundation
import Testing

@Suite("DateFormatting Tests")
struct DateFormattingTests {
    @Test("Day labels describe neighboring days, including across midnight")
    func relativeDayLabels() throws {
        let now = try #require(DateFormatting.date(from: "2026-09-10"))
        #expect(L10n.dayLabel(now, now: now) == L10n.today)
        #expect(L10n.dayLabel(now.adding(days: -1), now: now) == L10n.yesterday)
        #expect(L10n.dayLabel(now.adding(days: 1), now: now) == L10n.tomorrow)
        #expect(L10n.dayLabel(now.adding(days: -2), now: now) == DateFormatting
            .displayString(from: now.adding(days: -2)))
    }

    @Test("The cutoff day counts back whole calendar days")
    func isoDayCountsBack() throws {
        let noon = try #require(DateFormatting.date(from: "2026-06-15")).addingTimeInterval(12 * 3600)
        #expect(DateFormatting.isoDay(daysBefore: 7, from: noon) == "2026-06-08")
        #expect(DateFormatting.isoDay(daysBefore: 0, from: noon) == "2026-06-15")
    }

    @Test("Comparing day strings with the cutoff day matches the date comparison it replaced, across DST")
    func cutoffDayMatchesDateComparison() throws {
        // The EU clocks change on 2026-03-29, inside every range below.
        let now = try #require(DateFormatting.date(from: "2026-04-02")).addingTimeInterval(9 * 3600)
        for offset in -3 ... 100 {
            let day = DateFormatting.isoString(from: now.adding(days: -offset))
            let date = try #require(DateFormatting.date(from: day))
            for range in [7, 30, 90] {
                let cutoffDay = DateFormatting.isoDay(daysBefore: range, from: now)
                #expect((date >= now.adding(days: -range)) == (day > cutoffDay), "\(day) in the last \(range) days")
            }
        }
    }

    @Test("Chronological order keeps only the days after the cutoff, oldest first")
    func chronologicalOrdersAndFilters() {
        let days = ["2026-06-10", "2026-05-31", "2026-06-01", "2025-12-31", "2026-06-02"]
        let afterCutoff = DateFormatting.chronological(days, after: "2026-06-01", day: { $0 })
        let all = DateFormatting.chronological(days, after: nil, day: { $0 })
        #expect(afterCutoff == ["2026-06-02", "2026-06-10"])
        #expect(all == ["2025-12-31", "2026-05-31", "2026-06-01", "2026-06-02", "2026-06-10"])
    }

    @Test("ISO string format is yyyy-MM-dd")
    func isoStringFormat() throws {
        let components = DateComponents(year: 2026, month: 3, day: 12)
        let date = try #require(Calendar.current.date(from: components))

        let result = DateFormatting.isoString(from: date)
        #expect(result == "2026-03-12")
    }

    @Test("Parse ISO string back to date")
    func parseISOString() throws {
        let date = DateFormatting.date(from: "2026-03-12")
        #expect(date != nil)

        let components = try Calendar.current.dateComponents([.year, .month, .day], from: #require(date))
        #expect(components.year == 2026)
        #expect(components.month == 3)
        #expect(components.day == 12)
    }

    @Test("Invalid ISO string returns nil")
    func invalidISOString() {
        #expect(DateFormatting.date(from: "not-a-date") == nil)
        #expect(DateFormatting.date(from: "") == nil)
        #expect(DateFormatting.date(from: "2026/03/12") == nil)
    }

    @Test("Today returns current date in ISO format")
    func todayFormat() throws {
        let today = DateFormatting.today
        #expect(today.count == 10)
        #expect(today.contains("-"))

        let parsed = DateFormatting.date(from: today)
        #expect(parsed != nil)
        #expect(try Calendar.current.isDateInToday(#require(parsed)))
    }

    @Test("Round-trip ISO formatting")
    func roundTrip() throws {
        let original = "2026-01-15"
        let date = try #require(DateFormatting.date(from: original))
        let result = DateFormatting.isoString(from: date)
        #expect(result == original)
    }
}

@Suite("Date Extension Tests")
struct DateExtensionTests {
    @Test("isoDateString returns formatted string")
    func isoDateString() throws {
        let components = DateComponents(year: 2026, month: 6, day: 1)
        let date = try #require(Calendar.current.date(from: components))
        #expect(date.isoDateString == "2026-06-01")
    }

    @Test("Adding days works correctly")
    func addingDays() throws {
        let components = DateComponents(year: 2026, month: 3, day: 10)
        let date = try #require(Calendar.current.date(from: components))

        let tomorrow = date.adding(days: 1)
        #expect(tomorrow.isoDateString == "2026-03-11")

        let yesterday = date.adding(days: -1)
        #expect(yesterday.isoDateString == "2026-03-09")

        let nextWeek = date.adding(days: 7)
        #expect(nextWeek.isoDateString == "2026-03-17")
    }

    @Test("Adding months works correctly")
    func addingMonths() throws {
        let components = DateComponents(year: 2026, month: 1, day: 15)
        let date = try #require(Calendar.current.date(from: components))

        let nextMonth = date.adding(months: 1)
        let nextComponents = Calendar.current.dateComponents([.year, .month], from: nextMonth)
        #expect(nextComponents.month == 2)

        let prevMonth = date.adding(months: -1)
        let prevComponents = Calendar.current.dateComponents([.year, .month], from: prevMonth)
        #expect(prevComponents.month == 12)
        #expect(prevComponents.year == 2025)
    }

    @Test("isToday returns true for current date")
    func isToday() {
        #expect(Date().isToday)
        #expect(!Date().adding(days: -1).isToday)
        #expect(!Date().adding(days: 1).isToday)
    }

    @Test("startOfMonth returns first day")
    func startOfMonth() throws {
        let components = DateComponents(year: 2026, month: 3, day: 15)
        let date = try #require(Calendar.current.date(from: components))
        let start = date.startOfMonth

        let startComponents = Calendar.current.dateComponents([.year, .month, .day], from: start)
        #expect(startComponents.year == 2026)
        #expect(startComponents.month == 3)
        #expect(startComponents.day == 1)
    }

    @Test("daysInMonth returns correct count")
    func daysInMonth() throws {
        let feb2026 = try #require(Calendar.current.date(from: DateComponents(year: 2026, month: 2, day: 1)))
        #expect(feb2026.daysInMonth == 28)

        let mar2026 = try #require(Calendar.current.date(from: DateComponents(year: 2026, month: 3, day: 1)))
        #expect(mar2026.daysInMonth == 31)

        let apr2026 = try #require(Calendar.current.date(from: DateComponents(year: 2026, month: 4, day: 1)))
        #expect(apr2026.daysInMonth == 30)
    }
}

/// `L10n.currentLocale` is process-global (UserDefaults-backed), so every
/// test that touches it lives in this single `.serialized` suite — spread
/// across parallel suites they race and read each other's locale.
@Suite("Localization Tests", .serialized)
struct LocalizationTests {
    @Test("Meal names map correctly")
    func mealNames() {
        let savedLocale = L10n.currentLocale
        L10n.currentLocale = .en
        defer { L10n.currentLocale = savedLocale }

        #expect(L10n.mealName("breakfast") == "Breakfast")
        #expect(L10n.mealName("lunch") == "Lunch")
        #expect(L10n.mealName("dinner") == "Dinner")
        #expect(L10n.mealName("snacks") == "Snacks")
        #expect(L10n.mealName("custom") == "Custom")
    }

    @Test("German locale returns German strings")
    func germanLocale() {
        let savedLocale = L10n.currentLocale
        L10n.currentLocale = .de
        defer { L10n.currentLocale = savedLocale }

        #expect(L10n.calories == "Kalorien")
        #expect(L10n.protein == "Eiweiß")
        #expect(L10n.settings == "Einstellungen")
        #expect(L10n.mealName("breakfast") == "Frühstück")
    }

    @Test("English locale returns English strings")
    func englishLocale() {
        let savedLocale = L10n.currentLocale
        L10n.currentLocale = .en
        defer { L10n.currentLocale = savedLocale }

        #expect(L10n.calories == "Calories")
        #expect(L10n.protein == "Protein")
        #expect(L10n.settings == "Settings")
    }

    @Test("Meal name handles case-insensitive input")
    func mealNameCaseInsensitive() {
        let savedLocale = L10n.currentLocale
        L10n.currentLocale = .en
        defer { L10n.currentLocale = savedLocale }

        #expect(L10n.mealName("BREAKFAST") == "Breakfast")
        #expect(L10n.mealName("Lunch") == "Lunch")
        #expect(L10n.mealName("DINNER") == "Dinner")
    }

    @Test("Snack alias maps to Snacks")
    func snackAlias() {
        let savedLocale = L10n.currentLocale
        L10n.currentLocale = .en
        defer { L10n.currentLocale = savedLocale }

        #expect(L10n.mealName("snack") == "Snacks")
        #expect(L10n.mealName("snacks") == "Snacks")
    }

    @Test("Unknown meal type keeps its spelling apart from the first letter")
    func unknownMealCapitalized() {
        #expect(L10n.mealName("pre-workout") == "Pre-workout")
        #expect(L10n.mealName("brunch") == "Brunch")
        #expect(L10n.mealName("BBQ") == "BBQ")
        #expect(L10n.mealName("McDonald's") == "McDonald's")
        #expect(WidgetStrings(localeCode: "en").mealName("pre-workout") == "Pre-workout")
        #expect(WidgetStrings(localeCode: "de").mealName("McDonald's") == "McDonald's")
        #expect(WidgetStrings(localeCode: "de").mealName("lunch") == "Mittagessen")
    }

    @Test("NOVA group descriptions")
    func novaGroupDescriptions() {
        let savedLocale = L10n.currentLocale
        L10n.currentLocale = .en
        defer { L10n.currentLocale = savedLocale }

        #expect(L10n.novaGroupDescription(1) == "Unprocessed")
        #expect(L10n.novaGroupDescription(2) == "Processed ingredients")
        #expect(L10n.novaGroupDescription(3) == "Processed")
        #expect(L10n.novaGroupDescription(4) == "Ultra-processed")
        #expect(L10n.novaGroupDescription(0) == "Unknown")
        #expect(L10n.novaGroupDescription(5) == "Unknown")
    }

    @Test("Weekday headers differ by locale")
    func weekdayHeaders() {
        let savedLocale = L10n.currentLocale
        defer { L10n.currentLocale = savedLocale }

        L10n.currentLocale = .en
        let enHeaders = L10n.weekdayHeaders
        #expect(enHeaders.count == 7)
        #expect(enHeaders[0] == "M")
        #expect(enHeaders[2] == "W") // Wednesday

        L10n.currentLocale = .de
        let deHeaders = L10n.weekdayHeaders
        #expect(deHeaders[2] == "M") // Mittwoch
    }

    @Test("Entries copied interpolation")
    func entriesCopiedMessage() {
        let savedLocale = L10n.currentLocale
        defer { L10n.currentLocale = savedLocale }

        L10n.currentLocale = .en
        #expect(L10n.entriesCopied(3) == "3 entries copied")

        L10n.currentLocale = .de
        #expect(L10n.entriesCopied(3) == "3 Einträge kopiert")
    }

    @Test("Macro spoken summary reads calories then each macro in grams")
    func macroSpokenSummaryEnglish() {
        let savedLocale = L10n.currentLocale
        L10n.currentLocale = .en
        defer { L10n.currentLocale = savedLocale }

        let summary = MacroSpokenSummary.macros(calories: 34, protein: 2, carbs: 6.4, fat: 0.2)
        #expect(summary == "34 calories, Protein 2 grams, Carbs 6 grams, Fat 0 grams")
    }

    @Test("Macro spoken summary includes fiber when provided")
    func macroSpokenSummaryWithFiber() {
        let savedLocale = L10n.currentLocale
        L10n.currentLocale = .en
        defer { L10n.currentLocale = savedLocale }

        let summary = MacroSpokenSummary.macros(calories: 100, protein: 5, carbs: 20, fat: 3, fiber: 4)
        #expect(summary == "100 calories, Protein 5 grams, Carbs 20 grams, Fat 3 grams, Fiber 4 grams")
    }

    @Test("Macro spoken summary rounds fractional grams")
    func macroSpokenSummaryRounding() {
        let savedLocale = L10n.currentLocale
        L10n.currentLocale = .en
        defer { L10n.currentLocale = savedLocale }

        let summary = MacroSpokenSummary.macros(calories: 49.6, protein: 2.5, carbs: 0.4, fat: 8.9)
        #expect(summary == "50 calories, Protein 3 grams, Carbs 0 grams, Fat 9 grams")
    }

    @Test("Macro spoken summary in German")
    func macroSpokenSummaryGerman() {
        let savedLocale = L10n.currentLocale
        L10n.currentLocale = .de
        defer { L10n.currentLocale = savedLocale }

        let summary = MacroSpokenSummary.macros(calories: 34, protein: 2, carbs: 6, fat: 0)
        #expect(summary == "34 Kalorien, Eiweiß 2 Gramm, Kohlenhydrate 6 Gramm, Fett 0 Gramm")
    }

    @Test("Extended nutrient labels follow the app language")
    func extendedNutrientLabels() throws {
        let savedLocale = L10n.currentLocale
        defer { L10n.currentLocale = savedLocale }

        let food: Food = try JSONPatch.decode(Food.self, from: [
            "id": "f1", "userId": "u1", "name": "Test", "servingSize": 100, "servingUnit": "g",
            "calories": 1, "protein": 0, "carbs": 0, "fat": 0, "fiber": 0, "isFavorite": false,
            "saturatedFat": 2, "sugar": 5, "sodium": 100, "potassium": 20, "calcium": 50,
            "magnesium": 10, "iron": 1, "vitaminC": 10,
        ])

        L10n.currentLocale = .de
        #expect(food.fatBreakdownNutrients.map { nutrientDisplayName($0.0) } == ["Gesättigte Fettsäuren"])
        #expect(food.sugarCarbNutrients.map { nutrientDisplayName($0.0) } == ["Zucker"])
        #expect(
            food.mineralNutrients.map { nutrientDisplayName($0.0) }
                == ["Natrium", "Kalium", "Calcium", "Eisen", "Magnesium"]
        )
        #expect(food.vitaminNutrients.map { nutrientDisplayName($0.0) } == ["Vitamin C"])
        #expect(NutrientCatalog.all.first { $0.key == "sodium" }?.label == "Natrium")
        #expect(NutrientCatalog.categories.map(\.title) == [
            "Fettaufschlüsselung", "Zucker & Kohlenhydrate", "Mineralstoffe", "Vitamine", "Sonstige",
        ])
        #expect(HealthNutrient.all.first { $0.key == "saturatedFat" }?.name == "Gesättigte Fettsäuren")
        #expect(HealthNutrient.categories.map(\.name).first == "Hauptnährstoffe")

        L10n.currentLocale = .en
        #expect(food.fatBreakdownNutrients.map { nutrientDisplayName($0.0) } == ["Saturated Fat"])
        #expect(NutrientCatalog.all.first { $0.key == "sodium" }?.label == "Sodium")
        #expect(NutrientCatalog.categories.map(\.title).first == "Fat Breakdown")
    }

    @Test("Today's big number reads as on the web in both languages")
    func todayHeroWording() {
        let savedLocale = L10n.currentLocale
        defer { L10n.currentLocale = savedLocale }

        L10n.currentLocale = .en
        #expect(TodayHeroNumber.unit(.left) == "kcal left")
        #expect(TodayHeroNumber.unit(.over) == "kcal over")
        #expect(TodayHeroNumber.unit(.eaten) == "kcal eaten")
        #expect(TodayHeroNumber.unit(.budget) == "kcal budget")
        #expect(TodayHeroNumber.unit(.kcal) == "kcal")
        #expect(TodayHeroNumber.caption(TodayHero.Caption(kind: .eaten, value: 1235)) == "1235 eaten")
        #expect(TodayHeroNumber.caption(TodayHero.Caption(kind: .left, value: 765)) == "765 left")
        #expect(TodayHeroNumber.caption(TodayHero.Caption(kind: .over, value: 350)) == "350 over")
        #expect(TodayHeroNumber.caption(TodayHero.Caption(kind: .goal, value: 2000)) == "2000 goal")

        L10n.currentLocale = .de
        #expect(TodayHeroNumber.unit(.left) == "kcal übrig")
        #expect(TodayHeroNumber.unit(.over) == "kcal zu viel")
        #expect(TodayHeroNumber.unit(.eaten) == "kcal gegessen")
        #expect(TodayHeroNumber.unit(.budget) == "kcal Budget")
        #expect(TodayHeroNumber.caption(TodayHero.Caption(kind: .eaten, value: 1235)) == "1235 gegessen")
        #expect(TodayHeroNumber.caption(TodayHero.Caption(kind: .left, value: 765)) == "765 übrig")
        #expect(TodayHeroNumber.caption(TodayHero.Caption(kind: .over, value: 350)) == "350 zu viel")
        #expect(TodayHeroNumber.caption(TodayHero.Caption(kind: .goal, value: 2000)) == "Ziel 2000")
    }

    @Test("The schedule editor's units agree with their number")
    func supplementScheduleUnits() {
        let savedLocale = L10n.currentLocale
        defer { L10n.currentLocale = savedLocale }

        L10n.currentLocale = .en
        #expect(L10n.supplementScheduleUnit(1, .daily) == "day")
        #expect(L10n.supplementScheduleUnit(2, .daily) == "days")
        #expect(L10n.supplementScheduleUnit(1, .weekly) == "week")
        #expect(L10n.supplementScheduleUnit(52, .weekly) == "weeks")
        #expect(L10n.supplementScheduleUnit(1, .monthly) == "month")
        #expect(L10n.supplementScheduleUnit(12, .monthly) == "months")
        let english = ScheduleRule.Frequency.allCases.map { L10n.supplementScheduleFrequency($0) }
        #expect(english == ["Days", "Weeks", "Months"])

        L10n.currentLocale = .de
        #expect(L10n.supplementScheduleUnit(1, .daily) == "Tag")
        #expect(L10n.supplementScheduleUnit(2, .daily) == "Tage")
        #expect(L10n.supplementScheduleUnit(1, .weekly) == "Woche")
        #expect(L10n.supplementScheduleUnit(52, .weekly) == "Wochen")
        #expect(L10n.supplementScheduleUnit(1, .monthly) == "Monat")
        #expect(L10n.supplementScheduleUnit(12, .monthly) == "Monate")
        let german = ScheduleRule.Frequency.allCases.map { L10n.supplementScheduleFrequency($0) }
        #expect(german == ["Tage", "Wochen", "Monate"])
    }

    @Test("The schedule summary names the label and the next due day")
    func supplementScheduleSummary() {
        let savedLocale = L10n.currentLocale
        defer { L10n.currentLocale = savedLocale }

        L10n.currentLocale = .en
        let today = "2026-12-21"
        #expect(
            L10n.supplementScheduleSummary(label: "Daily", nextDay: today, today: today)
                == "Daily \u{00B7} Next dose: today"
        )
        #expect(
            L10n.supplementScheduleSummary(label: "Daily", nextDay: "2026-12-22", today: today)
                == "Daily \u{00B7} Next dose: tomorrow"
        )
        #expect(
            L10n.supplementScheduleSummary(label: "Daily", nextDay: nil, today: today)
                == "Daily \u{00B7} Not due in the next 400 days"
        )
        let later = L10n.supplementScheduleSummary(label: "Daily", nextDay: "2027-01-04", today: today)
        #expect(later.hasPrefix("Daily \u{00B7} Next dose: "))
        #expect(later.contains("2027"))

        L10n.currentLocale = .de
        #expect(
            L10n.supplementScheduleSummary(label: "Täglich", nextDay: today, today: today)
                == "Täglich \u{00B7} Nächste Einnahme: heute"
        )
        #expect(
            L10n.supplementScheduleSummary(label: "Täglich", nextDay: "2026-12-22", today: today)
                == "Täglich \u{00B7} Nächste Einnahme: morgen"
        )
        #expect(
            L10n.supplementScheduleSummary(label: "Täglich", nextDay: nil, today: today)
                == "Täglich \u{00B7} In den nächsten 400 Tagen nicht fällig"
        )
    }
}

@Suite("JSON Encoding Tests")
struct JSONEncodingTests {
    @Test("FoodCreate encodes correctly")
    func foodCreateEncoding() throws {
        let food = FoodCreate(
            name: "Test",
            servingSize: 100,
            servingUnit: .g,
            calories: 200,
            protein: 10,
            carbs: 25,
            fat: 8,
            fiber: 3,
            barcode: "123456"
        )

        let data = try JSONEncoder().encode(food)
        let json = try #require(JSONSerialization.jsonObject(with: data) as? [String: Any])

        #expect(json["name"] as? String == "Test")
        #expect(json["servingSize"] as? Double == 100)
        #expect(json["servingUnit"] as? String == "g")
        #expect(json["calories"] as? Double == 200)
        #expect(json["barcode"] as? String == "123456")
    }

    @Test("EntryCreate encodes correctly")
    func entryCreateEncoding() throws {
        let entry = EntryCreate(
            foodId: "food-1",
            mealType: "lunch",
            servings: 1.5,
            date: "2026-03-12"
        )

        let data = try JSONEncoder().encode(entry)
        let json = try #require(JSONSerialization.jsonObject(with: data) as? [String: Any])

        #expect(json["foodId"] as? String == "food-1")
        #expect(json["mealType"] as? String == "lunch")
        #expect(json["servings"] as? Double == 1.5)
        #expect(json["date"] as? String == "2026-03-12")
    }

    @Test("Goals round-trip encoding")
    func goalsRoundTrip() throws {
        let goals = Goals(
            calorieGoal: 2500,
            proteinGoal: 180,
            carbGoal: 300,
            fatGoal: 70,
            fiberGoal: 35,
            sodiumGoal: 2300,
            sugarGoal: nil
        )

        let data = try JSONEncoder().encode(goals)
        let decoded = try JSONDecoder().decode(Goals.self, from: data)

        #expect(decoded.calorieGoal == 2500)
        #expect(decoded.proteinGoal == 180)
        #expect(decoded.sodiumGoal == 2300)
        #expect(decoded.sugarGoal == nil)
    }

    @Test("ScheduleType decodes from snake_case")
    func scheduleTypeDecoding() throws {
        let json = """
        {"scheduleType": "every_other_day"}
        """.data(using: .utf8)!

        struct Wrapper: Codable {
            let scheduleType: ScheduleType
        }

        let decoded = try JSONDecoder().decode(Wrapper.self, from: json)
        #expect(decoded.scheduleType == .everyOtherDay)
    }

    @Test("WeightCreate encodes correctly")
    func weightCreateEncoding() throws {
        let weight = WeightCreate(
            weightKg: 75.5,
            entryDate: "2026-03-12",
            notes: "After workout"
        )

        let data = try JSONEncoder().encode(weight)
        let json = try #require(JSONSerialization.jsonObject(with: data) as? [String: Any])

        #expect(json["weightKg"] as? Double == 75.5)
        #expect(json["entryDate"] as? String == "2026-03-12")
        #expect(json["notes"] as? String == "After workout")
    }
}

@Suite("Eaten-At Combining Tests")
struct EatenAtStringTests {
    /// Fixed to UTC so the wire string the formatter produces is the same
    /// wall-clock time the components describe, whatever zone the runner is in.
    private var utc: Calendar {
        var calendar = Calendar(identifier: .gregorian)
        calendar.timeZone = TimeZone(secondsFromGMT: 0) ?? .gmt
        return calendar
    }

    private func date(_ components: DateComponents) throws -> Date {
        try #require(utc.date(from: components))
    }

    @Test("Picked time lands on the picked day, seconds zeroed")
    func combinesTimeOntoDay() throws {
        let day = try date(DateComponents(year: 2026, month: 3, day: 12))
        let time = try date(DateComponents(year: 1999, month: 1, day: 1, hour: 14, minute: 37, second: 52))

        let result = DateFormatting.eatenAtString(time: time, on: day, calendar: utc)
        #expect(result == "2026-03-12T14:37:00Z")
    }

    @Test("The day's own time of day is replaced, not added to")
    func dayTimeOfDayIsReplaced() throws {
        let day = try date(DateComponents(year: 2026, month: 3, day: 12, hour: 23, minute: 59))
        let time = try date(DateComponents(year: 2026, month: 9, day: 1, hour: 5, minute: 5))

        let result = DateFormatting.eatenAtString(time: time, on: day, calendar: utc)
        #expect(result == "2026-03-12T05:05:00Z")
    }

    @Test("Midnight stays on the picked day")
    func midnightKeepsTheDay() throws {
        let day = try date(DateComponents(year: 2026, month: 12, day: 31, hour: 18))
        let time = try date(DateComponents(year: 2020, month: 1, day: 1, hour: 0, minute: 0))

        let result = DateFormatting.eatenAtString(time: time, on: day, calendar: utc)
        #expect(result == "2026-12-31T00:00:00Z")
    }

    @Test("Result parses back to the same instant")
    func roundTripsThroughTheParser() throws {
        let day = try date(DateComponents(year: 2026, month: 6, day: 1))
        let time = try date(DateComponents(year: 2026, month: 6, day: 1, hour: 7, minute: 8))

        let result = try #require(DateFormatting.eatenAtString(time: time, on: day, calendar: utc))
        let parsed = try #require(DateFormatting.isoDateTime(from: result))
        let components = utc.dateComponents([.hour, .minute, .second], from: parsed)
        #expect(components.hour == 7)
        #expect(components.minute == 8)
        #expect(components.second == 0)
    }

    private var zurich: Calendar {
        var calendar = Calendar(identifier: .gregorian)
        calendar.timeZone = TimeZone(identifier: "Europe/Zurich") ?? .gmt
        return calendar
    }

    @Test("Copying keeps the local wall-clock time across a DST change")
    func eatenAtKeepsLocalTimeAcrossDST() {
        let forward = DateFormatting.eatenAt("2026-03-20T07:30:00Z", onDate: "2026-04-02", calendar: zurich)
        #expect(forward == "2026-04-02T06:30:00Z")
        let back = DateFormatting.eatenAt("2026-04-02T21:45:00Z", onDate: "2026-03-05", calendar: zurich)
        #expect(back == "2026-03-05T22:45:00Z")
    }

    @Test("A missing eatenAt stays missing and garbage is left alone")
    func eatenAtNilAndInvalid() {
        #expect(DateFormatting.eatenAt(nil, onDate: "2026-04-02", calendar: zurich) == nil)
        #expect(DateFormatting.eatenAt("nonsense", onDate: "2026-04-02", calendar: zurich) == "nonsense")
    }

    private func zurichDate(_ hour: Int, _ minute: Int, second: Int = 0, day: Int = 5) throws -> Date {
        let components = DateComponents(year: 2026, month: 10, day: day, hour: hour, minute: minute, second: second)
        return try #require(zurich.date(from: components))
    }

    @Test("Replacing the minute keeps the hour and day and zeroes seconds")
    func replacingMinute() throws {
        let start = try zurichDate(12, 43, second: 27)
        let result = DateFormatting.replacingClock(of: start, minute: 30, calendar: zurich)
        let expected = try zurichDate(12, 30)
        #expect(result == expected)
    }

    @Test("Replacing the hour keeps the minute")
    func replacingHour() throws {
        let start = try zurichDate(12, 43)
        let result = DateFormatting.replacingClock(of: start, hour: 7, calendar: zurich)
        let expected = try zurichDate(7, 43)
        #expect(result == expected)
    }

    @Test("Successive hour and minute changes accumulate")
    func replacingClockAccumulates() throws {
        var value = try zurichDate(12, 43)
        value = DateFormatting.replacingClock(of: value, hour: 9, calendar: zurich)
        value = DateFormatting.replacingClock(of: value, minute: 5, calendar: zurich)
        let expected = try zurichDate(9, 5)
        #expect(value == expected)
    }

    @Test("Replacing the day keeps the wall-clock time")
    func replacingDay() throws {
        let start = try zurichDate(12, 43, second: 9)
        let day = try zurichDate(0, 0, day: 20)
        let result = DateFormatting.replacingDay(of: start, with: day, calendar: zurich)
        let expected = try zurichDate(12, 43, second: 9, day: 20)
        #expect(result == expected)
    }
}

@Suite("Clock Time Tests")
struct ClockTimeTests {
    private var zurich: Calendar {
        var calendar = Calendar(identifier: .gregorian)
        calendar.timeZone = TimeZone(identifier: "Europe/Zurich") ?? .gmt
        return calendar
    }

    private func entry(eatenAt: String?, createdAt: String?, date: String? = "2026-06-10") throws -> Entry {
        var json: [String: Any] = ["id": "e1", "mealType": "Breakfast", "servings": 1, "foodName": "Oats"]
        if let date { json["date"] = date }
        if let eatenAt { json["eatenAt"] = eatenAt }
        if let createdAt { json["createdAt"] = createdAt }
        return try JSONPatch.decode(Entry.self, from: json)
    }

    @Test("The clock time is 24-hour with two-digit hours, in the calendar's zone")
    func clockTimeIs24Hour() throws {
        let morning = try #require(DateFormatting.isoDateTime(from: "2026-06-10T05:07:00.000Z"))
        let evening = try #require(DateFormatting.isoDateTime(from: "2026-06-10T19:45:30Z"))
        let winter = try #require(DateFormatting.isoDateTime(from: "2026-01-15T22:05:00Z"))
        #expect(DateFormatting.clockTime(from: morning, calendar: zurich) == "07:07")
        #expect(DateFormatting.clockTime(from: evening, calendar: zurich) == "21:45")
        #expect(DateFormatting.clockTime(from: winter, calendar: zurich) == "23:05")
    }

    @Test("An entry's time is when it was eaten, else when it was logged, else none")
    func entryClockTime() throws {
        let eaten = try entry(eatenAt: "2026-06-10T10:30:00.000Z", createdAt: "2026-06-10T15:00:00.000Z")
        let logged = try entry(eatenAt: nil, createdAt: "2026-06-10T15:00:00.000Z")
        let unknown = try entry(eatenAt: nil, createdAt: nil)
        let garbage = try entry(eatenAt: "yesterday", createdAt: nil)
        #expect(eaten.loggedClockTime(calendar: zurich) == "12:30")
        #expect(logged.loggedClockTime(calendar: zurich) == "17:00")
        #expect(unknown.loggedClockTime(calendar: zurich) == nil)
        #expect(garbage.loggedClockTime(calendar: zurich) == nil)
    }

    @Test("A time on another day than the entry's, in the calendar's zone, is not shown")
    func entryClockTimeOtherDay() throws {
        let synced = try entry(eatenAt: "2026-06-11T06:00:00.000Z", createdAt: nil)
        let lateNight = try entry(eatenAt: "2026-06-09T21:59:00Z", createdAt: nil)
        let afterMidnight = try entry(eatenAt: "2026-06-09T22:30:00Z", createdAt: nil)
        let filledInLater = try entry(eatenAt: nil, createdAt: "2026-06-12T19:00:00.000Z")
        let undated = try entry(eatenAt: "2026-06-11T06:00:00.000Z", createdAt: nil, date: nil)
        #expect(synced.loggedClockTime(calendar: zurich) == nil)
        #expect(lateNight.loggedClockTime(calendar: zurich) == nil)
        #expect(afterMidnight.loggedClockTime(calendar: zurich) == "00:30")
        #expect(filledInLater.loggedClockTime(calendar: zurich) == nil)
        #expect(undated.loggedClockTime(calendar: zurich) == "08:00")
    }

    @Test("The day of an instant is the calendar zone's, counted in the Gregorian calendar")
    func isoDay() throws {
        let instant = try #require(DateFormatting.isoDateTime(from: "2026-06-09T22:30:00Z"))
        var japanese = Calendar(identifier: .japanese)
        japanese.timeZone = zurich.timeZone
        var utc = Calendar(identifier: .gregorian)
        utc.timeZone = .gmt
        #expect(DateFormatting.isoDay(of: instant, calendar: zurich) == "2026-06-10")
        #expect(DateFormatting.isoDay(of: instant, calendar: japanese) == "2026-06-10")
        #expect(DateFormatting.isoDay(of: instant, calendar: utc) == "2026-06-09")
    }

    @Test("A create for today is stamped with the moment it was logged; other days and set times are kept")
    func stampingEatenAt() throws {
        let evening = try #require(DateFormatting.isoDateTime(from: "2026-06-10T21:30:00Z"))
        let afterMidnight = try #require(DateFormatting.isoDateTime(from: "2026-06-10T22:30:00Z"))
        let today = EntryCreate(foodId: "f1", mealType: "Dinner", servings: 1, date: "2026-06-10")
        let tomorrow = EntryCreate(foodId: "f1", mealType: "Dinner", servings: 1, date: "2026-06-11")
        let picked = EntryCreate(
            foodId: "f1", mealType: "Dinner", servings: 1, date: "2026-06-10", eatenAt: "2026-06-10T17:00:00Z"
        )
        #expect(today.stampingEatenAt(at: evening, calendar: zurich).eatenAt == "2026-06-10T21:30:00Z")
        #expect(tomorrow.stampingEatenAt(at: evening, calendar: zurich).eatenAt == nil)
        #expect(today.stampingEatenAt(at: afterMidnight, calendar: zurich).eatenAt == nil)
        #expect(tomorrow.stampingEatenAt(at: afterMidnight, calendar: zurich).eatenAt == "2026-06-10T22:30:00Z")
        #expect(picked.stampingEatenAt(at: evening, calendar: zurich).eatenAt == "2026-06-10T17:00:00Z")
    }
}
