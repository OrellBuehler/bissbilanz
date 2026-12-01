#if DEBUG

import SwiftUI

/// Store-screenshot hook for the logging and food screens no deep link
/// reaches (day log, log form, entry editor, quick entry, AI meal sheet and
/// review, food editor, merge review, Enhance Foods, the label sweep, the
/// nutrition label scan and the photo review and crop screens). Launched with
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
        /// The food editor scrolled to its end: macros, advanced, labels.
        case foodEditBottom = "food-edit-bottom"
        case labelSweep = "label-sweep"
        case nutritionLabel = "nutrition-label"
        case photoReview = "photo-review"
        case imageCrop = "image-crop"

        var id: String {
            rawValue
        }

        var isPushed: Bool {
            switch self {
            case .dayLog, .enhanceFoods, .labelSweep, .nutritionLabel: true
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
                Group {
                    StoreScreenshotLoggingSheet(
                        screen: screen,
                        yogurt: foodRepository.food(id: "demo-food-yogurt"),
                        cottage: foodRepository.food(id: "demo-food-cottage"),
                        entry: demoEntry
                    )
                }
                .ledgerSheet()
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
        case .labelSweep:
            LabelUnlabeledFoodsView()
        case .nutritionLabel:
            NutritionLabelScanView { _ in }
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
        case .foodEditBottom:
            if let yogurt {
                FoodEditSheet(food: yogurt)
                    .defaultScrollAnchor(.bottom)
            }
        case .photoReview:
            PhotoReviewSheet(image: Self.demoPhoto, onCancel: {}, onConfirm: { _, _ in })
        case .imageCrop:
            ImageCropSheet(image: Self.demoPhoto, onCancel: {}, onCropped: { _, _ in })
        case .dayLog, .enhanceFoods, .labelSweep, .nutritionLabel:
            EmptyView()
        }
    }

    /// A stand-in photo for the photo screens: a bowl on a table.
    private static var demoPhoto: UIImage {
        let size = CGSize(width: 900, height: 1200)
        return UIGraphicsImageRenderer(size: size).image { context in
            Ledger.UI.raised.setFill()
            context.fill(CGRect(origin: .zero, size: size))
            Ledger.UI.hairline.setFill()
            context.fill(CGRect(x: 0, y: 760, width: size.width, height: 440))
            Ledger.UI.carbs.setFill()
            context.cgContext.fillEllipse(in: CGRect(x: 170, y: 380, width: 560, height: 560))
            Ledger.UI.fiber.setFill()
            context.cgContext.fillEllipse(in: CGRect(x: 300, y: 470, width: 200, height: 200))
            Ledger.UI.fat.setFill()
            context.cgContext.fillEllipse(in: CGRect(x: 470, y: 600, width: 160, height: 160))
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
