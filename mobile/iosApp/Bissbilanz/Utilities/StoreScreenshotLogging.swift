#if DEBUG

import SwiftUI

/// Store-screenshot hook for the logging and food screens no deep link
/// reaches (day log, log form, entry editor, quick entry, AI meal sheet and
/// review, food editor, merge review, Enhance Foods). Launched with
/// `-store_screenshot_g1 <screen>` next to `-store_screenshots YES` and the
/// Favorites tab as landing tab, Favorites opens the named screen over itself
/// once the demo data is in place (`scripts/ios/store-screenshots.sh`).
struct StoreScreenshotLoggingHook: ViewModifier {
    nonisolated static let launchKey = "store_screenshot_g1"

    enum Screen: String, Identifiable {
        case dayLog = "day-log"
        case logForm = "log-form"
        case entryEdit = "entry-edit"
        case quickEntry = "quick-entry"
        case aiMeal = "ai-meal"
        case aiReview = "ai-review"
        case foodEdit = "food-edit"
        case foodCreate = "food-create"
        case foodMerge = "food-merge"
        case enhanceFoods = "enhance-foods"

        var id: String {
            rawValue
        }

        var isPushed: Bool {
            switch self {
            case .dayLog, .enhanceFoods: true
            default: false
            }
        }
    }

    @Environment(FoodRepository.self) private var foodRepository
    @Environment(EntryRepository.self) private var entryRepository

    @State private var sheet: Screen?
    @State private var pushed: Screen?

    private var requested: Screen? {
        guard StoreScreenshotSeed.isRequested,
              let raw = UserDefaults.standard.string(forKey: Self.launchKey)
        else { return nil }
        return Screen(rawValue: raw)
    }

    func body(content: Content) -> some View {
        content
            .navigationDestination(item: $pushed) { screen in
                StoreScreenshotLoggingPushed(screen: screen)
            }
            .sheet(item: $sheet) { screen in
                StoreScreenshotLoggingSheet(
                    screen: screen,
                    yogurt: foodRepository.food(id: "demo-food-yogurt"),
                    cottage: foodRepository.food(id: "demo-food-cottage"),
                    entry: demoEntry
                )
            }
            .task {
                guard let requested else { return }
                try? await Task.sleep(for: .seconds(1))
                if requested.isPushed {
                    pushed = requested
                } else {
                    sheet = requested
                }
            }
    }

    /// Today's yogurt, the entry the editor opens on.
    private var demoEntry: Entry? {
        let entries = entryRepository.entries(date: DateFormatting.today)
        return entries.first { $0.foodId == "demo-food-yogurt" } ?? entries.first
    }
}

private struct StoreScreenshotLoggingPushed: View {
    let screen: StoreScreenshotLoggingHook.Screen

    var body: some View {
        switch screen {
        case .dayLog:
            DayLogView(date: DateFormatting.today)
        default:
            EnhanceFoodsView()
        }
    }
}

private struct StoreScreenshotLoggingSheet: View {
    let screen: StoreScreenshotLoggingHook.Screen
    let yogurt: Food?
    let cottage: Food?
    let entry: Entry?

    var body: some View {
        switch screen {
        case .logForm:
            if let yogurt {
                LogFoodSheet(food: yogurt, date: DateFormatting.today, showsDetailsLink: true)
            }
        case .entryEdit:
            if let entry {
                EntryEditSheet(entry: entry) { _ in }
            }
        case .quickEntry:
            QuickEntrySheet(date: DateFormatting.today) {}
        case .aiMeal:
            AIMealSheet(date: DateFormatting.today)
        case .aiReview:
            NavigationStack {
                AIMealReviewView(estimate: Self.demoEstimate, date: DateFormatting.today, mealType: "Lunch")
            }
        case .foodEdit:
            if let yogurt {
                FoodEditSheet(food: yogurt)
            }
        case .foodCreate:
            FoodEditSheet()
        case .foodMerge:
            if let yogurt, let cottage {
                FoodMergeSheet(candidates: FoodMergeCandidates(foods: [yogurt, cottage])) { _ in }
            }
        case .dayLog, .enhanceFoods:
            EmptyView()
        }
    }

    /// A lunch the review can show: a matched food and two estimates, one of
    /// them flagged.
    private static var demoEstimate: MealEstimate {
        let german = L10n.currentLocale == .de
        return MealEstimate(items: [
            MealEstimateItem(
                name: german ? "Pouletbrust" : "Chicken breast",
                matchedFoodId: "demo-food-chicken",
                quantityDescription: "150 g",
                grams: 150,
                servings: 1,
                calories: 165,
                protein: 34.5,
                carbs: 0,
                fat: 2.7,
                fiber: 0,
                confidence: 0.92,
                warnings: nil
            ),
            MealEstimateItem(
                name: german ? "Basmatireis, gekocht" : "Basmati rice, cooked",
                matchedFoodId: nil,
                quantityDescription: german ? "1 Tasse (180 g)" : "1 cup (180 g)",
                grams: 180,
                servings: nil,
                calories: 234,
                protein: 4.9,
                carbs: 51,
                fat: 0.5,
                fiber: 0.7,
                confidence: 0.7,
                warnings: nil
            ),
            MealEstimateItem(
                name: german ? "Teriyakisauce" : "Teriyaki sauce",
                matchedFoodId: nil,
                quantityDescription: german ? "2 EL (30 ml)" : "2 tbsp (30 ml)",
                grams: 30,
                servings: nil,
                calories: 30,
                protein: 1.8,
                carbs: 9,
                fat: 0,
                fiber: 0,
                confidence: 0.4,
                warnings: [.caloriesRecalculated]
            ),
        ])
    }
}

#endif
