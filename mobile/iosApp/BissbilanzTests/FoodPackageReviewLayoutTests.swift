@testable import Bissbilanz
import SwiftUI
import Testing
import UIKit

/// A package of 18,000 foods the user already has must not lay out 18,000 rows: that blocked the
/// main thread until iOS ended the app (BISSBILANZ-50).
@MainActor
@Suite("Food package review layout")
struct FoodPackageReviewLayoutTests {
    private var food: FoodPackageFoodSummary {
        FoodPackageFoodSummary(
            name: "Food", brand: nil, servingSize: 100, servingUnit: "g", calories: 100, protein: 1,
            carbs: 2, fat: 3, fiber: 4, barcode: nil, labels: [], imageUrl: nil
        )
    }

    private func conflicts(_ count: Int) -> [FoodPackageFoodConflict] {
        (0 ..< count).map { index in
            FoodPackageFoodConflict(
                ref: "f\(index)",
                reason: "name_brand",
                incoming: food,
                existing: FoodPackageExistingFood(
                    id: "e\(index)", name: "Food", brand: nil, servingSize: 100, servingUnit: "g",
                    calories: 100, protein: 1, carbs: 2, fat: 3, fiber: 4, barcode: nil, labels: [],
                    imageUrl: nil, entryCount: 0, recipeCount: 0
                ),
                alsoMatches: [],
                allowed: FoodPackageAction.allCases,
                notes: [],
                targetGroup: nil
            )
        }
    }

    private func height(_ count: Int) -> CGFloat {
        let group = FoodPackageFoodConflictsGroup(conflicts: conflicts(count), actions: .constant([:]))
        return UIHostingController(rootView: group)
            .sizeThatFits(in: CGSize(width: 390, height: 100_000)).height
    }

    @Test("Thousands of conflicts are laid out a page at a time")
    func pagesConflicts() {
        let few = height(5)
        let page = height(25)
        #expect(page > few)
        #expect(height(18000) == page)
    }
}
