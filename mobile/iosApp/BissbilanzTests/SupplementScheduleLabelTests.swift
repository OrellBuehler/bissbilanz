@testable import Bissbilanz
import Foundation
import Testing

/// The one wording of a schedule, as the web and Android print it. The label is a function of the
/// rule and a language, so these tests never switch the app's language.
@Suite("Supplement schedule label")
struct SupplementScheduleLabelTests {
    struct Wording {
        let rule: String
        let en: String
        let de: String

        init(_ rule: String, _ en: String, _ de: String) {
            self.rule = rule
            self.en = en
            self.de = de
        }
    }

    static let wordings = [
        Wording("FREQ=DAILY", "Daily", "Täglich"),
        Wording("FREQ=DAILY;INTERVAL=2", "Every other day", "Jeden zweiten Tag"),
        Wording("FREQ=DAILY;INTERVAL=3", "Every 3 days", "Alle 3 Tage"),
        Wording("FREQ=DAILY;INTERVAL=365", "Every 365 days", "Alle 365 Tage"),
        Wording("FREQ=WEEKLY;BYDAY=MO,TH", "Mon, Thu", "Mo, Do"),
        Wording("FREQ=WEEKLY;BYDAY=TH,MO", "Mon, Thu", "Mo, Do"),
        Wording("FREQ=WEEKLY;BYDAY=SU,SA", "Sat, Sun", "Sa, So"),
        Wording(
            "FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR,SA,SU",
            "Mon, Tue, Wed, Thu, Fri, Sat, Sun",
            "Mo, Di, Mi, Do, Fr, Sa, So"
        ),
        Wording("FREQ=WEEKLY;INTERVAL=2;BYDAY=MO,TH", "Every other week: Mon, Thu", "Jede zweite Woche: Mo, Do"),
        Wording("FREQ=WEEKLY;INTERVAL=3;BYDAY=MO,TH", "Every 3 weeks: Mon, Thu", "Alle 3 Wochen: Mo, Do"),
        Wording("FREQ=MONTHLY;BYMONTHDAY=1,15", "Monthly on day 1, 15", "Monatlich am 1., 15."),
        Wording("FREQ=MONTHLY;BYMONTHDAY=15,1", "Monthly on day 1, 15", "Monatlich am 1., 15."),
        Wording("FREQ=MONTHLY;INTERVAL=2;BYMONTHDAY=1", "Every other month on day 1", "Jeden zweiten Monat am 1."),
        Wording("FREQ=MONTHLY;INTERVAL=3;BYMONTHDAY=1", "Every 3 months on day 1", "Alle 3 Monate am 1."),
        Wording("FREQ=MONTHLY;BYMONTHDAY=15,-1", "Monthly on day 15, last day", "Monatlich am 15., letzten Tag"),
        Wording("FREQ=MONTHLY;BYMONTHDAY=-1", "Monthly on the last day", "Monatlich am letzten Tag"),
        Wording(
            "FREQ=MONTHLY;INTERVAL=2;BYMONTHDAY=-1",
            "Every other month on the last day",
            "Jeden zweiten Monat am letzten Tag"
        ),
    ]

    @Test("every rule reads the same way in English and German")
    func wording() throws {
        for wording in Self.wordings {
            let rule = try #require(ScheduleRule.parse(wording.rule), "unreadable \(wording.rule)")
            #expect(L10n.supplementScheduleLabel(rule, locale: .en) == wording.en, "\(wording.rule) in English")
            #expect(L10n.supplementScheduleLabel(rule, locale: .de) == wording.de, "\(wording.rule) in German")
        }
    }

    @Test("a rule that is not canonical is worded like its canonical form")
    func canonicalWording() throws {
        let lenient = try #require(ScheduleRule.parse("rrule:freq=weekly;interval=2;byday=su,th,mo"))
        #expect(L10n.supplementScheduleLabel(lenient, locale: .en) == "Every other week: Mon, Thu, Sun")
        #expect(L10n.supplementScheduleLabel(lenient, locale: .de) == "Jede zweite Woche: Mo, Do, So")
    }
}
