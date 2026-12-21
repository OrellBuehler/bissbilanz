@testable import Bissbilanz
import Foundation
import Testing

/// The schedule editor's state and how it maps to and from a rule. 2026-12-21 is a Monday.
@Suite("Supplement schedule draft")
struct SupplementScheduleDraftTests {
    private static let monday = "2026-12-21"
    private static let newYearsEve = "2026-12-31"

    private static func drafted(_ text: String, startDate: String? = nil) -> SupplementScheduleDraft {
        SupplementScheduleDraft(rule: ScheduleRule.parse(text), startDate: startDate, today: monday)
    }

    @Test("a new draft is every day, valid, without a start date")
    func newDraft() {
        let draft = SupplementScheduleDraft(today: Self.monday)
        #expect(draft.frequency == .daily)
        #expect(draft.interval == 1)
        #expect(draft.isValid)
        #expect(draft.ruleText == "FREQ=DAILY")
        #expect(draft.scheduleStartDate == nil)
        #expect(draft.legacySchedule == LegacySchedule(scheduleType: .daily, scheduleDays: nil))
        #expect(draft.nextDueDay == Self.monday)
    }

    @Test("Weeks starts on today's weekday and Months on today's day of the month")
    func defaultsToToday() {
        var weeks = SupplementScheduleDraft(today: Self.monday)
        weeks.setFrequency(.weekly)
        #expect(weeks.weekdays == [1])
        #expect(weeks.ruleText == "FREQ=WEEKLY;BYDAY=MO")

        var months = SupplementScheduleDraft(today: Self.newYearsEve)
        months.setFrequency(.monthly)
        #expect(months.monthDays == [31])
        #expect(months.ruleText == "FREQ=MONTHLY;BYMONTHDAY=31")
        #expect(months.hasShortMonthDay)
    }

    @Test("a frequency switch keeps what was picked before and never overwrites it")
    func switchingKeepsPicks() {
        var draft = SupplementScheduleDraft(today: Self.monday)
        draft.setFrequency(.weekly)
        draft.weekdays = [3, 5]
        draft.setFrequency(.monthly)
        draft.monthDays = [1, ScheduleRule.lastDay]
        draft.setFrequency(.weekly)
        #expect(draft.weekdays == [3, 5])
        #expect(draft.ruleText == "FREQ=WEEKLY;BYDAY=WE,FR")
        draft.setFrequency(.monthly)
        #expect(draft.monthDays == [1, ScheduleRule.lastDay])
        #expect(draft.ruleText == "FREQ=MONTHLY;BYMONTHDAY=1,-1")
        draft.setFrequency(.daily)
        #expect(draft.ruleText == "FREQ=DAILY")
    }

    @Test("Weeks or Months with nothing picked is invalid")
    func missingDays() {
        var draft = SupplementScheduleDraft(today: Self.monday)
        draft.setFrequency(.weekly)
        draft.weekdays = []
        #expect(draft.rule == nil)
        #expect(!draft.isValid)
        #expect(draft.isMissingDays)
        #expect(draft.ruleText == nil)
        #expect(draft.legacySchedule == nil)
        #expect(draft.nextDueDay == nil)

        draft.setFrequency(.monthly)
        draft.monthDays = []
        #expect(!draft.isValid)
        draft.monthDays = [ScheduleRule.lastDay]
        #expect(draft.isValid)
        #expect(!draft.hasShortMonthDay)
    }

    @Test("the interval stays within its unit and a typed amount cannot break it")
    func intervalBounds() {
        var draft = SupplementScheduleDraft(today: Self.monday)
        draft.setInterval(0)
        #expect(draft.interval == 1)
        draft.setInterval(400)
        #expect(draft.interval == 365)

        draft.setFrequency(.weekly)
        #expect(draft.interval == 52)
        draft.setFrequency(.monthly)
        #expect(draft.interval == 12)
        draft.setInterval(13)
        #expect(draft.interval == 12)
        draft.setFrequency(.daily)
        #expect(draft.interval == 12)

        draft.setInterval(typed: 2.6)
        #expect(draft.interval == 3)
        draft.setInterval(typed: .nan)
        #expect(draft.interval == 3)
        draft.setInterval(typed: .infinity)
        #expect(draft.interval == 365)
        draft.setInterval(typed: 1e300)
        #expect(draft.interval == 365)
        draft.setInterval(typed: 0.2)
        #expect(draft.interval == 1)
    }

    @Test("the starting day is stored only for an interval above one")
    func startDate() {
        var draft = SupplementScheduleDraft(today: Self.monday)
        draft.startDay = "2026-12-14"
        #expect(!draft.needsStartDate)
        #expect(draft.scheduleStartDate == nil)
        draft.setInterval(2)
        #expect(draft.needsStartDate)
        #expect(draft.scheduleStartDate == "2026-12-14")
    }

    @Test("a stored rule fills the fields, the stored start day or else today")
    func fromARule() {
        let stored = Self.drafted("FREQ=WEEKLY;INTERVAL=3;BYDAY=SU,MO", startDate: "2026-12-14")
        #expect(stored.frequency == .weekly)
        #expect(stored.interval == 3)
        #expect(stored.weekdays == [0, 1])
        #expect(stored.startDay == "2026-12-14")
        #expect(stored.ruleText == "FREQ=WEEKLY;INTERVAL=3;BYDAY=MO,SU")
        #expect(stored.legacySchedule == LegacySchedule(scheduleType: .specificDays, scheduleDays: [0, 1]))

        #expect(Self.drafted("FREQ=DAILY;INTERVAL=2").startDay == Self.monday)
        #expect(Self.drafted("FREQ=DAILY;INTERVAL=2", startDate: "later").startDay == Self.monday)
        #expect(Self.drafted("FREQ=DAILY;INTERVAL=2", startDate: "2026-02-30").startDay == Self.monday)
    }

    @Test("every rule the editor can make comes back from its own text")
    func roundTrip() {
        let texts = [
            "FREQ=DAILY", "FREQ=DAILY;INTERVAL=2", "FREQ=DAILY;INTERVAL=365",
            "FREQ=WEEKLY;BYDAY=MO", "FREQ=WEEKLY;INTERVAL=2;BYDAY=MO,TH",
            "FREQ=WEEKLY;INTERVAL=52;BYDAY=MO,TU,WE,TH,FR,SA,SU",
            "FREQ=MONTHLY;BYMONTHDAY=1", "FREQ=MONTHLY;INTERVAL=3;BYMONTHDAY=1,15,-1",
            "FREQ=MONTHLY;INTERVAL=12;BYMONTHDAY=-1",
        ]
        for text in texts {
            let ruleText = Self.drafted(text, startDate: "2026-12-14").ruleText
            #expect(ruleText == text, "\(text) changed on its way through the editor")
        }
    }

    @Test("a supplement that is weekly without a day opens on Weeks with nothing picked")
    func weeklyWithoutDays() {
        let supplement = Self.supplement(scheduleType: .specificDays, scheduleDays: [])
        let draft = SupplementScheduleDraft(supplement: supplement, today: Self.monday)
        #expect(draft.frequency == .weekly)
        #expect(draft.weekdays.isEmpty)
        #expect(!draft.isValid)
    }

    @Test("a supplement with only legacy fields opens as the rule they describe")
    func fromLegacyFields() {
        let everyOther = SupplementScheduleDraft(
            supplement: Self.supplement(scheduleType: .everyOtherDay, scheduleStartDate: "2026-12-14"),
            today: Self.monday
        )
        #expect(everyOther.ruleText == "FREQ=DAILY;INTERVAL=2")
        #expect(everyOther.scheduleStartDate == "2026-12-14")

        let days = SupplementScheduleDraft(
            supplement: Self.supplement(scheduleType: .specificDays, scheduleDays: [5, 1]),
            today: Self.monday
        )
        #expect(days.ruleText == "FREQ=WEEKLY;BYDAY=MO,FR")

        let ruled = SupplementScheduleDraft(
            supplement: Self.supplement(
                scheduleType: .daily,
                scheduleRule: "FREQ=MONTHLY;INTERVAL=2;BYMONTHDAY=15",
                scheduleStartDate: "2026-12-01"
            ),
            today: Self.monday
        )
        #expect(ruled.frequency == .monthly)
        #expect(ruled.ruleText == "FREQ=MONTHLY;INTERVAL=2;BYMONTHDAY=15")
        #expect(ruled.startDay == "2026-12-01")
    }

    @Test("the next due day counts from the starting day")
    func nextDue() {
        var draft = SupplementScheduleDraft(today: "2026-12-22")
        draft.setFrequency(.weekly)
        draft.weekdays = [1]
        draft.setInterval(2)
        draft.startDay = Self.monday
        #expect(draft.nextDueDay == "2027-01-04")
        draft.startDay = "2026-12-28"
        #expect(draft.nextDueDay == "2026-12-28")
        draft.setInterval(1)
        #expect(draft.nextDueDay == "2026-12-28")
    }

    @Test("an interval of twelve months that never meets its day has no next due day")
    func neverDue() {
        var draft = SupplementScheduleDraft(today: Self.monday)
        draft.setFrequency(.monthly)
        draft.monthDays = [30]
        draft.setInterval(12)
        draft.startDay = "2026-02-10"
        #expect(draft.isValid)
        #expect(draft.nextDueDay == nil)
    }

    @Test("the form validator wants a name, an ingredient and a schedule that can be saved")
    func validatorUsesTheDraft() {
        let vitamin = SupplementFormValidator.Ingredient(name: "Vitamin D", dosage: "20", hasOriginalText: false)
        var draft = SupplementScheduleDraft(today: Self.monday)
        #expect(SupplementFormValidator.isValid(name: "D", schedule: draft, ingredients: [vitamin]))
        draft.setFrequency(.weekly)
        draft.weekdays = []
        #expect(!SupplementFormValidator.isValid(name: "D", schedule: draft, ingredients: [vitamin]))
        draft.weekdays = [4]
        #expect(SupplementFormValidator.isValid(name: "D", schedule: draft, ingredients: [vitamin]))
    }

    private static func supplement(
        scheduleType: ScheduleType,
        scheduleDays: [Int]? = nil,
        scheduleRule: String? = nil,
        scheduleStartDate: String? = nil
    ) -> Supplement {
        Supplement(
            id: "s1", userId: "u1", name: "Vitamin D",
            scheduleType: scheduleType, scheduleDays: scheduleDays,
            scheduleStartDate: scheduleStartDate, scheduleRule: scheduleRule, isActive: true, sortOrder: 0,
            timeOfDay: nil, reminderTimes: nil, createdAt: nil, updatedAt: nil,
            ingredients: []
        )
    }
}
