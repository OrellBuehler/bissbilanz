import SwiftUI

/// Full ranking of the user's recipes against today's remaining calorie/macro
/// budget (goal minus what's already logged) — the dashboard's compact card
/// links here for the complete list. Modeled on `FavoritesView`: reads the
/// local store first, refreshes from the API on top, and recomputes after a
/// log. Laid out as a ledger: what is left today as the headline, then the
/// suggestions as two-line rows with the suggested portion.
struct RecipeSuggestionsView: View {
    @Environment(RecipeRepository.self) private var recipeRepository
    @Environment(GoalsRepository.self) private var goalsRepository
    @Environment(EntryRepository.self) private var entryRepository
    @Environment(PreferencesRepository.self) private var preferencesRepository
    /// Pushed (the dashboard's card, Settings) rather than a tab root: the
    /// native bar stays then, with its back button and title.
    @Environment(\.isPresented) private var isPresented

    @State private var recipes: [Recipe] = []
    @State private var goals: Goals?
    @State private var entries: [Entry] = []
    @State private var preferences: Preferences = .defaults
    @State private var activityCalories: Int?
    @State private var isLoading = true
    @State private var pendingLog: PendingLog?

    private struct PendingLog: Identifiable {
        let recipe: Recipe
        let servings: Double
        var id: String {
            recipe.id
        }
    }

    private var totalCalories: Double {
        entries.reduce(0) { $0 + $1.totalCalories }
    }

    private var totalProtein: Double {
        entries.reduce(0) { $0 + $1.totalProtein }
    }

    private var totalCarbs: Double {
        entries.reduce(0) { $0 + $1.totalCarbs }
    }

    private var totalFat: Double {
        entries.reduce(0) { $0 + $1.totalFat }
    }

    /// nil until goals have loaded at least once — distinguishes "no goals
    /// set" from "goals are all zero". Raised by today's activity calories
    /// when the activity goal adjustment is on, like the dashboard rings.
    private var remaining: RecipeSuggestionsRemaining? {
        guard let baseGoals = goals else { return nil }
        let goals = adjustGoalsForActivity(
            goals: baseGoals,
            activityCalories: activityCalories,
            enabled: preferences.activityGoalAdjustment,
            creditPercent: preferences.activityCreditPercent
        ).goals
        return RecipeSuggestionsRemaining(
            calories: goals.calorieGoal - totalCalories,
            protein: goals.proteinGoal - totalProtein,
            carbs: goals.carbGoal - totalCarbs,
            fat: goals.fatGoal - totalFat
        )
    }

    private var suggestions: [LocalRecipeSuggestions.Suggestion] {
        guard let remaining else { return [] }
        return LocalRecipeSuggestions.suggest(
            remaining: (
                calories: remaining.calories,
                protein: remaining.protein,
                carbs: remaining.carbs,
                fat: remaining.fat
            ),
            recipes: recipes
        )
    }

    private var recipesById: [String: Recipe] {
        Dictionary(uniqueKeysWithValues: recipes.map { ($0.id, $0) })
    }

    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(alignment: .leading, spacing: 24) {
                    if !isPresented {
                        LedgerScreenHeader(title: L10n.recipeSuggestions)
                    }
                    content
                }
                .padding(.top, isPresented ? 12 : 8)
                .padding(.horizontal, Ledger.Metric.screenPadding)
                .padding(.bottom, 24)
            }
            .ledgerScreenBackground()
            .ledgerStatusBarBackground()
            .navigationTitle(L10n.recipeSuggestions)
            .ledgerNavigationBar(isRoot: !isPresented)
            .refreshable { await load() }
            .task { await load() }
            .sheet(item: $pendingLog) { pending in
                LogRecipeSheet(
                    recipe: pending.recipe,
                    initialServings: pending.servings,
                    initialMealType: MealTiming.mealForCurrentTime()
                ) {
                    Task { await load() }
                }
                .ledgerSheet()
            }
        }
    }

    @ViewBuilder
    private var content: some View {
        if isLoading {
            LoadingView()
                .padding(.top, 40)
        } else if recipes.isEmpty {
            LedgerEmptyState(
                title: L10n.recipeSuggestionsNoRecipesTitle,
                message: L10n.recipeSuggestionsNoRecipesDescription
            ) {
                NavigationLink {
                    RecipeListView()
                } label: {
                    Text(L10n.createRecipe)
                }
                .buttonStyle(.ledgerSecondary)
            }
        } else if let remaining {
            RecipeSuggestionsRemainingBlock(remaining: remaining)
            if remaining.calories < LocalRecipeSuggestions.minRemainingCalories {
                LedgerEmptyState(
                    title: L10n.recipeSuggestionsGoalReachedTitle,
                    message: L10n.recipeSuggestionsGoalReachedDescription
                )
            } else if suggestions.isEmpty {
                LedgerEmptyState(
                    title: L10n.recipeSuggestionsNoMatchesTitle,
                    message: L10n.recipeSuggestionsNoMatchesDescription
                )
            } else {
                suggestionsLedger
            }
        } else {
            LedgerEmptyState(
                title: L10n.recipeSuggestionsNoGoalsTitle,
                message: L10n.recipeSuggestionsNoGoalsDescription
            )
        }
    }

    private var suggestionsLedger: some View {
        let byId = recipesById
        return VStack(alignment: .leading, spacing: 0) {
            LedgerSectionHeader(L10n.ledgerRecipesBestFit) {
                LedgerSectionStatus(text: "kcal")
            }
            ForEach(suggestions) { suggestion in
                if let recipe = byId[suggestion.id] {
                    Button {
                        pendingLog = PendingLog(recipe: recipe, servings: suggestion.servings)
                    } label: {
                        RecipeSuggestionRow(suggestion: suggestion, recipe: recipe)
                    }
                    .buttonStyle(.ledgerPress)
                    .accessibilityAddTraits(.isButton)
                }
            }
        }
    }

    // MARK: - Data Loading

    private func load() async {
        recipes = recipeRepository.recipes()
        goals = goalsRepository.goals()
        entries = entryRepository.entries(date: DateFormatting.today)
        preferences = preferencesRepository.preferences() ?? .defaults
        activityCalories = entryRepository.dayProperties(date: DateFormatting.today)?.activityCalories
        isLoading = recipes.isEmpty && goals == nil

        async let recipesTask: Void? = try? recipeRepository.refresh()
        async let goalsTask: Void? = try? goalsRepository.refresh()
        async let entriesTask: Void? = try? entryRepository.refresh(date: DateFormatting.today)
        _ = await (recipesTask, goalsTask, entriesTask)

        recipes = recipeRepository.recipes()
        goals = goalsRepository.goals()
        entries = entryRepository.entries(date: DateFormatting.today)
        preferences = preferencesRepository.preferences() ?? .defaults
        activityCalories = entryRepository.dayProperties(date: DateFormatting.today)?.activityCalories
        isLoading = false
    }
}

/// What is left of today's goals.
struct RecipeSuggestionsRemaining {
    let calories: Double
    let protein: Double
    let carbs: Double
    let fat: Double
}

/// "Remaining today": calories left as the headline figure, the macros left
/// as columns.
private struct RecipeSuggestionsRemainingBlock: View {
    let remaining: RecipeSuggestionsRemaining

    private func grams(_ value: Double) -> String {
        MacroFormat.nutrient(max(value, 0))
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 18) {
            VStack(alignment: .leading, spacing: 6) {
                Text(L10n.recipeSuggestionsRemainingLabel)
                    .ledgerType(.eyebrow)
                    .foregroundStyle(Ledger.secondary)
                LedgerHeroNumber(
                    value: MacroFormat.kcal(max(remaining.calories, 0)),
                    unit: L10n.ledgerKcalLeft,
                    type: .figure
                )
            }
            LedgerMacroColumns(columns: [
                LedgerMacroColumn(id: "protein", label: L10n.protein, value: grams(remaining.protein), suffix: " g"),
                LedgerMacroColumn(id: "carbs", label: L10n.carbs, value: grams(remaining.carbs), suffix: " g"),
                LedgerMacroColumn(id: "fat", label: L10n.fat, value: grams(remaining.fat), suffix: " g"),
            ], spacing: 2)
        }
    }
}

/// Name over the suggested portion and its macros; the portion's calories
/// and how well it fits on the right.
private struct RecipeSuggestionRow: View {
    let suggestion: LocalRecipeSuggestions.Suggestion
    let recipe: Recipe

    @ScaledMetric(relativeTo: .body) private var thumbnail: CGFloat = 36

    private var metaLine: String {
        let portion = "\(MacroFormat.servings(suggestion.servings))\u{00D7}"
        let macros = LedgerMacroLine.macros(
            protein: suggestion.protein,
            carbs: suggestion.carbs,
            fat: suggestion.fat
        )
        return "\(portion) \u{00B7} \(macros)"
    }

    var body: some View {
        HStack(spacing: 12) {
            if recipe.imageUrl != nil {
                FoodImageView(imageUrl: recipe.imageUrl)
                    .frame(width: thumbnail, height: thumbnail)
                    .clipShape(RoundedRectangle(cornerRadius: 8, style: .continuous))
                    .accessibilityHidden(true)
            }
            VStack(alignment: .leading, spacing: 3) {
                HStack(spacing: 6) {
                    Text(recipe.name)
                        .ledgerType(.body)
                        .foregroundStyle(Ledger.ink)
                        .lineLimit(2)
                    if recipe.isFavorite {
                        Image(systemName: "heart.fill")
                            .font(.ledger(.caption2))
                            .foregroundStyle(Ledger.tertiary)
                            .accessibilityHidden(true)
                    }
                    if let stars = Rating.stars(recipe.rating) {
                        RatingMark(stars: stars)
                    }
                }
                Text(metaLine)
                    .ledgerType(.meta)
                    .foregroundStyle(Ledger.secondary)
                    .lineLimit(1)
                    .minimumScaleFactor(0.85)
            }
            .frame(maxWidth: .infinity, alignment: .leading)
            VStack(alignment: .trailing, spacing: 3) {
                Text(MacroFormat.kcal(suggestion.calories))
                    .ledgerType(.rowValueLarge)
                    .foregroundStyle(Ledger.ink)
                Text(L10n.recipeSuggestionsFitPercent(suggestion.fit))
                    .ledgerType(.meta)
                    .foregroundStyle(Ledger.secondary)
            }
            .lineLimit(1)
            .fixedSize()
        }
        .padding(.vertical, 8)
        .frame(minHeight: Ledger.Metric.pickerRowHeight)
        .ledgerDivider()
        .contentShape(Rectangle())
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(accessibilityLabel)
    }

    private var accessibilityLabel: String {
        var parts = [recipe.name]
        if recipe.isFavorite { parts.append(L10n.favorite) }
        if let stars = Rating.stars(recipe.rating) { parts.append(L10n.ratingSpoken(stars)) }
        parts.append(MacroSpokenSummary.macros(
            calories: suggestion.calories,
            protein: suggestion.protein,
            carbs: suggestion.carbs,
            fat: suggestion.fat
        ))
        parts.append(L10n.recipeSuggestionsFitPercent(suggestion.fit))
        return parts.joined(separator: ", ")
    }
}
