@testable import Bissbilanz
import SwiftUI
import Testing
import UIKit

extension SnapshotTests {
    /// The main screens as they open on the store screenshot demo data: Local
    /// mode, no network, Wednesday 10 June 2026 at 12:30, light and dark; two
    /// of them in German. Today, food detail, Insights and Settings are shot
    /// whole in light (`light-full`, the window grown until nothing scrolls)
    /// and at phone height in dark; the others at phone height.
    @MainActor
    @Suite
    struct Screens {
        @Test func today() async throws {
            try await snapshotScreen(whole: true) { DashboardView() }
        }

        @Test func foods() async throws {
            try await snapshotScreen { NavigableTab.foods.tabRoot }
        }

        @Test func logFood() async throws {
            try await snapshotScreen { LogFoodSheetHost() }
        }

        @Test func foodDetail() async throws {
            try await snapshotScreen(whole: true) {
                NavigationStack {
                    FoodDetailView(foodId: "demo-food-yogurt")
                }
            }
        }

        @Test func insights() async throws {
            UserDefaults.standard.register(defaults: [
                StoreScreenshotSeed.launchKey: true,
                StoreScreenshotSeed.insightsTabKey: "nutrition",
            ])
            defer {
                UserDefaults.standard.register(defaults: [
                    StoreScreenshotSeed.launchKey: false,
                    StoreScreenshotSeed.insightsTabKey: "",
                ])
            }
            try await snapshotScreen(whole: true) { NavigableTab.insights.tabRoot }
        }

        @Test func settings() async throws {
            try await snapshotScreen(whole: true) { SettingsView() }
        }

        @Test func weight() async throws {
            try await snapshotScreen { NavigableTab.weight.tabRoot }
        }

        @Test func fasting() async throws {
            try await snapshotScreen { NavigableTab.fasting.tabRoot }
        }

        @Test func todayGerman() async throws {
            try await snapshotScreen(locale: .de, styles: [.light], whole: true) { DashboardView() }
        }

        @Test func settingsGerman() async throws {
            try await snapshotScreen(locale: .de, styles: [.light], whole: true) { SettingsView() }
        }

        @Test func referenceValues() async throws {
            try await snapshotScreen { ReferenceValueRowsHost() }
        }

        @Test func referenceEditor() async throws {
            try await snapshotScreen(whole: true) { ReferenceEditorHost() }
        }

        @Test func referenceEditorGerman() async throws {
            try await snapshotScreen(locale: .de, styles: [.light]) { ReferenceEditorHost() }
        }

        @Test func chatApprovals() async throws {
            try await snapshotScreen(whole: true) { ChatApprovalsHost(isAllOn: false) }
        }

        @Test func chatApprovalsGerman() async throws {
            try await snapshotScreen(locale: .de, styles: [.light], whole: true) { ChatApprovalsHost(isAllOn: true) }
        }

        @Test func mealPlan() async throws {
            try await snapshotScreen(whole: true, prepare: { $0.seedPlan() }) { NavigableTab.mealPlan.tabRoot }
        }

        @Test func mealPlanGerman() async throws {
            try await snapshotScreen(locale: .de, styles: [.light], whole: true, prepare: { $0.seedPlan() }) {
                NavigableTab.mealPlan.tabRoot
            }
        }

        @Test func mealPlanBalance() async throws {
            try await snapshotScreen(whole: true, prepare: { $0.seedPlan() }) { BalanceHost() }
        }

        @Test func mealPlanBalanceGerman() async throws {
            try await snapshotScreen(locale: .de, styles: [.light], whole: true, prepare: { $0.seedPlan() }) {
                BalanceHost()
            }
        }

        @Test func fillGaps() async throws {
            try await snapshotScreen(prepare: { $0.seedPlan() }) { FillGapsSheet(weekStart: "2026-06-08") }
        }

        @Test func fillGapsGerman() async throws {
            try await snapshotScreen(locale: .de, styles: [.light], prepare: { $0.seedPlan() }) {
                FillGapsSheet(weekStart: "2026-06-08")
            }
        }

        @Test func shoppingList() async throws {
            try await snapshotScreen(prepare: { $0.seedPlan() }) { NavigableTab.shopping.tabRoot }
        }

        @Test func shoppingListGerman() async throws {
            try await snapshotScreen(locale: .de, styles: [.light], prepare: { $0.seedPlan() }) {
                NavigableTab.shopping.tabRoot
            }
        }

        /// A fresh seeded app per image, so nothing one render changed carries
        /// over into the next.
        @Test func ratings() async throws {
            try await snapshotScreen(whole: true) { RatingsHost() }
        }

        @Test func ratingsGerman() async throws {
            try await snapshotScreen(locale: .de, styles: [.light], whole: true) { RatingsHost() }
        }

        private func snapshotScreen<Content: View>(
            locale: AppLocale = .en,
            styles: [UIUserInterfaceStyle] = [.light, .dark],
            whole: Bool = false,
            fileID: StaticString = #fileID,
            filePath: StaticString = #filePath,
            testName: String = #function,
            line: UInt = #line,
            column: UInt = #column,
            prepare: (SnapshotApp) -> Void = { _ in },
            @ViewBuilder content: () -> Content
        ) async throws {
            try SnapshotEnvironment.require()
            defer { L10n.currentLocale = .en }
            for style in styles {
                let app = try SnapshotApp(locale: locale)
                prepare(app)
                let isWhole = whole && style == .light
                let image = try await SnapshotRenderer.screen(app.host(content()), style: style, whole: isWhole)
                assertImageSnapshot(
                    image,
                    named: isWhole ? "\(style.snapshotName)-full" : style.snapshotName,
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

private struct BalanceHost: View {
    var body: some View {
        NavigationStack {
            MealPlanBalanceView(weekStart: "2026-06-08")
        }
    }
}

/// Log food as the tab bar's "+" opens it: a sheet over the screen, on the
/// meal the clock suggests (Lunch at 12:30).
private struct LogFoodSheetHost: View {
    @State private var isPresented = true

    var body: some View {
        Ledger.ground
            .ignoresSafeArea()
            .sheet(isPresented: $isPresented) {
                NavigationStack {
                    FoodSearchView(date: DateFormatting.today)
                }
                .ledgerSheet()
            }
    }
}

/// Everything a rating looks like: Today's question before and after an answer,
/// the section on a food's page, and a group of the Rated tab.
private struct RatingsHost: View {
    private let question = RatingQuestion(
        itemId: "demo-food-yogurt", isRecipe: false, name: "Thai red curry", brand: "every", mealType: "Lunch"
    )

    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(alignment: .leading, spacing: 26) {
                    RatingPromptCard(question: question, stars: nil, onRate: { _ in }, onDismiss: {})
                    RatingPromptCard(question: question, stars: 4, onRate: { _ in }, onDismiss: {})
                    RatingSection(rating: nil, note: nil) { _ in }
                    RatingSection(rating: 5, note: "Crispy skin, order again") { _ in }
                    VStack(spacing: 0) {
                        LedgerSectionHeader(L10n.ratingStars(4)) {
                            HStack(spacing: 10) {
                                RatingStars(stars: 4)
                                LedgerSectionTotal("2")
                            }
                        }
                        LedgerFoodRowContent(
                            name: "Greek yogurt", brand: "Alpenhof", calories: 146, protein: 14, carbs: 6, fat: 8,
                            isFavorite: true, rating: 4
                        )
                        LedgerFoodRowContent(
                            name: "Thai red curry", brand: "every", calories: 520, protein: 24, carbs: 62, fat: 18,
                            note: "A little salty with the sauce"
                        )
                    }
                }
                .padding(.horizontal, Ledger.Metric.screenPadding)
                .padding(.vertical, 20)
            }
            .ledgerScreenBackground()
        }
    }
}

private struct ReferenceValueRowsHost: View {
    @State private var swiss = ReferenceValueRowsHost.preferences(set: "ch", custom: nil)
    @State private var custom = ReferenceValueRowsHost.preferences(
        set: "custom",
        custom: ["sodium": 1500, "vitaminD": 20, "iron": 0]
    )

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: SettingsMetric.groupGap) {
                LedgerFormSection(L10n.ledgerSettingsProfile, endsOnRow: true) {
                    SettingsNutrientReferenceRows(preferences: $swiss)
                }
                LedgerFormSection(L10n.ledgerSettingsProfile, endsOnRow: true) {
                    SettingsNutrientReferenceRows(preferences: $custom)
                }
            }
            .padding(.horizontal, Ledger.Metric.screenPadding)
            .padding(.top, 8)
        }
        .ledgerScreenBackground()
    }

    nonisolated static func preferences(set: String, custom: [String: Double]?) -> Preferences {
        var preferences = Preferences.defaults
        preferences.nutrientReferenceSet = set
        preferences.customNutrientReferences = custom
        return preferences
    }
}

/// The chat's approvals under their settings row: one kind on, or everything.
private struct ChatApprovalsHost: View {
    @State private var preferences: Preferences

    init(isAllOn: Bool) {
        var preferences = Preferences.defaults
        preferences.chatAutoApproveAll = isAllOn
        preferences.chatAutoApproveDiaryDeletes = true
        _preferences = State(initialValue: preferences)
    }

    var body: some View {
        VStack(spacing: 0) {
            LedgerFormSection(L10n.settingsSectionIntegrations, endsOnRow: true) {
                SettingsChatApprovalsRow(preferences: $preferences)
            }
            .padding(.horizontal, Ledger.Metric.screenPadding)
            .padding(.top, 8)
            ChatApprovalsSheet(preferences: $preferences)
        }
        .ledgerScreenBackground()
    }
}

private struct ReferenceEditorHost: View {
    @State private var preferences = ReferenceValueRowsHost.preferences(set: "custom", custom: ["sodium": 1500])

    var body: some View {
        NutrientReferenceEditor(
            preferences: $preferences,
            draft: NutrientReferenceDraft(
                texts: ["vitaminC": "120", "vitaminD": "2000", "sodium": "1500", "copper": "0.5"]
            )
        )
    }
}
