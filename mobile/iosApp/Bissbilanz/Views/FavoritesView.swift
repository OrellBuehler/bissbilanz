import SwiftUI

struct FavoritesView: View {
    @Environment(FoodRepository.self) private var foodRepository
    @Environment(RecipeRepository.self) private var recipeRepository
    @Environment(EntryRepository.self) private var entryRepository

    @State private var favoriteFoods: [Food] = []
    @State private var favoriteRecipes: [Recipe] = []
    @State private var isLoading = true
    @State private var selectedTab = 0
    @State private var selectedFood: Food?
    @State private var editingFood: Food?
    @State private var selectedRecipe: Recipe?
    @State private var toastMessage: String?

    private let columns = [
        GridItem(.flexible(), spacing: 12),
        GridItem(.flexible(), spacing: 12),
    ]

    var body: some View {
        NavigationStack {
            VStack(spacing: 0) {
                Picker("", selection: $selectedTab) {
                    Text("\(L10n.foods) (\(favoriteFoods.count))").tag(0)
                    Text("\(L10n.recipes) (\(favoriteRecipes.count))").tag(1)
                }
                .pickerStyle(.segmented)
                .padding(.horizontal)
                .padding(.top, 8)

                if isLoading {
                    LoadingView()
                } else {
                    switch selectedTab {
                    case 0:
                        foodsTab
                    case 1:
                        recipesTab
                    default:
                        EmptyView()
                    }
                }
            }
            .navigationTitle(L10n.favorites)
            .refreshable { await loadFavorites() }
            .toast(message: $toastMessage)
            .sheet(item: $selectedFood) { food in
                LogFoodSheet(food: food, date: DateFormatting.today, showsDetailsLink: true)
            }
            .sheet(item: $editingFood) { food in
                FoodEditSheet(food: food) { _ in
                    Task { await loadFavorites() }
                }
            }
            .sheet(item: $selectedRecipe) { recipe in
                LogRecipeSheet(recipe: recipe) {
                    Task { await loadFavorites() }
                }
            }
            .task { await loadFavorites() }
        }
    }

    private var foodsTab: some View {
        Group {
            if favoriteFoods.isEmpty {
                ContentUnavailableView(
                    L10n.noFavorites,
                    systemImage: "star",
                    description: Text(L10n.markFavoritesHint)
                )
            } else {
                ScrollView {
                    LazyVGrid(columns: columns, spacing: 12) {
                        ForEach(favoriteFoods) { food in
                            FavoriteCard(
                                name: food.name,
                                brand: food.brand,
                                calories: Int(food.calories),
                                protein: Int(food.protein),
                                imageUrl: food.imageUrl,
                                onTap: {
                                    selectedFood = food
                                },
                                onQuickLog: {
                                    Task { await quickLogFood(food) }
                                }
                            )
                            // Same split as the food search list: tap logs,
                            // long-press names the choices.
                            .contextMenu {
                                Button {
                                    selectedFood = food
                                } label: {
                                    Label(L10n.logFood, systemImage: "plus.circle")
                                }
                                Button {
                                    editingFood = food
                                } label: {
                                    Label(L10n.editFood, systemImage: "pencil")
                                }
                                Button {
                                    Task { await removeFavorite(food) }
                                } label: {
                                    Label(L10n.removeFromFavorites, systemImage: "star.slash")
                                }
                            }
                        }
                    }
                    .padding()
                }
                .brandScreen()
            }
        }
    }

    private var recipesTab: some View {
        Group {
            if favoriteRecipes.isEmpty {
                ContentUnavailableView(
                    L10n.noFavorites,
                    systemImage: "star",
                    description: Text(L10n.markRecipeFavoritesHint)
                )
            } else {
                ScrollView {
                    LazyVGrid(columns: columns, spacing: 12) {
                        ForEach(favoriteRecipes) { recipe in
                            FavoriteCard(
                                name: recipe.name,
                                brand: nil,
                                calories: recipe.caloriesPerServing.map { Int($0) } ?? 0,
                                protein: recipe.proteinPerServing.map { Int($0) } ?? 0,
                                imageUrl: recipe.imageUrl,
                                onTap: {
                                    selectedRecipe = recipe
                                },
                                onQuickLog: {
                                    Task { await quickLogRecipe(recipe) }
                                }
                            )
                        }
                    }
                    .padding()
                }
                .brandScreen()
            }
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

struct FavoriteCard: View {
    let name: String
    let brand: String?
    let calories: Int
    let protein: Int
    var imageUrl: String?
    let onTap: () -> Void
    var onQuickLog: (() -> Void)?

    @Environment(\.colorScheme) private var colorScheme
    @Environment(\.colorSchemeContrast) private var colorSchemeContrast

    private func accessibleColor(_ macro: AccessibleMacroColor.Macro) -> Color {
        AccessibleMacroColor.color(macro, colorScheme: colorScheme, contrast: colorSchemeContrast)
    }

    private var accessibilityLabelText: String {
        var parts = [name]
        if let brand { parts.append(brand) }
        parts.append(L10n.caloriesAmount(calories))
        parts.append(MacroSpokenSummary.gramsPart(L10n.protein, Double(protein)))
        return parts.joined(separator: ", ")
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 6) {
            Button(action: onTap) {
                VStack(alignment: .leading, spacing: 6) {
                    if imageUrl != nil {
                        FoodImageView(imageUrl: imageUrl)
                            .frame(height: 56)
                            .frame(maxWidth: .infinity)
                            .clipShape(RoundedRectangle(cornerRadius: 8))
                            .accessibilityHidden(true)
                    }

                    Text(name)
                        .font(.ledger(.subheadline))
                        .fontWeight(.medium)
                        .lineLimit(2)
                        .multilineTextAlignment(.leading)
                        .foregroundStyle(.primary)

                    if let brand {
                        Text(brand)
                            .font(.ledger(.caption2))
                            .foregroundStyle(.tertiary)
                            .lineLimit(1)
                    }

                    Spacer(minLength: 0)

                    HStack {
                        Text("\(calories) cal")
                            .font(.ledger(.caption))
                            .fontWeight(.medium)
                            .foregroundStyle(accessibleColor(.calories))
                        Spacer()
                        Text("P\(protein)")
                            .font(.ledger(.caption2))
                            .foregroundStyle(accessibleColor(.protein))
                    }
                }
            }
            .buttonStyle(.plain)
            .accessibilityElement(children: .ignore)
            .accessibilityLabel(accessibilityLabelText)

            if let onQuickLog {
                Button(action: onQuickLog) {
                    HStack(spacing: 4) {
                        Image(systemName: "plus")
                            .font(.ledger(.caption2))
                        Text(L10n.quickLog)
                            .font(.ledger(.caption2))
                    }
                    .frame(maxWidth: .infinity)
                    .padding(.vertical, 6)
                    .background(Color.accentColor.opacity(0.12))
                    .foregroundStyle(Color.accentColor)
                    .clipShape(RoundedRectangle(cornerRadius: 8))
                }
                .buttonStyle(.plain)
                .accessibilityLabel(L10n.quickLogFoodAccessibility(name))
            }
        }
        .frame(maxWidth: .infinity, minHeight: 66, alignment: .topLeading)
        .card(padding: Brand.Spacing.compact)
    }
}

// LogRecipeSheet is defined in RecipeListView.swift
