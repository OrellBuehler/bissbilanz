import SwiftUI

/// The diary entries (and, for a food, the recipes and supplements) that use a
/// food or recipe, newest entry first. Backs the blocked-delete prompts: tapping
/// an entry opens that day with the entry highlighted so it can be removed or
/// changed, and a recipe opens the recipe. Presented as a sheet with its own
/// navigation stack, so the user returns to the prompt's screen when done.
struct WhereUsedSheet: View {
    let title: String
    let name: String
    let load: () async throws -> WhereUsed

    @Environment(\.dismiss) private var dismiss

    @State private var usage: WhereUsed?
    @State private var failed = false

    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(alignment: .leading, spacing: 26) {
                    LedgerScreenHeader(eyebrow: title, title: name) {
                        Button(L10n.close) { dismiss() }
                            .buttonStyle(.ledgerQuiet)
                    }
                    .padding(.top, 16)
                    content
                }
                .padding(.horizontal, Ledger.Metric.screenPadding)
                .padding(.bottom, 24)
            }
            .ledgerScreenBackground()
            .navigationTitle(title)
            .toolbar(.hidden, for: .navigationBar)
        }
        .task { await loadUsage() }
    }

    @ViewBuilder
    private var content: some View {
        if let usage {
            if usage.isEmpty {
                LedgerEmptyState(title: L10n.whereUsedEmpty)
            } else {
                WhereUsedLedgers(usage: usage)
            }
        } else if failed {
            LedgerEmptyState(title: L10n.whereUsedFailed)
        } else {
            LoadingView()
                .padding(.top, 40)
        }
    }

    private func loadUsage() async {
        do {
            usage = try await load()
        } catch {
            if error is CancellationError { return }
            ErrorReporter.captureWarning(
                "Where-used load failed",
                context: ["reason": ErrorReporter.reason(for: error)]
            )
            failed = true
        }
    }
}

/// Recipes, supplements and diary entries, each a ledger of rows that open
/// what they name. Label-based links throughout: see CalendarView for why a
/// value-based link into the day log is avoided.
private struct WhereUsedLedgers: View {
    let usage: WhereUsed

    var body: some View {
        VStack(alignment: .leading, spacing: Ledger.Metric.sectionGap + 4) {
            if !usage.recipes.isEmpty {
                VStack(alignment: .leading, spacing: 0) {
                    LedgerSectionHeader(L10n.whereUsedRecipesHeading(usage.recipes.count))
                    ForEach(usage.recipes) { recipe in
                        NavigationLink {
                            RecipeDetailView(recipeId: recipe.id)
                        } label: {
                            LedgerRow(
                                label: recipe.name,
                                value: recipe.isLastIngredient ? L10n.whereUsedLastIngredient : "",
                                valueType: .label
                            )
                        }
                        .buttonStyle(.ledgerPress)
                                            }
                }
            }
            if !usage.supplements.isEmpty {
                VStack(alignment: .leading, spacing: 0) {
                    LedgerSectionHeader(L10n.whereUsedSupplementsHeading(usage.supplements.count))
                    ForEach(usage.supplements) { supplement in
                        NavigationLink {
                            SupplementsView()
                        } label: {
                            LedgerRow(label: supplement.name, value: "")
                        }
                        .buttonStyle(.ledgerPress)
                                            }
                }
            }
            if usage.totalEntries > 0 {
                WhereUsedEntryLedger(usage: usage)
            }
        }
    }
}

private struct WhereUsedEntryLedger: View {
    let usage: WhereUsed

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            LedgerSectionHeader(L10n.whereUsedEntriesHeading(usage.totalEntries))
            ForEach(usage.entries) { entry in
                NavigationLink {
                    DayLogView(date: entry.date, highlightEntryId: entry.id)
                } label: {
                    WhereUsedEntryRow(entry: entry)
                }
                .buttonStyle(.ledgerPress)
                            }
            if usage.totalEntries > usage.entries.count {
                LedgerFormNote(L10n.whereUsedShowingNewest(shown: usage.entries.count, total: usage.totalEntries))
                    .padding(.top, 10)
            }
        }
    }
}

/// The day over the meal, the servings in mono on the right.
private struct WhereUsedEntryRow: View {
    let entry: WhereUsedEntry

    private var dayLabel: String {
        DateFormatting.date(from: entry.date).map { L10n.dayLabel($0) } ?? entry.date
    }

    var body: some View {
        HStack(alignment: .center, spacing: 12) {
            VStack(alignment: .leading, spacing: 2) {
                Text(dayLabel)
                    .ledgerType(.bodyDense)
                    .foregroundStyle(Ledger.ink)
                Text(L10n.mealName(entry.mealType))
                    .ledgerType(.label)
                    .foregroundStyle(Ledger.secondary)
            }
            .frame(maxWidth: .infinity, alignment: .leading)
            Text(L10n.whereUsedServings(MacroFormat.servings(entry.servings)))
                .ledgerType(.rowValue)
                .foregroundStyle(Ledger.secondary)
                .lineLimit(1)
                .fixedSize()
        }
        .padding(.vertical, 8)
        .frame(minHeight: Ledger.Metric.pickerRowHeight - 8)
        .ledgerDivider()
        .contentShape(Rectangle())
        .accessibilityElement(children: .combine)
    }
}
