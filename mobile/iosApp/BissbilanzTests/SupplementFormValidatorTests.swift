@testable import Bissbilanz
import Foundation
import Testing

@Suite("Supplement form validator")
struct SupplementFormValidatorTests {
    private static let vitamin = SupplementFormValidator.Ingredient(
        name: "Vitamin D", dosage: "20", hasOriginalText: false
    )

    private static let today = "2026-12-21"

    private static func valid(
        name: String = "Vitamin D",
        schedule: SupplementScheduleDraft = SupplementScheduleDraft(today: SupplementFormValidatorTests.today),
        ingredients: [SupplementFormValidator.Ingredient] = [SupplementFormValidatorTests.vitamin]
    ) -> Bool {
        SupplementFormValidator.isValid(name: name, schedule: schedule, ingredients: ingredients)
    }

    private static func weekly(_ days: Set<Int>, interval: Int = 1) -> SupplementScheduleDraft {
        var draft = SupplementScheduleDraft(today: today)
        draft.setFrequency(.weekly)
        draft.weekdays = days
        draft.setInterval(interval)
        return draft
    }

    private static func monthly(_ days: Set<Int>, interval: Int = 1) -> SupplementScheduleDraft {
        var draft = SupplementScheduleDraft(today: today)
        draft.setFrequency(.monthly)
        draft.monthDays = days
        draft.setInterval(interval)
        return draft
    }

    @Test("every day and every n days never need a pick")
    func daysNeedNoPick() {
        var every = SupplementScheduleDraft(today: Self.today)
        #expect(Self.valid(schedule: every))
        every.setInterval(3)
        #expect(Self.valid(schedule: every))
    }

    @Test("weeks need a weekday, months a day of the month")
    func weeksAndMonthsNeedADay() {
        #expect(!Self.valid(schedule: Self.weekly([])))
        #expect(Self.weekly([]).isMissingDays)
        #expect(Self.valid(schedule: Self.weekly([3])))
        #expect(!Self.valid(schedule: Self.monthly([])))
        #expect(Self.monthly([]).isMissingDays)
        #expect(Self.valid(schedule: Self.monthly([15])))
        #expect(Self.valid(schedule: Self.monthly([ScheduleRule.lastDay])))
    }

    @Test("days left over from a weekly pick do not block a daily schedule")
    func staleDaysAreHarmless() {
        var draft = Self.weekly([2])
        draft.setFrequency(.daily)
        #expect(draft.weekdays == [2])
        #expect(Self.valid(schedule: draft))

        var months = Self.monthly([])
        months.setFrequency(.daily)
        #expect(Self.valid(schedule: months))
    }

    @Test("a blank name is invalid")
    func blankName() {
        #expect(!Self.valid(name: ""))
        #expect(!Self.valid(name: "   "))
        #expect(!Self.valid(name: "\n"))
    }

    @Test("at least one ingredient is required")
    func needsAnIngredient() {
        #expect(!Self.valid(ingredients: []))
    }

    @Test("every ingredient needs a name")
    func ingredientNeedsAName() {
        let unnamed = SupplementFormValidator.Ingredient(name: " ", dosage: "20", hasOriginalText: false)
        #expect(!SupplementFormValidator.isValidIngredient(unnamed))
        #expect(!Self.valid(ingredients: [Self.vitamin, unnamed]))
    }

    @Test("an ingredient needs a positive dose or a preserved label")
    func ingredientNeedsADoseOrLabel() {
        func ingredient(_ dosage: String, label: Bool) -> SupplementFormValidator.Ingredient {
            SupplementFormValidator.Ingredient(name: "Zinc", dosage: dosage, hasOriginalText: label)
        }
        #expect(SupplementFormValidator.isValidIngredient(ingredient("15", label: false)))
        #expect(SupplementFormValidator.isValidIngredient(ingredient("0.5", label: false)))
        #expect(SupplementFormValidator.isValidIngredient(ingredient("0,5", label: false)))
        #expect(!SupplementFormValidator.isValidIngredient(ingredient("", label: false)))
        #expect(!SupplementFormValidator.isValidIngredient(ingredient("0", label: false)))
        #expect(!SupplementFormValidator.isValidIngredient(ingredient("-3", label: false)))
        #expect(!SupplementFormValidator.isValidIngredient(ingredient("abc", label: false)))
        #expect(SupplementFormValidator.isValidIngredient(ingredient("", label: true)))
        #expect(SupplementFormValidator.isValidIngredient(ingredient("abc", label: true)))
    }

    @Test("a form the validator accepts has a day it is due on")
    func acceptedFormsAreEventuallyDue() {
        let forms: [SupplementScheduleDraft] = [
            SupplementScheduleDraft(today: Self.today),
            Self.weekly([2]),
            Self.weekly([0, 5], interval: 2),
            Self.monthly([15]),
            Self.monthly([31]),
            Self.monthly([ScheduleRule.lastDay], interval: 12),
        ]
        for form in forms {
            #expect(Self.valid(schedule: form))
            #expect(form.nextDueDay != nil, "\(String(describing: form.ruleText)) is never due")
        }
    }

    @Test("a form the validator rejects has no schedule to store")
    func rejectedFormsStoreNothing() {
        for form in [Self.weekly([]), Self.monthly([])] {
            #expect(!Self.valid(schedule: form))
            #expect(form.ruleText == nil)
            #expect(form.legacySchedule == nil)
            #expect(form.nextDueDay == nil)
        }
    }
}
