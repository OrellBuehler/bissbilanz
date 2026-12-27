import SwiftUI

/// Favourite foods and recipes as picker rows under underline tabs: a row
/// opens the full log form, the accent "+" logs one serving to the meal the
/// clock suggests, and a long press offers edit and unfavourite.
struct FavoritesView: View {
    enum Tab: Hashable {
        case foods
        case recipes
    }

    @Environment(FoodRepository.self) private var foodRepository
    @Environment(RecipeRepository.self) private var recipeRepository
    @Environment(EntryRepository.self) private var entryRepository
    /// Pushed (the dashboard's "Show all", Settings) rather than a tab root:
    /// the native bar stays then, with its back button and title.
    @Environment(\.isPresented) private var isPresented

    @State private var favoriteFoods: [Food] = []
    @State private var favoriteRecipes: [Recipe] = []
    @State private var isLoading = true
    @State private var selectedTab: Tab = .foods
    @State private var selectedFood: Food?
    @State private var editingFood: Food?
    @State private var selectedRecipe: Recipe?
    @State private var toastMessage: String?

    var body: some View {
        NavigationStack {
            VStack(alignment: .leading, spacing: 0) {
                VStack(alignment: .leading, spacing: 18) {
                    if !isPresented {
                        LedgerScreenHeader(title: L10n.favorites)
                    }
                    LedgerUnderlineTabs(selection: $selectedTab, tabs: [Tab.foods, .recipes]) { tabTitle($0) }
                }
                .padding(.horizontal, Ledger.Metric.screenPadding)
                .padding(.top, isPresented ? 12 : 8)

                Group {
                    if isLoading {
                        LoadingView()
                    } else {
                        switch selectedTab {
                        case .foods: foodsTab
                        case .recipes: recipesTab
                        }
                    }
                }
                .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .top)
            }
            .ledgerScreenBackground()
            .ledgerStatusBarBackground()
            .navigationTitle(L10n.favorites)
            .ledgerNavigationBar(isRoot: !isPresented)
            .refreshable { await loadFavorites() }
            .toast(message: $toastMessage)
            .sheet(item: $selectedFood, onDismiss: { Task { await loadFavorites() } }) { food in
                LogFoodSheet(food: food, date: DateFormatting.today, showsDetailsLink: true)
                    .ledgerSheet()
            }
            .sheet(item: $editingFood) { food in
                FoodEditSheet(food: food) { _ in
                    Task { await loadFavorites() }
                }
                .ledgerSheet()
            }
            .sheet(item: $selectedRecipe) { recipe in
                LogRecipeSheet(recipe: recipe) {
                    Task { await loadFavorites() }
                }
                .ledgerSheet()
            }
            .task { await loadFavorites() }
            #if DEBUG
                .modifier(StoreScreenshotLoggingHook())
            #endif
        }
    }

    private func tabTitle(_ tab: Tab) -> String {
        switch tab {
        case .foods: "\(L10n.foods) (\(favoriteFoods.count))"
        case .recipes: "\(L10n.recipes) (\(favoriteRecipes.count))"
        }
    }

    @ViewBuilder
    private var foodsTab: some View {
        if favoriteFoods.isEmpty {
            emptyState(L10n.markFavoritesHint)
        } else {
            List {
                ForEach(favoriteFoods) { food in
                    FavoriteRow(
                        name: food.name,
                        brand: food.brand,
                        calories: food.calories,
                        protein: food.protein,
                        carbs: food.carbs,
                        fat: food.fat,
                        imageUrl: food.imageUrl,
                        rating: food.rating,
                        onTap: { selectedFood = food },
                        onQuickLog: { Task { await quickLogFood(food) } }
                    )
                    // Same split as the food search list: tap logs,
                    // long-press names the choices.
                    .contextMenu {
                        Button {
                            Task { selectedFood = food }
                        } label: {
                            Label(L10n.logFood, systemImage: "plus.circle")
                        }
                        Button {
                            Task { editingFood = food }
                        } label: {
                            Label(L10n.editFood, systemImage: "pencil")
                        }
                        Button {
                            Task { await removeFavorite(food) }
                        } label: {
                            Label(L10n.removeFromFavorites, systemImage: "heart.slash")
                        }
                    }
                    .ledgerListRow()
                }
            }
            .ledgerList()
        }
    }

    @ViewBuilder
    private var recipesTab: some View {
        if favoriteRecipes.isEmpty {
            emptyState(L10n.markRecipeFavoritesHint)
        } else {
            List {
                ForEach(favoriteRecipes) { recipe in
                    FavoriteRow(
                        name: recipe.name,
                        brand: nil,
                        calories: recipe.caloriesPerServing ?? 0,
                        protein: recipe.proteinPerServing ?? 0,
                        carbs: recipe.carbsPerServing ?? 0,
                        fat: recipe.fatPerServing ?? 0,
                        imageUrl: recipe.imageUrl,
                        rating: recipe.rating,
                        onTap: { selectedRecipe = recipe },
                        onQuickLog: { Task { await quickLogRecipe(recipe) } }
                    )
                    .ledgerListRow()
                }
            }
            .ledgerList()
        }
    }

    /// Scrollable so pull-to-refresh still works on an empty tab.
    private func emptyState(_ message: String) -> some View {
        ScrollView {
            LedgerEmptyState(title: L10n.noFavorites, message: message)
                .padding(.horizontal, Ledger.Metric.screenPadding)
                .padding(.top, 12)
        }
    }

    private func mealForCurrentTime() -> String {
        MealTiming.mealForCurrentTime()
    }

    private func quickLogFood(_ food: Food) async {
        let meal = mealForCurrentTime()
        let entry = EntryCreate(
            foodId: food.id,
            mealType: meal,
            servings: 1,
            date: DateFormatting.today
        )
        do {
            try await entryRepository.createEntry(entry, food: food)
            UINotificationFeedbackGenerator().notificationOccurred(.success)
            toastMessage = "\(food.name) \(L10n.logged)"
        } catch {
            UINotificationFeedbackGenerator().notificationOccurred(.error)
            toastMessage = L10n.failedToLog
        }
    }

    private func removeFavorite(_ food: Food) async {
        do {
            _ = try await foodRepository.toggleFavorite(foodId: food.id, isFavorite: false)
            await loadFavorites()
        } catch {
            ErrorReporter.captureWarning("Removing favorite failed", context: ["reason": ErrorReporter.reason(for: error)])
            toastMessage = L10n.somethingWentWrong
        }
    }

    private func quickLogRecipe(_ recipe: Recipe) async {
        let meal = mealForCurrentTime()
        let entry = EntryCreate(
            recipeId: recipe.id,
            mealType: meal,
            servings: 1,
            date: DateFormatting.today
        )
        do {
            try await entryRepository.createEntry(entry, recipe: recipe)
            UINotificationFeedbackGenerator().notificationOccurred(.success)
            toastMessage = "\(recipe.name) \(L10n.logged)"
        } catch {
            UINotificationFeedbackGenerator().notificationOccurred(.error)
            toastMessage = L10n.failedToLog
        }
    }

    private func loadFavorites() async {
        favoriteFoods = foodRepository.favorites()
        favoriteRecipes = recipeRepository.favoriteRecipes()
        isLoading = favoriteFoods.isEmpty && favoriteRecipes.isEmpty
        try? await foodRepository.refreshFavorites()
        favoriteFoods = foodRepository.favorites()
        favoriteRecipes = recipeRepository.favoriteRecipes()
        isLoading = false
    }
}

/// A favourite as the two-line picker row — name over the brand and mono
/// macros, mono calories — with the accent "+" that logs one serving.
struct FavoriteRow: View {
    let name: String
    let brand: String?
    let calories: Double
    let protein: Double
    let carbs: Double
    let fat: Double
    var imageUrl: String?
    var rating: Int?
    let onTap: () -> Void
    let onQuickLog: () -> Void

    var body: some View {
        HStack(spacing: 4) {
            Button(action: onTap) {
                LedgerFoodRowContent(
                    name: name,
                    brand: brand,
                    calories: calories,
                    protein: protein,
                    carbs: carbs,
                    fat: fat,
                    imageUrl: imageUrl,
                    rating: rating
                )
                .contentShape(Rectangle())
            }
            .buttonStyle(.ledgerPress)
            .accessibilityElement(children: .ignore)
            .accessibilityLabel(accessibilityLabelText)
            .accessibilityAddTraits(.isButton)

            LedgerAddButton(accessibilityLabel: L10n.quickLogFoodAccessibility(name), action: onQuickLog)
                .padding(.trailing, -10)
        }
    }

    private var accessibilityLabelText: String {
        var parts = [name]
        if let brand, !brand.isEmpty { parts.append(brand) }
        parts.append(MacroSpokenSummary.macros(calories: calories, protein: protein, carbs: carbs, fat: fat))
        if let stars = Rating.stars(rating) { parts.append(L10n.ratingSpoken(stars)) }
        return parts.joined(separator: ", ")
    }
}

// LogRecipeSheet is defined in RecipeListView.swift
