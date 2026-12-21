@testable import Bissbilanz
import Foundation
import Testing

/// Ported case-for-case from `tests/utils/supplements.test.ts` and mirrored by the Kotlin
/// `SupplementScheduleTest`. The three implementations must agree; these fixtures are the
/// only thing keeping the Swift copy from drifting.
@MainActor
struct SupplementScheduleTests {
    /// Fixed to UTC so the fixtures don't shift with the machine's timezone.
    private var calendar: Calendar {
        var calendar = Calendar(identifier: .gregorian)
        calendar.timeZone = TimeZone(identifier: "UTC")!
        return calendar
    }

    private func day(_ year: Int, _ month: Int, _ day: Int, hour: Int = 0, minute: Int = 0) -> Date {
        calendar.date(from: DateComponents(year: year, month: month, day: day, hour: hour, minute: minute))!
    }

    private func supplement(
        scheduleType: ScheduleType,
        scheduleDays: [Int]? = nil,
        scheduleStartDate: String? = nil,
        scheduleRule: String? = nil,
        reminderTimes: [String]? = nil,
        isActive: Bool = true
    ) -> Supplement {
        Supplement(
            id: "s1", userId: "u1", name: "Vitamin D",
            scheduleType: scheduleType, scheduleDays: scheduleDays,
            scheduleStartDate: scheduleStartDate, scheduleRule: scheduleRule, isActive: isActive, sortOrder: 0,
            timeOfDay: nil, reminderTimes: reminderTimes, createdAt: nil, updatedAt: nil,
            ingredients: []
        )
    }

    @Test("daily is always due")
    func dailyAlwaysDue() {
        let s = supplement(scheduleType: .daily)
        #expect(SupplementSchedule.isDue(s, on: day(2026, 2, 17), calendar: calendar))
        #expect(SupplementSchedule.isDue(s, on: day(2026, 2, 18), calendar: calendar))
    }

    @Test("every_other_day is due on even days from the start date")
    func everyOtherDay() {
        let s = supplement(scheduleType: .everyOtherDay, scheduleStartDate: "2026-02-01")
        #expect(SupplementSchedule.isDue(s, on: day(2026, 2, 1), calendar: calendar))
        #expect(!SupplementSchedule.isDue(s, on: day(2026, 2, 2), calendar: calendar))
        #expect(SupplementSchedule.isDue(s, on: day(2026, 2, 3), calendar: calendar))
    }

    @Test("every_other_day defaults to due without a start date")
    func everyOtherDayNoStart() {
        let s = supplement(scheduleType: .everyOtherDay)
        #expect(SupplementSchedule.isDue(s, on: day(2026, 2, 17), calendar: calendar))
    }

    @Test("every_other_day treats an unparseable start date as no start date")
    func everyOtherDayBadStart() {
        let s = supplement(scheduleType: .everyOtherDay, scheduleStartDate: "not-a-date")
        #expect(SupplementSchedule.isDue(s, on: day(2026, 2, 17), calendar: calendar))
    }

    @Test("weekly is due on the matching day of week")
    func weekly() {
        // 2026-02-17 is a Tuesday -> server day 2
        #expect(SupplementSchedule.isDue(
            supplement(scheduleType: .weekly, scheduleDays: [2]), on: day(2026, 2, 17), calendar: calendar
        ))
        #expect(!SupplementSchedule.isDue(
            supplement(scheduleType: .weekly, scheduleDays: [1]), on: day(2026, 2, 17), calendar: calendar
        ))
    }

    @Test("specific_days is due on the listed days")
    func specificDays() {
        let s = supplement(scheduleType: .specificDays, scheduleDays: [1, 3, 5])
        #expect(!SupplementSchedule.isDue(s, on: day(2026, 2, 17), calendar: calendar)) // Tue
        #expect(SupplementSchedule.isDue(s, on: day(2026, 2, 18), calendar: calendar)) // Wed
    }

    @Test("Sunday maps to server day 0")
    func sundayIsZero() {
        // Apple's weekday component is 1=Sun; the server numbering is 0=Sun.
        #expect(SupplementSchedule.isDue(
            supplement(scheduleType: .specificDays, scheduleDays: [0]), on: day(2026, 2, 22), calendar: calendar
        ))
        #expect(!SupplementSchedule.isDue(
            supplement(scheduleType: .specificDays, scheduleDays: [7]), on: day(2026, 2, 22), calendar: calendar
        ))
    }

    @Test("isDue(onDay:) reads the day string, so a Sunday-only supplement skips Thursday")
    func dueOnDayString() {
        let sundays = supplement(scheduleType: .weekly, scheduleDays: [0])
        #expect(SupplementSchedule.isDue(sundays, onDay: "2026-12-13", calendar: calendar))
        #expect(!SupplementSchedule.isDue(sundays, onDay: "2026-12-11", calendar: calendar))
        #expect(SupplementSchedule.isDue(sundays, onDay: "not-a-day", calendar: calendar))
    }

    @Test("specific_days is never due with no days set")
    func specificDaysEmpty() {
        #expect(!SupplementSchedule.isDue(
            supplement(scheduleType: .specificDays, scheduleDays: []), on: day(2026, 2, 17), calendar: calendar
        ))
        #expect(!SupplementSchedule.isDue(
            supplement(scheduleType: .specificDays), on: day(2026, 2, 17), calendar: calendar
        ))
    }

    @Test("a rule is due on its own cycle: every other week counts whole Monday-to-Sunday weeks")
    func everyOtherWeekRule() {
        // 2026-12-23 is a Wednesday: its week (Mon 12-21 to Sun 12-27) is the first of the cycle.
        let s = supplement(
            scheduleType: .daily, scheduleStartDate: "2026-12-23", scheduleRule: "FREQ=WEEKLY;INTERVAL=2;BYDAY=MO,FR"
        )
        let due = ["2026-12-21", "2026-12-25", "2026-12-28", "2027-01-01", "2027-01-04", "2027-01-08", "2026-12-23"]
            .map { SupplementSchedule.isDue(s, onDay: $0, calendar: calendar) }
        #expect(due == [true, true, false, false, true, true, false])
    }

    @Test("a rule wins over the legacy fields, an unreadable one gives way to them")
    func ruleOverLegacyFields() {
        let monthly = supplement(scheduleType: .weekly, scheduleDays: [1], scheduleRule: "FREQ=MONTHLY;BYMONTHDAY=15")
        #expect(SupplementSchedule.isDue(monthly, onDay: "2026-12-15", calendar: calendar))
        #expect(!SupplementSchedule.isDue(monthly, onDay: "2026-12-14", calendar: calendar))

        let unreadable = supplement(scheduleType: .weekly, scheduleDays: [1], scheduleRule: "FREQ=YEARLY;BYMONTH=1")
        #expect(SupplementSchedule.isDue(unreadable, onDay: "2026-12-14", calendar: calendar))
        #expect(!SupplementSchedule.isDue(unreadable, onDay: "2026-12-15", calendar: calendar))

        let blank = supplement(scheduleType: .everyOtherDay, scheduleStartDate: "2026-12-14", scheduleRule: "")
        #expect(SupplementSchedule.isDue(blank, onDay: "2026-12-16", calendar: calendar))
        #expect(!SupplementSchedule.isDue(blank, onDay: "2026-12-15", calendar: calendar))
    }

    @Test("a monthly rule skips a month without the day and finds the last day of any month")
    func monthlyRules() {
        let thirtyFirst = supplement(scheduleType: .daily, scheduleRule: "FREQ=MONTHLY;BYMONTHDAY=31")
        #expect(SupplementSchedule.isDue(thirtyFirst, onDay: "2026-12-31", calendar: calendar))
        #expect(!SupplementSchedule.isDue(thirtyFirst, onDay: "2026-11-30", calendar: calendar))
        #expect(SupplementSchedule.isDue(thirtyFirst, onDay: "2027-01-31", calendar: calendar))

        let lastDay = supplement(
            scheduleType: .daily, scheduleStartDate: "2026-12-01", scheduleRule: "FREQ=MONTHLY;INTERVAL=2;BYMONTHDAY=-1"
        )
        let due = ["2026-12-31", "2027-01-31", "2027-02-27", "2027-02-28", "2028-02-29"]
            .map { SupplementSchedule.isDue(lastDay, onDay: $0, calendar: calendar) }
        #expect(due == [true, false, false, true, true])
    }

    @Test("isDue(on:) reads the day in the calendar's zone, whatever that calendar is")
    func dayOfAnInstant() throws {
        var zurich = Calendar(identifier: .gregorian)
        zurich.timeZone = try #require(TimeZone(identifier: "Europe/Zurich"))
        var buddhist = Calendar(identifier: .buddhist)
        buddhist.timeZone = try #require(TimeZone(identifier: "UTC"))

        let lateUtc = day(2026, 12, 21, hour: 23, minute: 30)
        #expect(ScheduleDay(date: lateUtc, calendar: calendar)?.iso == "2026-12-21")
        #expect(ScheduleDay(date: lateUtc, calendar: zurich)?.iso == "2026-12-22")
        #expect(ScheduleDay(date: lateUtc, calendar: buddhist)?.iso == "2026-12-21")

        let mondays = supplement(scheduleType: .weekly, scheduleDays: [1])
        #expect(SupplementSchedule.isDue(mondays, on: lateUtc, calendar: calendar))
        #expect(!SupplementSchedule.isDue(mondays, on: lateUtc, calendar: zurich))
        #expect(SupplementSchedule.isDue(mondays, on: lateUtc, calendar: buddhist))
    }

    @Test("a daylight saving change does not move a day of the cycle")
    func daylightSaving() throws {
        var zurich = Calendar(identifier: .gregorian)
        zurich.timeZone = try #require(TimeZone(identifier: "Europe/Zurich"))
        let s = supplement(scheduleType: .daily, scheduleStartDate: "2027-03-26", scheduleRule: "FREQ=DAILY;INTERVAL=2")
        // The clocks go forward on Sunday 2027-03-28.
        let due = try (26 ... 31).map { dayOfMonth in
            let parts = DateComponents(year: 2027, month: 3, day: dayOfMonth, hour: 0, minute: 30)
            let date = try #require(zurich.date(from: parts))
            return SupplementSchedule.isDue(s, on: date, calendar: zurich)
        }
        #expect(due == [true, false, true, false, true, false])
    }

    @Test("a day string that is not a YYYY-MM-DD day of the calendar counts as due")
    func unreadableDayIsDue() {
        let sundays = supplement(scheduleType: .weekly, scheduleDays: [0])
        for bad in ["2026-2-3", "2026-12-1", "20261211", "2026-02-30", "2026-13-01", "", "2026-12-11T00:00"] {
            #expect(SupplementSchedule.isDue(sundays, onDay: bad, calendar: calendar), "expected due for \(bad)")
        }
    }

    @Test("a sparse rule is armed only once the window reaches its day, and again as the window rolls forward")
    func sparseRuleWindow() {
        let s = supplement(scheduleType: .daily, scheduleRule: "FREQ=MONTHLY;BYMONTHDAY=15", reminderTimes: ["08:00"])
        let before = SupplementSchedule.occurrences(
            for: s, hhmm: "08:00", from: day(2026, 12, 16), days: 14, calendar: calendar
        )
        #expect(before.isEmpty)

        let rolled = SupplementSchedule.occurrences(
            for: s, hhmm: "08:00", from: day(2027, 1, 2), days: 14, calendar: calendar
        )
        #expect(rolled == [day(2027, 1, 15, hour: 8)])

        let past = SupplementSchedule.allOccurrences(
            for: s, from: day(2027, 1, 15, hour: 9), days: 14, calendar: calendar
        )
        #expect(past.isEmpty)
    }

    @Test("a weekly rule every second week has occurrences only in its weeks")
    func everyOtherWeekOccurrences() {
        let s = supplement(
            scheduleType: .daily, scheduleStartDate: "2026-12-21", scheduleRule: "FREQ=WEEKLY;INTERVAL=2;BYDAY=MO",
            reminderTimes: ["08:00"]
        )
        let found = SupplementSchedule.allOccurrences(
            for: s, from: day(2026, 12, 20), days: 30, calendar: calendar
        )
        #expect(found == [day(2026, 12, 21, hour: 8), day(2027, 1, 4, hour: 8), day(2027, 1, 18, hour: 8)])
    }

    @Test("the rule of a supplement is its scheduleRule, else the one its legacy fields describe")
    func ruleOfASupplement() {
        let ruled = supplement(scheduleType: .daily, scheduleRule: "rrule:freq=weekly;byday=th,mo")
        #expect(SupplementSchedule.rule(for: ruled)?.format() == "FREQ=WEEKLY;BYDAY=MO,TH")
        let legacy = supplement(scheduleType: .specificDays, scheduleDays: [0, 3])
        #expect(SupplementSchedule.rule(for: legacy)?.format() == "FREQ=WEEKLY;BYDAY=WE,SU")
        let withoutDays = supplement(scheduleType: .weekly)
        #expect(SupplementSchedule.rule(for: withoutDays) == nil)
    }

    @Test("the next due day looks 400 days ahead and counts from the given day")
    func nextDueDay() throws {
        let rule = try #require(ScheduleRule.parse("FREQ=WEEKLY;INTERVAL=2;BYDAY=MO"))
        #expect(SupplementSchedule.nextScheduleDay(rule, startDate: "2026-12-21", from: "2026-12-21") == "2026-12-21")
        #expect(SupplementSchedule.nextScheduleDay(rule, startDate: "2026-12-21", from: "2026-12-22") == "2027-01-04")
        #expect(SupplementSchedule.nextScheduleDay(rule, startDate: "2026-12-21", from: "later") == nil)
        #expect(SupplementSchedule.nextScheduleDay(nil, startDate: nil, from: "2026-12-21") == nil)
    }

    @Test("parseTime accepts well-formed times")
    func parseTimeValid() {
        #expect(SupplementSchedule.parseTime("08:00")?.hour == 8)
        #expect(SupplementSchedule.parseTime("00:00")?.minute == 0)
        #expect(SupplementSchedule.parseTime("23:59")?.hour == 23)
        #expect(SupplementSchedule.parseTime("23:59")?.minute == 59)
    }

    @Test("parseTime rejects anything else")
    func parseTimeInvalid() {
        for bad in ["8:00", "24:00", "08:60", "08:00:00", "", "0800", "ab:cd", "08-00"] {
            #expect(SupplementSchedule.parseTime(bad) == nil, "expected nil for \(bad)")
        }
    }

    @Test("occurrences enumerate due days ascending and exclude times already past")
    func occurrencesWindow() {
        let s = supplement(scheduleType: .everyOtherDay, scheduleStartDate: "2026-02-01")
        let found = SupplementSchedule.occurrences(
            for: s, hhmm: "08:00", from: day(2026, 2, 17), days: 5, calendar: calendar
        )
        #expect(found == [day(2026, 2, 17, hour: 8), day(2026, 2, 19, hour: 8), day(2026, 2, 21, hour: 8)])

        let afterEight = SupplementSchedule.occurrences(
            for: supplement(scheduleType: .daily), hhmm: "08:00",
            from: day(2026, 2, 17, hour: 9), days: 2, calendar: calendar
        )
        #expect(afterEight == [day(2026, 2, 18, hour: 8)])
    }

    @Test("occurrences yield nothing for inactive supplements or unparseable times")
    func occurrencesGuards() {
        #expect(SupplementSchedule.occurrences(
            for: supplement(scheduleType: .daily, isActive: false), hhmm: "08:00",
            from: day(2026, 2, 17), days: 5, calendar: calendar
        ).isEmpty)
        #expect(SupplementSchedule.occurrences(
            for: supplement(scheduleType: .daily), hhmm: "8:00",
            from: day(2026, 2, 17), days: 5, calendar: calendar
        ).isEmpty)
    }

    @Test("allOccurrences merge every reminder time, sorted")
    func allOccurrencesSorted() {
        let s = supplement(scheduleType: .daily, reminderTimes: ["20:00", "08:00"])
        let found = SupplementSchedule.allOccurrences(
            for: s, from: day(2026, 2, 17), days: 2, calendar: calendar
        )
        #expect(found == [
            day(2026, 2, 17, hour: 8), day(2026, 2, 17, hour: 20),
            day(2026, 2, 18, hour: 8), day(2026, 2, 18, hour: 20),
        ])
    }

    @Test("notification identifiers encode supplement, day and time")
    func identifierFormat() {
        let id = SupplementReminderScheduler.identifier(supplementId: "abc", day: "20260217", hhmm: "08:00")
        #expect(id == "supp-abc-20260217-0800")
        // cancelToday matches on the "supp-<id>-<day>-" prefix.
        #expect(id.hasPrefix("supp-abc-20260217-"))
    }

    @Test("skip markers round-trip and prune after the retention window")
    func skipMarkers() throws {
        let supplementId = "skip-test-\(UUID().uuidString)"
        let today = Date()
        SupplementReminderSkips.markSkipped(supplementId: supplementId, on: today)
        #expect(SupplementReminderSkips.isSkipped(supplementId: supplementId, on: today))

        // A marker four days old is outside the two-day retention window.
        let old = try #require(Calendar.current.date(byAdding: .day, value: -4, to: today))
        SupplementReminderSkips.markSkipped(supplementId: supplementId, on: old)
        SupplementReminderSkips.prune(now: today)
        #expect(!SupplementReminderSkips.isSkipped(supplementId: supplementId, on: old))
        #expect(SupplementReminderSkips.isSkipped(supplementId: supplementId, on: today))

        UserDefaults.standard.removeObject(
            forKey: SupplementReminderSkips.key(supplementId: supplementId, on: today)
        )
    }
}
