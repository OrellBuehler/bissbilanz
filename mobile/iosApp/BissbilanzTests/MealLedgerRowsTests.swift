@testable import Bissbilanz
import Foundation
import Testing

@Suite("Meal ledger rows")
struct MealLedgerRowsTests {
    private func entry(calories: Double, servings: Double = 1) throws -> Entry {
        let json: [String: Any] = [
            "id": UUID().uuidString, "mealType": "Lunch", "servings": servings, "foodName": "Pasta", "calories": calories,
        ]
        return try JSONPatch.decode(Entry.self, from: json)
    }

    @Test("The calorie column holds four digits, or the meal's longest figure")
    func caloriesWidest() throws {
        let snack = try entry(calories: 87)
        let pizza = try entry(calories: 1114)
        let feast = try entry(calories: 5000, servings: 2.5)
        #expect(MealLedgerRows.caloriesWidest([]) == "0000")
        #expect(MealLedgerRows.caloriesWidest([snack, pizza]) == "0000")
        #expect(MealLedgerRows.caloriesWidest([snack, feast]) == "00000")
    }

    @Test("A portion other than one serving gets its suffix")
    func portion() throws {
        let one = try entry(calories: 100)
        let more = try entry(calories: 100, servings: 1.5)
        #expect(MealLedgerRows.portion(one) == nil)
        #expect(MealLedgerRows.portion(more)?.hasSuffix("\u{00D7}") == true)
    }
}
