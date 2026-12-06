import SwiftUI
import WidgetKit

#if DEBUG

/// Store-screenshot review of the complications' faces: the shared views at
/// roughly their sizes on a 46 mm face, one complication kind per page so each
/// fits a screen. The calorie page (`-store_screenshot_screen complications`)
/// shows the demo day and one over the goal; the protein, macros and weight
/// pages (`complications-protein`, `complications-macros`,
/// `complications-weight`, the last with the quick log) show the demo day and
/// the face before the phone has sent anything, or an older weigh-in. A watch
/// face draws them itself (its font for inline and the corner label, its own
/// gauge, backdrop and tint), so this checks layout and type, not the face's
/// rendering.
struct WatchComplicationGallery: View {
    enum Page {
        case calories
        case protein
        case macros
        case weight
    }

    let page: Page

    var body: some View {
        ScrollView {
            Group {
                switch page {
                case .calories: CalorieComplicationGalleryPage()
                case .protein: ProteinComplicationGalleryPage()
                case .macros: MacrosComplicationGalleryPage()
                case .weight: WeightComplicationGalleryPage()
                }
            }
            .padding(.horizontal, WatchType.pageInset)
        }
        .background(Ledger.ground.ignoresSafeArea())
    }
}

/// The timeline entries the pages draw, through the face's own rules.
private enum GalleryEntry {
    /// The demo day.
    static var demo: WatchComplicationTimeline.Entry {
        WatchComplicationTimeline.entry(for: WatchScreenshotSeed.state, at: Date())
    }

    /// Before the phone has sent anything.
    static var empty: WatchComplicationTimeline.Entry {
        WatchComplicationTimeline.entry(for: nil, at: Date())
    }

    /// The demo day with the last weigh-in four days back and no 7-day change.
    static var olderWeight: WatchComplicationTimeline.Entry {
        var state = WatchScreenshotSeed.state
        let day = Calendar.current.date(byAdding: .day, value: -4, to: Date()) ?? Date()
        state.weight = WatchWeightInfo(
            latestKg: 77.3,
            latestDate: WidgetSnapshotStore.isoDateString(from: day),
            delta7dKg: nil
        )
        return WatchComplicationTimeline.entry(for: state, at: Date())
    }
}

/// The inline slot in about the face's font.
private extension View {
    func galleryInline() -> some View {
        font(.system(size: 13, weight: .medium))
            .lineLimit(1)
    }
}

private struct CalorieComplicationGalleryPage: View {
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
                .galleryInline()
        }
    }
}

private struct ProteinComplicationGalleryPage: View {
    var body: some View {
        VStack(spacing: 8) {
            HStack(spacing: 6) {
                ProteinComplicationContent(entry: GalleryEntry.demo, family: .accessoryCircular)
                    .frame(width: 46, height: 46)
                ProteinComplicationContent(entry: GalleryEntry.empty, family: .accessoryCircular)
                    .frame(width: 46, height: 46)
                ProteinComplicationContent(entry: GalleryEntry.demo, family: .accessoryCorner)
                    .frame(width: 40, height: 40)
            }
            ProteinComplicationContent(entry: GalleryEntry.demo, family: .accessoryRectangular)
                .frame(height: 72)
            ProteinComplicationContent(entry: GalleryEntry.empty, family: .accessoryRectangular)
                .frame(height: 72)
            ProteinComplicationContent(entry: GalleryEntry.demo, family: .accessoryInline)
                .galleryInline()
        }
    }
}

private struct MacrosComplicationGalleryPage: View {
    var body: some View {
        VStack(spacing: 8) {
            MacrosComplicationContent(entry: GalleryEntry.demo, family: .accessoryRectangular)
                .frame(height: 72)
            MacrosComplicationContent(entry: GalleryEntry.empty, family: .accessoryRectangular)
                .frame(height: 72)
            MacrosComplicationContent(entry: GalleryEntry.demo, family: .accessoryInline)
                .galleryInline()
            MacrosComplicationContent(entry: GalleryEntry.empty, family: .accessoryInline)
                .galleryInline()
        }
    }
}

private struct WeightComplicationGalleryPage: View {
    private var localeCode: String {
        GalleryEntry.demo.snapshot.localeCode
    }

    var body: some View {
        VStack(spacing: 8) {
            HStack(spacing: 6) {
                WeightComplicationContent(entry: GalleryEntry.demo, family: .accessoryCircular)
                    .frame(width: 46, height: 46)
                QuickLogComplicationContent(localeCode: localeCode, family: .accessoryCircular)
                    .frame(width: 46, height: 46)
                QuickLogComplicationContent(localeCode: localeCode, family: .accessoryCorner)
                    .frame(width: 40, height: 40)
            }
            WeightComplicationContent(entry: GalleryEntry.demo, family: .accessoryRectangular)
                .frame(height: 72)
            WeightComplicationContent(entry: GalleryEntry.olderWeight, family: .accessoryRectangular)
                .frame(height: 72)
            WeightComplicationContent(entry: GalleryEntry.demo, family: .accessoryInline)
                .galleryInline()
        }
    }
}

#endif
