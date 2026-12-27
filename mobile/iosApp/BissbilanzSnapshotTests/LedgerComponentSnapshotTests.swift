@testable import Bissbilanz
import SwiftUI
import Testing
import UIKit

extension SnapshotTests {
    /// The Ledger building blocks (Components/Ledger), grouped the way the
    /// screens use them, and Today's meal rows, light and dark at the pinned
    /// iPhone's width.
    @MainActor
    @Suite
    struct LedgerComponents {
        @Test func headers() async throws {
            try await snapshotBlock {
                LedgerScreenHeader(eyebrow: "Wednesday, 10 Jun", title: "Today") {
                    LedgerIconButton(systemImage: "chevron.right", accessibilityLabel: "Next day") {}
                }
                LedgerScreenHeader(title: "Settings")
                LedgerSectionHeader("Breakfast") {
                    LedgerSectionTotal("612 kcal")
                }
                LedgerSectionHeader("Sync") {
                    LedgerSectionStatus(text: "Session expired", tint: Ledger.warning)
                }
                LedgerSectionHeader("Favorites") {
                    LedgerSectionAction(title: "Edit") {}
                }
            }
        }

        @Test func rows() async throws {
            try await snapshotBlock {
                VStack(spacing: 0) {
                    LedgerRow(label: "Greek yogurt", suffix: "150 g", value: "146")
                    LedgerRow(label: "Protein", value: "118 / 150 g", valueColor: Ledger.ink)
                    LedgerRow(label: "Over the goal", value: "+140", valueColor: Ledger.destructive)
                    LedgerValueRow(label: "Serving", value: "150 g", supportingText: "One pot")
                    LedgerToggleRow("Show tips", supportingText: "Hints on the screens", isOn: .constant(true))
                    LedgerToggleRow("Auto-label new foods", isOn: .constant(false))
                    LedgerChoiceRow(
                        "Appearance",
                        selection: .constant("System"),
                        options: ["System", "Light", "Dark"]
                    ) { $0 }
                    LedgerAddRowLabel(title: "Add ingredient")
                }
                LedgerFormNote("Entries made offline upload when you are back online.", systemImage: "info.circle")
            }
        }

        /// Today's meal rows: the time each entry was eaten in its own column
        /// before the calories, an entry without a time keeping the column, a
        /// long name, and the time under the name at an accessibility size.
        @Test func mealRows() async throws {
            let entries = try [
                mealEntry("Rolled oats", servings: 1.2, calories: 187, eatenAt: "2026-06-10T05:10:00.000Z"),
                mealEntry("Greek yogurt", calories: 146, eatenAt: "2026-06-10T05:11:00.000Z"),
                mealEntry("Blueberries", calories: 57, eatenAt: nil),
                mealEntry(
                    "Wholegrain sourdough toast with almond butter and sliced banana",
                    servings: 2,
                    calories: 312,
                    eatenAt: "2026-06-10T09:45:00.000Z"
                ),
                mealEntry("Pizza margherita", calories: 1114, eatenAt: "2026-06-10T16:05:00.000Z"),
            ]
            try await snapshotBlock {
                VStack(alignment: .leading, spacing: 0) {
                    MealLedgerHeader(mealType: "breakfast", entries: entries)
                    MealLedgerRows(entries: entries)
                }
                MealLedgerRows(entries: Array(entries.prefix(3)))
                    .environment(\.dynamicTypeSize, .accessibility2)
            }
        }

        private func mealEntry(
            _ name: String,
            servings: Double = 1,
            calories: Double,
            eatenAt: String?
        ) throws -> Entry {
            var json: [String: Any] = [:]
            json["id"] = "snapshot-\(name)"
            json["mealType"] = "Breakfast"
            json["servings"] = servings
            json["foodName"] = name
            json["calories"] = calories / servings
            json["date"] = "2026-06-10"
            if let eatenAt { json["eatenAt"] = eatenAt }
            return try JSONPatch.decode(Entry.self, from: json)
        }

        @Test func pickRows() async throws {
            try await snapshotBlock {
                VStack(spacing: 0) {
                    HStack(spacing: 8) {
                        LedgerFoodRowContent(
                            name: "Greek yogurt",
                            brand: "Alpenhof",
                            calories: 146,
                            protein: 13.5,
                            carbs: 6,
                            fat: 7.5,
                            isFavorite: true
                        )
                        LedgerAddButton(accessibilityLabel: "Add") {}
                    }
                    HStack(spacing: 8) {
                        LedgerFoodRowContent(name: "Basmati rice", calories: 263, protein: 6, carbs: 58, fat: 0.5)
                        LedgerAddButton(accessibilityLabel: "Add") {}
                    }
                }
                LedgerExpandedRow {
                    LedgerFoodRowContent(name: "Chicken breast", calories: 248, protein: 51.8, carbs: 0, fat: 4.1)
                    HStack(spacing: 10) {
                        LedgerStepper(
                            value: "225 g",
                            accessibilityLabel: "Amount",
                            onDecrement: {},
                            onIncrement: {}
                        )
                        Button("Add") {}
                            .buttonStyle(.ledgerPrimaryWide)
                    }
                }
            }
        }

        @Test func figures() async throws {
            try await snapshotBlock {
                LedgerHeroNumber(
                    value: "1,640",
                    unit: "kcal",
                    progress: 0.75,
                    leadingCaption: "of 2,200",
                    trailingCaption: "560 left"
                )
                LedgerHeroNumber(value: "76.9", unit: "kg", valueColor: Ledger.ink, type: .display)
                LedgerHeroNumber(value: "16:24", unit: "h", valueColor: Ledger.ink, type: .figure)
                LedgerMacroColumns(columns: [
                    macroColumn("Protein", "118", goal: 150, tint: Ledger.protein),
                    macroColumn("Carbs", "168", goal: 240, tint: Ledger.carbs),
                    macroColumn("Fat", "54", goal: 70, tint: Ledger.fat),
                    macroColumn("Fiber", "24", goal: 30, tint: Ledger.fiber),
                ])
                LedgerSplitBar(segments: LedgerSplitBar.macros(protein: 118, carbs: 168, fat: 54))
                LedgerScaleBar(
                    value: 23.4,
                    range: 15 ... 35,
                    goodBand: 18.5 ... 25,
                    ticks: [
                        LedgerScaleBar.Tick(value: 15, label: "15"),
                        LedgerScaleBar.Tick(value: 25, label: "25"),
                        LedgerScaleBar.Tick(value: 35, label: "35"),
                    ]
                )
                LedgerBar(value: 0.42, tint: Ledger.fiber)
            }
        }

        /// Today's big number in each `todayHeroFigure` mode: calories left,
        /// calories eaten over the goal (figure and bar destructive), the budget
        /// over the goal (the figure stays in the accent) and no goal.
        @Test func todayHero() async throws {
            try await snapshotBlock {
                TodayHeroNumber(hero: .resolve(mode: "remaining", eaten: 1640, goal: 2200, activityBonus: 0))
                TodayHeroNumber(hero: .resolve(mode: "eaten", eaten: 2350, goal: 2200, activityBonus: 0))
                TodayHeroNumber(
                    hero: .resolve(mode: "budget", eaten: 2350, goal: 2200, activityBonus: 0),
                    type: .figure
                )
                TodayHeroNumber(hero: .resolve(mode: "budget", eaten: 812, goal: 0, activityBonus: 0), type: .figure)
            }
        }

        @Test func controls() async throws {
            try await snapshotBlock {
                HStack(spacing: 12) {
                    LedgerStepper(
                        value: "1.5",
                        accessibilityLabel: "Servings",
                        canDecrement: false,
                        onDecrement: {},
                        onIncrement: {}
                    )
                    LedgerSegmentedRange(
                        selection: .constant(30),
                        options: [7, 30, 90],
                        label: { "\($0)d" }
                    )
                }
                LedgerUnderlineTabs(
                    selection: .constant("all"),
                    tabs: ["recent", "favorites", "all", "recipes"]
                ) { $0.capitalized }
                HStack(spacing: 16) {
                    LedgerSwitch(isOn: true)
                    LedgerSwitch(isOn: false)
                    LedgerIconButton(systemImage: "heart", accessibilityLabel: "Favorite") {}
                    LedgerIconButton(systemImage: "ellipsis", accessibilityLabel: "More") {}
                }
                TextField("Search foods", text: .constant("Yogurt"))
                    .ledgerOutlinedField(systemImage: "magnifyingglass")
                HStack(spacing: 12) {
                    Button("Save") {}
                        .buttonStyle(.ledgerPrimary)
                    Button("Cancel") {}
                        .buttonStyle(.ledgerSecondary)
                    Button("Edit") {}
                        .buttonStyle(.ledgerTertiary)
                    Button("Close") {}
                        .buttonStyle(.ledgerQuiet)
                }
                Button("Log to Lunch") {}
                    .buttonStyle(.ledgerPrimaryWide)
                    .controlSize(.large)
                Button("Log with details") {}
                    .buttonStyle(.ledgerSecondaryWide)
                Button("Delete") {}
                    .buttonStyle(.ledgerPrimaryWide)
                    .disabled(true)
            }
        }

        @Test func bottomBar() async throws {
            try await snapshotBlock(padded: false) {
                LedgerBottomBar {
                    LedgerStepper(
                        value: "150 g",
                        accessibilityLabel: "Amount",
                        height: Ledger.Metric.largeControlHeight,
                        onDecrement: {},
                        onIncrement: {}
                    )
                    Button("Log to Lunch") {}
                        .buttonStyle(.ledgerPrimaryWide)
                        .controlSize(.large)
                }
            }
        }

        @Test func states() async throws {
            try await snapshotBlock {
                LedgerEmptyState(title: "No entries yet", message: "Log a food and it shows up here.") {
                    Button("Log food") {}
                        .buttonStyle(.ledgerSecondary)
                }
                LedgerNotice("You are offline. Changes sync once you are back online.", systemImage: "wifi.slash")
                LedgerNotice(
                    "Sign in again to keep syncing.",
                    title: "Session expired",
                    systemImage: "exclamationmark.triangle",
                    tone: .warning
                )
                LedgerNotice(
                    "The entry could not be saved.",
                    title: "Sync failed",
                    systemImage: "xmark.octagon",
                    tone: .problem
                ) {
                    Button("Retry") {}
                        .buttonStyle(.ledgerTertiary)
                }
            }
        }

        @Test func tabBar() async throws {
            try await snapshotBlock(padded: false) {
                LedgerTabBar(
                    items: [
                        LedgerTabItem(id: "home", title: "Today"),
                        LedgerTabItem(id: "foods", title: "Foods"),
                        LedgerTabItem(id: "insights", title: "Insights"),
                        LedgerTabItem(id: "settings", title: "More", badge: 2),
                    ],
                    selection: "home",
                    onTap: { _ in }
                ) {
                    LedgerTabPlusGlyph()
                }
            }
        }

        private func macroColumn(_ label: String, _ value: String, goal: Double, tint: Color) -> LedgerMacroColumn {
            LedgerMacroColumn(
                id: label,
                label: label,
                value: value,
                suffix: "/\(Int(goal))",
                progress: (Double(value) ?? 0) / goal,
                tint: tint
            )
        }

        private func snapshotBlock<Content: View>(
            padded: Bool = true,
            fileID: StaticString = #fileID,
            filePath: StaticString = #filePath,
            testName: String = #function,
            line: UInt = #line,
            column: UInt = #column,
            @ViewBuilder content: () -> Content
        ) async throws {
            try SnapshotEnvironment.require()
            L10n.currentLocale = .en
            for style in [UIUserInterfaceStyle.light, .dark] {
                let block = VStack(alignment: .leading, spacing: 22) {
                    content()
                }
                .padding(.horizontal, padded ? Ledger.Metric.screenPadding : 0)
                .padding(.vertical, padded ? 20 : 0)
                .frame(width: SnapshotRenderer.width, alignment: .leading)
                .background(Ledger.ground)
                .ledgerTheme()
                let image = try await SnapshotRenderer.block(block, style: style)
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
    }
}
