import SwiftUI
import WidgetKit

#if DEBUG

/// Store-screenshot review of the complication's faces: the shared views at
/// roughly their sizes on a 46 mm face, with the demo day and one over the
/// goal. A watch face draws them itself (its font for inline and the corner
/// label, its own gauge and tint), so this checks layout and type, not the
/// face's rendering. Opened with `-store_screenshot_screen complications`.
struct WatchComplicationGallery: View {
    private var snapshot: WidgetSnapshot {
        WatchScreenshotSeed.state.snapshot
    }

    /// The same day, 140 kcal over the goal.
    private var over: WidgetSnapshot {
        WidgetSnapshot(
            date: snapshot.date,
            localeCode: snapshot.localeCode,
            calories: 2340,
            protein: snapshot.protein,
            carbs: snapshot.carbs,
            fat: snapshot.fat,
            fiber: snapshot.fiber,
            calorieGoal: snapshot.calorieGoal,
            proteinGoal: snapshot.proteinGoal,
            carbGoal: snapshot.carbGoal,
            fatGoal: snapshot.fatGoal,
            fiberGoal: snapshot.fiberGoal,
            meals: snapshot.meals,
            latestWeightKg: snapshot.latestWeightKg,
            latestWeightDate: snapshot.latestWeightDate,
            favorites: snapshot.favorites,
            generatedAt: snapshot.generatedAt
        )
    }

    var body: some View {
        ScrollView {
            VStack(spacing: 8) {
                // Narrow enough for a 40 mm screen.
                HStack(spacing: 6) {
                    CalorieComplicationContent(snapshot: snapshot, family: .accessoryCircular)
                        .frame(width: 46, height: 46)
                    CalorieComplicationContent(snapshot: over, family: .accessoryCircular)
                        .frame(width: 46, height: 46)
                    CalorieComplicationContent(snapshot: snapshot, family: .accessoryCorner)
                        .frame(width: 40, height: 40)
                }
                CalorieComplicationContent(snapshot: snapshot, family: .accessoryRectangular)
                    .frame(height: 72)
                CalorieComplicationContent(snapshot: over, family: .accessoryRectangular)
                    .frame(height: 72)
                CalorieComplicationContent(snapshot: snapshot, family: .accessoryInline)
                    .font(.system(size: 13, weight: .medium))
                    .lineLimit(1)
            }
            .padding(.horizontal, WatchType.pageInset)
        }
        .background(Ledger.ground.ignoresSafeArea())
    }
}

#endif
