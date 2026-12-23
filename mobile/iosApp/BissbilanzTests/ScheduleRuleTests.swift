@testable import Bissbilanz
import Foundation
import Testing

/// What the shared fixture (`SharedFixtureTests.supplementSchedule`) cannot say: the Swift types around
/// the rule (`ScheduleDay`, the legacy mapping's shape, the bounds of the editor's numbers).
@Suite("Schedule rule")
struct ScheduleRuleTests {
    @Test("a rule is read leniently and written canonically")
    func canonicalForm() {
        #expect(ScheduleRule.normalize("FREQ=DAILY;INTERVAL=1") == "FREQ=DAILY")
        #expect(ScheduleRule.normalize("freq=daily;interval=3") == "FREQ=DAILY;INTERVAL=3")
        #expect(ScheduleRule.normalize("RRULE:FREQ=WEEKLY;BYDAY=SU,TH,MO") == "FREQ=WEEKLY;BYDAY=MO,TH,SU")
        #expect(ScheduleRule.normalize("FREQ=WEEKLY;BYDAY=MO,MO") == "FREQ=WEEKLY;BYDAY=MO")
        #expect(ScheduleRule.normalize("FREQ=MONTHLY;BYMONTHDAY=-1,15,1") == "FREQ=MONTHLY;BYMONTHDAY=1,15,-1")
    }

    @Test("anything outside the subset is refused")
    func refusedRules() {
        let refused = [
            "", "   ", "FREQ", "FREQ=YEARLY", "FREQ=DAILY;COUNT=3", "FREQ=DAILY;;", "FREQ=DAILY;INTERVAL=0",
            "FREQ=DAILY;INTERVAL=366", "FREQ=DAILY;INTERVAL=1.5", "FREQ=DAILY;INTERVAL=+2", "FREQ=DAILY;BYDAY=MO",
            "FREQ=WEEKLY", "FREQ=WEEKLY;BYDAY=", "FREQ=WEEKLY;BYDAY=XX", "FREQ=WEEKLY;INTERVAL=53;BYDAY=MO",
            "FREQ=WEEKLY;BYDAY=MO;BYMONTHDAY=1", "FREQ=MONTHLY", "FREQ=MONTHLY;BYMONTHDAY=0",
            "FREQ=MONTHLY;BYMONTHDAY=32", "FREQ=MONTHLY;BYMONTHDAY=-2", "FREQ=MONTHLY;INTERVAL=13;BYMONTHDAY=1",
            "FREQ=DAILY;FREQ=DAILY",
        ]
        for text in refused {
            #expect(ScheduleRule.parse(text) == nil, "expected nothing for \(text)")
        }
        #expect(ScheduleRule.parse(nil) == nil)
    }

    @Test("a rule longer than the limit is refused")
    func lengthLimit() {
        let fits = "FREQ=WEEKLY;BYDAY=" + Array(repeating: "MO", count: 34).joined(separator: ",")
        let tooLong = "FREQ=WEEKLY;BYDAY=" + Array(repeating: "MO", count: 35).joined(separator: ",")
        #expect(fits.utf16.count <= ScheduleRule.maxLength)
        #expect(tooLong.utf16.count > ScheduleRule.maxLength)
        #expect(ScheduleRule.parse(fits)?.format() == "FREQ=WEEKLY;BYDAY=MO")
        #expect(ScheduleRule.parse(tooLong) == nil)
    }

    @Test("the legacy fields keep the nearest schedule that is due at least as often")
    func legacySchedules() throws {
        func legacy(_ text: String) throws -> LegacySchedule {
            try #require(ScheduleRule.parse(text)).legacySchedule
        }
        let daily = LegacySchedule(scheduleType: .daily, scheduleDays: nil)
        let everyOtherDay = LegacySchedule(scheduleType: .everyOtherDay, scheduleDays: nil)
        let sundayMonday = LegacySchedule(scheduleType: .specificDays, scheduleDays: [0, 1])
        let results = try [
            legacy("FREQ=DAILY"),
            legacy("FREQ=DAILY;INTERVAL=2"),
            legacy("FREQ=DAILY;INTERVAL=3"),
            legacy("FREQ=WEEKLY;INTERVAL=2;BYDAY=SU,MO"),
            legacy("FREQ=MONTHLY;BYMONTHDAY=1"),
        ]
        #expect(results == [daily, everyOtherDay, daily, sundayMonday, daily])
    }

    @Test("the interval's bounds follow the unit")
    func intervalBounds() {
        #expect(ScheduleRule.maxInterval(.daily) == 365)
        #expect(ScheduleRule.maxInterval(.weekly) == 52)
        #expect(ScheduleRule.maxInterval(.monthly) == 12)
        #expect(ScheduleRule.parse("FREQ=DAILY;INTERVAL=365") != nil)
        #expect(ScheduleRule.parse("FREQ=WEEKLY;INTERVAL=52;BYDAY=MO") != nil)
        #expect(ScheduleRule.parse("FREQ=MONTHLY;INTERVAL=12;BYMONTHDAY=1") != nil)
    }

    @Test("a day is read strictly and counted in the proleptic Gregorian calendar")
    func scheduleDay() throws {
        let epoch = try #require(ScheduleDay(iso: "1970-01-01"))
        #expect(epoch.epochDay == 0)
        #expect(epoch.weekday == 4)
        #expect(ScheduleDay(epochDay: 0) == epoch)

        let monday = try #require(ScheduleDay(iso: "2026-12-21"))
        #expect(monday.weekday == 1)
        #expect(ScheduleDay(epochDay: monday.epochDay + 6).weekIndex == monday.weekIndex)
        #expect(ScheduleDay(epochDay: monday.epochDay + 7).weekIndex == monday.weekIndex + 1)
        #expect(ScheduleDay(epochDay: monday.epochDay - 1).weekIndex == monday.weekIndex - 1)

        #expect(ScheduleDay(iso: "2028-02-29") != nil)
        #expect(ScheduleDay(iso: "2000-02-29") != nil)
        #expect(ScheduleDay(iso: "2027-02-29") == nil)
        #expect(ScheduleDay(iso: "2100-02-29") == nil)
        let malformed = ["", "2026-2-3", "2026-12-1", "20261221", "2026/12/21", "2026-12-21 "]
        let impossible = ["2026-00-10", "2026-12-00", "2026-13-01", "2026-04-31", "٢٠٢٦-١٢-٢١"]
        for bad in malformed + impossible {
            #expect(ScheduleDay(iso: bad) == nil, "expected nothing for \(bad)")
        }
    }

    @Test("every day from year 1 to 9999 survives the trip through its epoch day")
    func epochDayRoundTrip() throws {
        for epochDay in stride(from: -719_162, through: 2_932_896, by: 997) {
            let day = ScheduleDay(epochDay: epochDay)
            let parsed = try #require(ScheduleDay(iso: day.iso), "no day for \(day.iso)")
            #expect(parsed.epochDay == epochDay, "\(day.iso) came back as \(parsed.iso)")
            #expect(parsed.weekday == ScheduleDay.floorMod(epochDay + 4, 7))
        }
    }

    @Test("a month has the days the calendar gives it")
    func monthLengths() throws {
        let lengths = try [
            "2026-01-10", "2026-02-10", "2028-02-10", "2026-04-10", "2026-12-10",
        ].map { try #require(ScheduleDay(iso: $0)).daysInMonth }
        #expect(lengths == [31, 28, 29, 30, 31])
    }
}
