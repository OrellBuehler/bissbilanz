import Foundation

// Strings the Ledger redesign added to the recipe, food package and assistant
// task screens. Kept in their own file to avoid merge conflicts in the shared
// Localization.swift; same `localized` helper, re-declared privately.
extension L10n {
    static func ledgerRecipesCount(_ count: Int) -> String {
        if count == 1 {
            return localized("ledger_recipes_count_one", en: "1 recipe", de: "1 Rezept")
        }
        return localized("ledger_recipes_count", en: "\(count) recipes", de: "\(count) Rezepte")
    }

    static var ledgerRecipesKcalPerServing: String {
        localized("ledger_recipes_kcal_per_serving", en: "kcal per serving", de: "kcal pro Portion")
    }

    static var ledgerRecipesSearch: String {
        localized("ledger_recipes_search", en: "Search recipes", de: "Rezepte suchen")
    }

    /// "1 serving", "2.5 servings".
    static func ledgerRecipesServings(_ servings: Double) -> String {
        let amount = MacroFormat.servings(servings)
        if servings == 1 {
            return localized("ledger_recipes_serving_one", en: "1 serving", de: "1 Portion")
        }
        return localized("ledger_recipes_servings", en: "\(amount) servings", de: "\(amount) Portionen")
    }

    /// The eyebrow over a recipe's name: "per serving", "per 1.5 servings".
    static func ledgerRecipesPerServings(_ servings: Double) -> String {
        let amount = MacroFormat.servings(servings)
        if servings == 1 {
            return localized("ledger_recipes_per_serving", en: "per serving", de: "pro Portion")
        }
        return localized("ledger_recipes_per_servings", en: "per \(amount) servings", de: "pro \(amount) Portionen")
    }

    static var ledgerRecipesWholeRecipe: String {
        localized("ledger_recipes_whole_recipe", en: "Whole recipe", de: "Ganzes Rezept")
    }

    static var ledgerRecipesPer100g: String {
        localized("ledger_recipes_per_100g", en: "Per 100 g", de: "Pro 100 g")
    }

    static var ledgerRecipesWhen: String {
        localized("ledger_recipes_when", en: "When", de: "Wann")
    }

    static var ledgerRecipesNewRecipe: String {
        localized("ledger_recipes_new_recipe", en: "New recipe", de: "Neues Rezept")
    }

    static var ledgerRecipesCookingForThisStep: String {
        localized("ledger_recipes_cooking_for_this_step", en: "For this step", de: "Für diesen Schritt")
    }

    static func ledgerRecipesCookingProgress(_ page: Int, of total: Int) -> String {
        localized(
            "ledger_recipes_cooking_progress",
            en: "Page \(page) of \(total)",
            de: "Seite \(page) von \(total)"
        )
    }

    static var ledgerRecipesBestFit: String {
        localized("ledger_recipes_best_fit", en: "Best fit", de: "Passt am besten")
    }

    static var ledgerPackageContents: String {
        localized("ledger_package_contents", en: "In the package", de: "Im Paket")
    }

    static var ledgerPackagePhotos: String {
        localized("ledger_package_photos", en: "Photos", de: "Fotos")
    }

    static var ledgerPackageSize: String {
        localized("ledger_package_size", en: "Size", de: "Grösse")
    }

    static var ledgerPackageSearchFilters: String {
        localized("ledger_package_search_filters", en: "Search brands and labels", de: "Marken und Labels suchen")
    }

    static var ledgerPackageReview: String {
        localized("ledger_package_review", en: "Review", de: "Prüfen")
    }

    static func ledgerTasksPhotoPosition(_ index: Int, of total: Int) -> String {
        "\(index) / \(total)"
    }

    private static func localized(_ key: String, en: String, de: String) -> String {
        switch currentLocale {
        case .en: en
        case .de: de
        }
    }
}
