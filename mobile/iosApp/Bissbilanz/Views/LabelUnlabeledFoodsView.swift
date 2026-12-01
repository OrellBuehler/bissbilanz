import SwiftUI

/// Start, watch and stop the bulk labelling sweep. Pushed from `SettingsView`'s
/// "Food labels" section. The sweep itself belongs to
/// `FoodLabelSweepController`, so it keeps running when this screen is left.
/// Drawn with the same status ledger as Enhance Foods.
struct LabelUnlabeledFoodsView: View {
    @Environment(FoodLabelSweepController.self) private var controller
    @Environment(FoodRepository.self) private var foodRepository
    @Environment(RecipeRepository.self) private var recipeRepository

    private var unlabeledTotal: Int {
        foodRepository.unlabeledLocalFoods().count + recipeRepository.unlabeledLocalRecipes().count
    }

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 24) {
                // The title sits in the content: in German it wraps to two
                // lines, which the inline navigation bar would truncate.
                VStack(alignment: .leading, spacing: 8) {
                    LedgerTitle(L10n.labelUnlabeledFoods)
                    // What's actually happening: TestFlight feedback was that a
                    // bare progress bar left it unclear what the sweep does or
                    // where the data goes, so this stays visible for the whole
                    // run, not just while idle.
                    Text(L10n.labelSweepExplanation(provider: FoodLabelProviderSettings.selected))
                        .ledgerType(.bodyDense)
                        .foregroundStyle(Ledger.secondary)
                        .fixedSize(horizontal: false, vertical: true)
                }

                if controller.isRunning {
                    LabelSweepRunningSection(progress: controller.progress)
                    EnhanceStopButton(isDisabled: false) {
                        controller.stop()
                    }
                } else {
                    LabelSweepIdleSection(progress: controller.progress)
                    EnhanceStartButton(systemImage: "sparkles", isDisabled: unlabeledTotal == 0) {
                        controller.start()
                    }
                }
            }
            .padding(.horizontal, Ledger.Metric.screenPadding)
            .padding(.top, 12)
            .padding(.bottom, 24)
        }
        .ledgerScreenBackground()
        .navigationTitle("")
        .navigationBarTitleDisplayMode(.inline)
    }
}

private struct LabelSweepRunningSection: View {
    let progress: FoodLabelSweepProgress

    var body: some View {
        EnhanceRunningSection(
            title: L10n.foodLabelSweepProgress(progress.done, progress.total),
            detail: progress.currentItemName,
            fraction: EnhanceFoodsView.fraction(progress.done, of: progress.total),
            note: L10n.enhanceFoodsDeviceNote
        )
    }
}

private struct LabelSweepIdleSection: View {
    @Environment(FoodRepository.self) private var foodRepository
    @Environment(RecipeRepository.self) private var recipeRepository

    let progress: FoodLabelSweepProgress

    var body: some View {
        EnhanceIdleSection(
            candidates: L10n.unlabeledCount(
                foods: foodRepository.unlabeledLocalFoods().count,
                recipes: recipeRepository.unlabeledLocalRecipes().count
            ),
            summary: L10n.foodLabelSweepResult(progress),
            summaryTint: progress.state == .completed ? Ledger.positive : Ledger.secondary,
            summaryImage: progress.state == .completed ? "checkmark.circle" : "stop.circle"
        )
    }
}
