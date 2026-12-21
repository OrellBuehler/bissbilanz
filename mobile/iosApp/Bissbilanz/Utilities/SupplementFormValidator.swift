import Foundation

enum SupplementFormValidator {
    struct Ingredient: Equatable {
        var name: String
        var dosage: String
        var hasOriginalText: Bool
    }

    static func isValidIngredient(_ ingredient: Ingredient) -> Bool {
        guard !isBlank(ingredient.name) else { return false }
        return (Double.parseUserInput(ingredient.dosage) ?? 0) > 0 || ingredient.hasOriginalText
    }

    static func isValid(
        name: String,
        schedule: SupplementScheduleDraft,
        ingredients: [Ingredient]
    ) -> Bool {
        guard !isBlank(name), !ingredients.isEmpty, schedule.isValid else { return false }
        return ingredients.allSatisfy { isValidIngredient($0) }
    }

    private static func isBlank(_ text: String) -> Bool {
        text.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty
    }
}
