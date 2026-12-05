@testable import Bissbilanz
import SwiftUI
import Testing
import UIKit
import WidgetKit

extension SnapshotTests {
    /// The Home Screen widgets' views (PhoneShared/WidgetViews) at their sizes
    /// on a 6.3-inch iPhone, inside the system's 16-point margins and corner
    /// radius, as the Debug widget gallery draws them. The watch complications
    /// compile for watchOS only and are not covered.
    @MainActor
    @Suite
    struct Widgets {
        private let tone = WidgetTone()

        @Test func small() async throws {
            try await snapshotWidgets {
                HStack(spacing: 16) {
                    widget(.small) {
                        MacroWidgetContent(snapshot: Self.day, metric: .calories, family: .systemSmall, tone: tone)
                    }
                    widget(.small) {
                        MacroWidgetContent(snapshot: Self.over, metric: .calories, family: .systemSmall, tone: tone)
                    }
                }
                HStack(spacing: 16) {
                    widget(.small) {
                        MacroWidgetContent(snapshot: Self.day, metric: .protein, family: .systemSmall, tone: tone)
                    }
                    widget(.small) {
                        QuickWeightContent(snapshot: Self.day, tone: tone)
                    }
                }
                HStack(spacing: 16) {
                    widget(.small) {
                        QuickScanContent(family: .systemSmall, strings: Self.day.strings, tone: tone)
                    }
                    widget(.small) {
                        QuickAddContent(
                            foods: Self.foods,
                            mealType: nil,
                            family: .systemSmall,
                            strings: Self.day.strings,
                            tone: tone
                        )
                    }
                }
            }
        }

        @Test func medium() async throws {
            try await snapshotWidgets {
                widget(.medium) {
                    MacroSummaryContent(snapshot: Self.day, tone: tone)
                }
                widget(.medium) {
                    FavoritesContent(foods: Self.foods, strings: Self.day.strings, tone: tone)
                }
                widget(.medium) {
                    QuickAddContent(
                        foods: Self.foods,
                        mealType: .lunch,
                        family: .systemMedium,
                        strings: Self.day.strings,
                        tone: tone
                    )
                }
            }
        }

        @Test func large() async throws {
            try await snapshotWidgets {
                widget(.large) {
                    DayOverviewContent(snapshot: Self.day, tone: tone)
                }
                widget(.large) {
                    DayOverviewContent(snapshot: Self.over, tone: tone)
                }
            }
        }

        /// The widget sizes of a 402-point-wide iPhone.
        private enum Size {
            case small, medium, large

            var points: CGSize {
                switch self {
                case .small: CGSize(width: 170, height: 170)
                case .medium: CGSize(width: 364, height: 170)
                case .large: CGSize(width: 364, height: 382)
                }
            }
        }

        private func widget<Content: View>(_ size: Size, @ViewBuilder content: () -> Content) -> some View {
            content()
                .padding(16)
                .frame(width: size.points.width, height: size.points.height)
                .background(Ledger.ground, in: RoundedRectangle(cornerRadius: 22, style: .continuous))
                .clipShape(RoundedRectangle(cornerRadius: 22, style: .continuous))
        }

        private func snapshotWidgets<Content: View>(
            fileID: StaticString = #fileID,
            filePath: StaticString = #filePath,
            testName: String = #function,
            line: UInt = #line,
            column: UInt = #column,
            @ViewBuilder content: () -> Content
        ) async throws {
            try SnapshotEnvironment.require()
            for style in [UIUserInterfaceStyle.light, .dark] {
                let board = VStack(alignment: .leading, spacing: 16) {
                    content()
                }
                .padding(.vertical, 20)
                .frame(width: SnapshotRenderer.width)
                .background(Ledger.hairline)
                let image = try await SnapshotRenderer.block(board, style: style)
                assertImageSnapshot(
                    image,
                    named: style.snapshotName,
                    fileID: fileID,
                    filePath: filePath,
                    testName: testName,
                    line: line,
                    column: column
                )
            }
        }

        private static let date = "2026-06-10"

        private static var day: WidgetSnapshot {
            snapshot(calories: 1640, meals: [("Breakfast", 480), ("Lunch", 620), ("Snacks", 260), ("Dinner", 280)])
        }

        /// 140 kcal over the goal, with a meal type of the user's own.
        private static var over: WidgetSnapshot {
            snapshot(
                calories: 2340,
                meals: [("Breakfast", 480), ("Lunch", 820), ("Dinner", 640), ("Snacks", 260), ("Pre-workout", 140)]
            )
        }

        private static let foods: [WidgetSnapshot.FavoriteFood] = [
            WidgetSnapshot.FavoriteFood(id: "demo-food-oats", name: "Rolled oats", calories: 187),
            WidgetSnapshot.FavoriteFood(id: "demo-food-yogurt", name: "Greek yogurt", calories: 146),
            WidgetSnapshot.FavoriteFood(id: "demo-food-shake", name: "Whey protein shake", calories: 114),
            WidgetSnapshot.FavoriteFood(id: "demo-food-chicken", name: "Chicken breast", calories: 165),
            WidgetSnapshot.FavoriteFood(id: "demo-food-banana", name: "Banana", calories: 107),
            WidgetSnapshot.FavoriteFood(id: "demo-food-salmon", name: "Salmon fillet", calories: 260),
        ]

        private static func snapshot(calories: Double, meals: [(String, Double)]) -> WidgetSnapshot {
            WidgetSnapshot(
                date: date,
                localeCode: "en",
                calories: calories,
                protein: 118,
                carbs: 168,
                fat: 54,
                fiber: 24,
                calorieGoal: 2200,
                proteinGoal: 150,
                carbGoal: 240,
                fatGoal: 70,
                fiberGoal: 30,
                meals: meals.map { WidgetSnapshot.Meal(mealType: $0.0, calories: $0.1) },
                latestWeightKg: 76.9,
                latestWeightDate: date,
                favorites: foods,
                generatedAt: SnapshotEnvironment.now
            )
        }
    }
}
