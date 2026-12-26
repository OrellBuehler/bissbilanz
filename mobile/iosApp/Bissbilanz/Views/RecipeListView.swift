import SwiftData
import SwiftUI

enum RecipeSort: String, CaseIterable, Identifiable {
    case name
    case recentlyUpdated
    case caloriesPerServing
    case rating

    var id: String { rawValue }

    var label: String {
        switch self {
        case .name: L10n.name
        case .recentlyUpdated: L10n.sortRecentlyUpdated
        case .caloriesPerServing: L10n.sortCaloriesPerServing
        case .rating: L10n.ratingTitle
        }
    }
}

/// The recipes tab: a screen header with sort and create, the outlined search
/// field, then the recipes as two-line ledger rows (name over the per-serving
/// macros, calories per serving on the right). A tap opens the recipe; swipe
/// left to duplicate or delete, right to log.
struct RecipeListView: View {
    @Environment(RecipeRepository.self) private var recipeRepository
    /// Pushed (from Settings) rather than a tab root: the native bar stays
    /// then, with its back button, title and the actions.
    @Environment(\.isPresented) private var isPresented

    @State private var recipes: [Recipe] = []
    @State private var isLoading = true
    @State private var error: Error?
    @State private var searchQuery = ""
    @State private var sortBy: RecipeSort = .name
    @State private var showCreateSheet = false
    @State private var loggingRecipe: Recipe?
    @State private var duplicatedRecipe: Recipe?
    @State private var errorMessage: String?
    @State private var deleteConflict: (recipe: Recipe, conflict: DeleteConflict)?
    @State private var usageRecipe: Recipe?
    /// The recipe pushed onto the stack. The destination is declared once on
    /// the screen, outside the loading/empty/list branches, so a reload while a
    /// recipe is open never leaves the stack without a way to resolve it.
    @State private var openedRecipeId: String?

    private var filteredRecipes: [Recipe] {
        let matching = recipes.filter { RecipeSearch.matches($0, query: searchQuery) }
        switch sortBy {
        case .name:
            return matching.sorted { $0.name.localizedCaseInsensitiveCompare($1.name) == .orderedAscending }
        case .recentlyUpdated:
            return matching.sorted { ($0.updatedAt ?? $0.createdAt ?? "") > ($1.updatedAt ?? $1.createdAt ?? "") }
        case .caloriesPerServing:
            return matching.sorted { ($0.caloriesPerServing ?? 0) < ($1.caloriesPerServing ?? 0) }
        case .rating:
            return matching.sorted { lhs, rhs in
                let (left, right) = (Rating.stars(lhs.rating) ?? 0, Rating.stars(rhs.rating) ?? 0)
                if left != right { return left > right }
                return lhs.name.localizedCaseInsensitiveCompare(rhs.name) == .orderedAscending
            }
        }
    }

    var body: some View {
        NavigationStack {
            VStack(alignment: .leading, spacing: 0) {
                RecipeListHeader(query: $searchQuery, sortBy: $sortBy, showsTitle: !isPresented) {
                    showCreateSheet = true
                }
                .padding(.horizontal, Ledger.Metric.screenPadding)
                .padding(.top, isPresented ? 12 : 8)
                .padding(.bottom, 4)

                content
                    .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .top)
                    .scrollDismissesKeyboard(.immediately)
            }
            .ledgerScreenBackground()
            .ledgerStatusBarBackground()
            .navigationTitle(L10n.recipes)
            .ledgerNavigationBar(isRoot: !isPresented)
            .ledgerToolbarActions {
                if isPresented {
                    RecipeListActions(sortBy: $sortBy) { showCreateSheet = true }
                }
            }
            .navigationDestination(item: $openedRecipeId) { recipeId in
                RecipeDetailView(recipeId: recipeId)
            }
            .sheet(isPresented: $showCreateSheet) {
                RecipeEditSheet { _ in
                    Task { await loadRecipes() }
                }
                .ledgerSheet()
            }
            .sheet(item: $loggingRecipe) { recipe in
                LogRecipeSheet(recipe: recipe) {
                    loggingRecipe = nil
                }
                .ledgerSheet()
            }
            .sheet(item: $duplicatedRecipe) { copy in
                RecipeEditSheet(recipe: copy) { _ in
                    Task { await loadRecipes() }
                }
                .ledgerSheet()
            }
            .task { await loadRecipes() }
            .alert(
                L10n.error,
                isPresented: .init(get: { errorMessage != nil }, set: { if !$0 { errorMessage = nil } })
            ) {
                Button(L10n.ok, role: .cancel) {}
            } message: {
                if let errorMessage { Text(errorMessage) }
            }
            .alert(
                L10n.recipeDeleteBlockedTitle,
                isPresented: .init(get: { deleteConflict != nil }, set: { if !$0 { deleteConflict = nil } })
            ) {
                Button(L10n.whereItsLogged) {
                    usageRecipe = deleteConflict?.recipe
                    deleteConflict = nil
                }
                Button(L10n.ok, role: .cancel) { deleteConflict = nil }
            } message: {
                if let deleteConflict {
                    Text(L10n.recipeDeleteBlockedMessage(deleteConflict.conflict.entryCount))
                }
            }
            .sheet(item: $usageRecipe) { recipe in
                WhereUsedSheet(title: L10n.whereItsLogged, name: recipe.name) {
                    try await recipeRepository.whereUsed(id: recipe.id)
                }
                .ledgerSheet()
            }
        }
    }

    @ViewBuilder
    private var content: some View {
        if isLoading {
            LoadingView()
        } else if let error {
            ErrorView(error: error) { Task { await loadRecipes() } }
        } else if recipes.isEmpty {
            LedgerEmptyState(
                title: L10n.recipeSuggestionsNoRecipesTitle,
                message: L10n.recipeSuggestionsNoRecipesDescription
            ) {
                Button(L10n.createRecipe) { showCreateSheet = true }
                    .buttonStyle(.ledgerSecondary)
            }
            .padding(.horizontal, Ledger.Metric.screenPadding)
            .padding(.top, 12)
        } else if filteredRecipes.isEmpty {
            LedgerEmptyState(title: L10n.noResults, message: "\(L10n.noResults): \"\(searchQuery)\"")
                .padding(.horizontal, Ledger.Metric.screenPadding)
                .padding(.top, 12)
        } else {
            recipeList
        }
    }

    private var recipeList: some View {
        let visible = filteredRecipes
        return List {
            LedgerSectionHeader(L10n.ledgerRecipesCount(visible.count)) {
                LedgerSectionStatus(text: L10n.ledgerRecipesKcalPerServing)
            }
            .ledgerBlockRow(top: 14)
            ForEach(visible) { recipe in
                recipeRow(recipe)
            }
        }
        .ledgerList()
        .refreshable { await loadRecipes() }
    }

    /// The picker row of every food and recipe list: a tap opens the recipe,
    /// the accent "+" opens the log form for it.
    private func recipeRow(_ recipe: Recipe) -> some View {
        HStack(spacing: 4) {
            Button {
                openedRecipeId = recipe.id
            } label: {
                RecipeListRow(recipe: recipe)
            }
            .buttonStyle(.ledgerPress)
            .accessibilityElement(children: .ignore)
            .accessibilityLabel(recipeAccessibilityLabel(recipe))
            .accessibilityAddTraits(.isButton)
            LedgerAddButton(accessibilityLabel: "\(L10n.log) \(recipe.name)") {
                loggingRecipe = recipe
            }
            .padding(.trailing, -10)
        }
        .swipeActions(edge: .trailing, allowsFullSwipe: false) {
            Button(role: .destructive) {
                Task { await deleteRecipe(recipe) }
            } label: {
                Label(L10n.delete, systemImage: "trash")
            }
            .tint(LedgerSwipe.destructive)
            Button {
                Task { await duplicateRecipe(recipe) }
            } label: {
                Label(L10n.duplicateRecipe, systemImage: "doc.on.doc")
            }
            .tint(LedgerSwipe.neutral)
        }
        .swipeActions(edge: .leading) {
            Button {
                loggingRecipe = recipe
            } label: {
                Label(L10n.log, systemImage: "plus")
            }
            .tint(LedgerSwipe.accent)
        }
        .ledgerListRow()
    }

    private func recipeAccessibilityLabel(_ recipe: Recipe) -> String {
        var parts = [recipe.name]
        if recipe.isFavorite { parts.append(L10n.favorite) }
        if let stars = Rating.stars(recipe.rating) { parts.append(L10n.ratingSpoken(stars)) }
        if let cal = recipe.caloriesPerServing {
            parts.append(L10n.caloriesAmount(Int(cal)) + "/\(L10n.servings.lowercased())")
        }
        parts.append(L10n.ledgerRecipesServings(recipe.totalServings))
        return parts.joined(separator: ", ")
    }

    private func deleteRecipe(_ recipe: Recipe) async {
        do {
            switch try await recipeRepository.deleteRecipeChecked(id: recipe.id) {
            case .deleted:
                break
            case let .blocked(conflict):
                deleteConflict = (recipe, conflict)
            }
        } catch {
            errorMessage = error.localizedDescription
        }
        recipes = recipeRepository.recipes()
    }

    /// Copies the recipe under a new name and opens the copy in the editor —
    /// see `RecipeRepository.duplicateRecipe` for why the image is never copied.
    private func duplicateRecipe(_ recipe: Recipe) async {
        do {
            duplicatedRecipe = try await recipeRepository.duplicateRecipe(
                id: recipe.id,
                name: L10n.recipeCopyName(recipe.name)
            )
        } catch {
            ErrorReporter.captureWarning("Recipe duplicate failed", context: ["reason": ErrorReporter.reason(for: error)])
            errorMessage = L10n.duplicateRecipeFailed
        }
    }

    private func loadRecipes() async {
        recipes = recipeRepository.recipes()
        isLoading = recipes.isEmpty
        error = nil
        do {
            try await recipeRepository.refresh()
            recipes = recipeRepository.recipes()
        } catch {
            if recipes.isEmpty { self.error = error }
        }
        isLoading = false
    }
}

/// "Recipes" with sort and create on the right, and the search field below.
private struct RecipeListHeader: View {
    @Binding var query: String
    @Binding var sortBy: RecipeSort
    /// Off when the list is pushed and the navigation bar carries the title
    /// and the actions.
    var showsTitle = true
    let onCreate: () -> Void

    var body: some View {
        VStack(alignment: .leading, spacing: 18) {
            if showsTitle {
                LedgerScreenHeader(title: L10n.recipes) {
                    RecipeListActions(sortBy: $sortBy, onCreate: onCreate)
                }
            }
            RecipeSearchField(query: $query, prompt: L10n.ledgerRecipesSearch)
        }
    }
}

/// Sort and create, in the header or (pushed) in the navigation bar.
private struct RecipeListActions: View {
    @Binding var sortBy: RecipeSort
    let onCreate: () -> Void

    var body: some View {
        Menu {
            Picker(L10n.sortBy, selection: $sortBy) {
                ForEach(RecipeSort.allCases) { sort in
                    Text(sort.label).tag(sort)
                }
            }
        } label: {
            LedgerIconGlyph(systemImage: "arrow.up.arrow.down")
        }
        .buttonStyle(.ledgerPress)
        .accessibilityLabel(L10n.sortBy)
        .accessibilityValue(sortBy.label)

        LedgerIconButton(systemImage: "plus", accessibilityLabel: L10n.createRecipe, tint: Ledger.accent, action: onCreate)
    }
}

/// The outlined search field with a clear button once something is typed.
struct RecipeSearchField: View {
    @Binding var query: String
    let prompt: String

    var body: some View {
        LedgerFieldChrome(systemImage: "magnifyingglass") {
            HStack(spacing: 6) {
                TextField(prompt, text: $query)
                    .textInputAutocapitalization(.never)
                    .autocorrectionDisabled()
                    .submitLabel(.search)
                if !query.isEmpty {
                    Button {
                        query = ""
                    } label: {
                        Image(systemName: "xmark.circle.fill")
                            .foregroundStyle(Ledger.tertiary)
                            .frame(minWidth: 32, minHeight: 32)
                            .contentShape(Rectangle())
                    }
                    .buttonStyle(.ledgerPress)
                    .accessibilityLabel(L10n.ledgerClearSearch)
                }
            }
        }
    }
}

/// A recipe as the two-line picker row: name over its per-serving macros,
/// calories per serving on the right.
struct RecipeListRow: View {
    let recipe: Recipe

    var body: some View {
        LedgerFoodRowContent(
            name: recipe.name,
            calories: recipe.caloriesPerServing ?? 0,
            protein: recipe.proteinPerServing ?? 0,
            carbs: recipe.carbsPerServing ?? 0,
            fat: recipe.fatPerServing ?? 0,
            imageUrl: recipe.imageUrl,
            isFavorite: recipe.isFavorite,
            rating: recipe.rating
        )
        .contentShape(Rectangle())
    }
}

// MARK: - Log Recipe Sheet

/// Logs a recipe with every detail: the amount (servings, or grams when the
/// recipe has a cooked weight), meal, day, time and a note. The calorie figure
/// and macros at the top follow the amount; "Log to <meal>" sits in the
/// bottom bar.
struct LogRecipeSheet: View {
    @Environment(EntryRepository.self) private var entryRepository
    @Environment(\.dismiss) private var dismiss
    @Environment(\.modelContext) private var modelContext

    let recipe: Recipe
    let onLogged: () -> Void

    @State private var servings: Double
    @State private var gramsText: String
    @State private var logByWeight = false
    @State private var mealType: String
    @State private var date: Date
    @State private var eatenTime = Date()
    @State private var notes = ""
    @State private var mealTypes = WidgetSnapshotWriter.standardMealTypes
    @State private var isSaving = false
    @State private var errorMessage: String?

    /// Grams per serving implied by the recipe's cooked weight, if any — offers
    /// "log by grams" as an alternative to servings.
    private var gramsPerServing: Double? { recipe.cookedWeightServingSize }

    /// `initialServings`/`initialMealType` let a suggestion (recipe suggestions
    /// screen/card) prefill the form with its scaled portion and meal. Without
    /// one the meal comes from the clock, exactly as in `LogFoodForm`. `date`
    /// is the day being viewed; it defaults to today.
    init(
        recipe: Recipe,
        date: String? = nil,
        initialServings: Double? = nil,
        initialMealType: String? = nil,
        onLogged: @escaping () -> Void
    ) {
        self.recipe = recipe
        self.onLogged = onLogged
        let servingsValue = initialServings ?? 1
        _servings = State(initialValue: servingsValue)
        _gramsText = State(
            initialValue: recipe.cookedWeightServingSize.map { MacroFormat.servings($0 * servingsValue) } ?? ""
        )
        _mealType = State(initialValue: initialMealType ?? MealTiming.mealForCurrentTime())
        _date = State(initialValue: date.flatMap { DateFormatting.date(from: $0) } ?? Date())
    }

    private func loadMealTypes() {
        var types = WidgetSnapshotWriter.mealTypes(context: modelContext)
        if !types.contains(mealType) {
            types.append(mealType)
        }
        mealTypes = types
    }

    /// Servings to log, resolved from whichever field is active.
    private var resolvedServings: Double {
        Self.servingsToLog(
            logByWeight: logByWeight,
            servings: servings,
            gramsText: gramsText,
            gramsPerServing: gramsPerServing
        )
    }

    /// The recipe entry's amount is always a count of recipe servings: the
    /// servings control as-is, or grams eaten divided by the grams one serving
    /// weighs when logging by weight.
    nonisolated static func servingsToLog(
        logByWeight: Bool,
        servings: Double,
        gramsText: String,
        gramsPerServing: Double?
    ) -> Double {
        guard logByWeight, let gramsPerServing, gramsPerServing > 0 else {
            return servings
        }
        return (Double.parseUserInput(gramsText) ?? 0) / gramsPerServing
    }

    /// What the headline's caption says the figure is for.
    private var amountCaption: String {
        if logByWeight, gramsPerServing != nil {
            return "\(MacroFormat.nutrient(Double.parseUserInput(gramsText) ?? 0)) g"
        }
        return L10n.ledgerRecipesServings(servings)
    }

    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(alignment: .leading, spacing: 26) {
                    LedgerScreenHeader(eyebrow: L10n.logRecipe, title: recipe.name) {
                        Button(L10n.close) { dismiss() }
                            .buttonStyle(.ledgerQuiet)
                    }
                    .padding(.top, 16)
                    LogRecipeHeadline(recipe: recipe, servings: resolvedServings, caption: amountCaption)
                    LogRecipeAmountGroup(
                        hasWeight: gramsPerServing != nil,
                        logByWeight: $logByWeight,
                        servings: $servings,
                        gramsText: $gramsText
                    )
                    LogRecipeWhenGroup(mealType: $mealType, mealTypes: mealTypes, date: $date, eatenTime: $eatenTime)
                    LogRecipeNotesGroup(notes: $notes)
                }
                .padding(.horizontal, Ledger.Metric.screenPadding)
                .padding(.bottom, 24)
            }
            .keyboardDismissable()
            .ledgerScreenBackground()
            .safeAreaInset(edge: .bottom) {
                LedgerBottomBar {
                    Button(L10n.ledgerLogToMeal(L10n.mealName(mealType))) {
                        Task { await logRecipe() }
                    }
                    .buttonStyle(.ledgerPrimaryWide)
                    .controlSize(.large)
                    .disabled(isSaving)
                }
            }
            .navigationTitle(L10n.log)
            .toolbar(.hidden, for: .navigationBar)
            .task { loadMealTypes() }
            .alert(
                L10n.error,
                isPresented: .init(get: { errorMessage != nil }, set: { if !$0 { errorMessage = nil } })
            ) {
                Button(L10n.ok, role: .cancel) {}
            } message: {
                if let errorMessage { Text(errorMessage) }
            }
        }
    }

    private func logRecipe() async {
        isSaving = true
        let trimmedNotes = notes.trimmingCharacters(in: .whitespacesAndNewlines)
        let entry = EntryCreate(
            recipeId: recipe.id,
            mealType: mealType,
            servings: resolvedServings,
            date: date.isoDateString,
            notes: trimmedNotes.isEmpty ? nil : trimmedNotes,
            eatenAt: DateFormatting.eatenAtString(time: eatenTime, on: date)
        )
        do {
            try await entryRepository.createEntry(entry, recipe: recipe)
            onLogged()
            dismiss()
        } catch {
            errorMessage = error.localizedDescription
        }
        isSaving = false
    }
}
