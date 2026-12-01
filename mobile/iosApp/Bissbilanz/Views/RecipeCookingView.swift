import SwiftUI

/// Full-screen cooking mode for a recipe: an ingredients checklist, then one
/// page per step, then a closing page. Swipe between pages or use Back/Next
/// in the bottom bar (the buttons are what VoiceOver and Switch Control users
/// drive). Large, calm type: the step number as an eyebrow, the step text
/// large, and the ingredients the step names as a short ledger.
///
/// The screen stays awake while it is open — hands are usually busy — and the
/// previous idle-timer setting is put back when it goes away. Everything reads
/// from the recipe it was given, so it works offline from the local cache; step
/// photos come through `FoodImageLoader`, which serves them from disk once seen.
struct RecipeCookingView: View {
    let recipe: Recipe
    /// Ingredient names resolved by the detail screen (the server never embeds
    /// `food` on an ingredient); falls back to the embedded food, then to
    /// `L10n.unknownIngredient`.
    var foodNames: [String: String] = [:]

    @Environment(\.dismiss) private var dismiss
    @Environment(\.accessibilityReduceMotion) private var reduceMotion

    @State private var page = 0
    @State private var checked: Set<Int> = []
    @State private var servings: Double
    @State private var holdsIdleTimer = false
    @State private var previousIdleTimerDisabled = false
    @State private var showLogSheet = false
    @State private var didLog = false
    @State private var zoomedPhoto: ZoomedPhoto?

    private struct ZoomedPhoto: Identifiable {
        let url: String
        var id: String { url }
    }

    init(recipe: Recipe, foodNames: [String: String] = [:], initialPage: Int = 0) {
        self.recipe = recipe
        self.foodNames = foodNames
        _servings = State(initialValue: recipe.totalServings > 0 ? recipe.totalServings : 1)
        _page = State(initialValue: max(initialPage, 0))
    }

    // MARK: - Pages

    private var steps: [RecipeStep] { recipe.orderedSteps }

    private var ingredients: [RecipeIngredient] {
        (recipe.ingredients ?? []).sorted { $0.sortOrder < $1.sortOrder }
    }

    private var ingredientNames: [String] {
        ingredients.map { $0.food?.name ?? foodNames[$0.foodId] ?? L10n.unknownIngredient }
    }

    /// A recipe whose ingredients aren't cached (a summary copy opened offline)
    /// goes straight to its steps instead of showing an empty checklist.
    private var hasIngredientsPage: Bool { !ingredients.isEmpty }
    private var stepOffset: Int { hasIngredientsPage ? 1 : 0 }
    private var lastPage: Int { stepOffset + steps.count }

    private var isOnIngredients: Bool { hasIngredientsPage && page == 0 }
    private var isOnDonePage: Bool { page == lastPage }
    private var currentStepNumber: Int { page - stepOffset + 1 }

    private var headerTitle: String {
        if isOnDonePage { return L10n.cookingAllDone }
        if isOnIngredients { return L10n.ingredients }
        return L10n.cookingStepOf(currentStepNumber, of: steps.count)
    }

    var body: some View {
        VStack(spacing: 0) {
            CookingHeader(
                recipeName: recipe.name,
                title: headerTitle,
                page: page,
                pageCount: lastPage + 1,
                onClose: { dismiss() }
            )
            TabView(selection: $page) {
                if hasIngredientsPage {
                    CookingIngredientsPage(
                        names: ingredientNames,
                        amounts: ingredients.map { amount(for: $0) },
                        servings: $servings,
                        checked: $checked
                    )
                    .tag(0)
                }
                ForEach(Array(steps.enumerated()), id: \.element.id) { index, step in
                    stepPage(step, number: index + 1)
                        .tag(stepOffset + index)
                }
                CookingDonePage { showLogSheet = true }
                    .tag(lastPage)
            }
            .tabViewStyle(.page(indexDisplayMode: .never))
            CookingControls(
                canGoBack: page > 0,
                isOnDonePage: isOnDonePage,
                onBack: { move(by: -1) },
                onNext: {
                    if isOnDonePage {
                        dismiss()
                    } else {
                        move(by: 1)
                    }
                }
            )
        }
        .ledgerScreenBackground()
        .onAppear(perform: holdScreenAwake)
        .onDisappear(perform: releaseScreen)
        .onChange(of: page) { _, _ in
            AccessibilityNotification.Announcement(spokenSummary).post()
        }
        .sheet(isPresented: $showLogSheet, onDismiss: {
            if didLog { dismiss() }
        }) {
            Group {
                LogRecipeSheet(recipe: recipe) {
                    didLog = true
                    showLogSheet = false
                }
            }
            .ledgerSheet()
        }
        .fullScreenCover(item: $zoomedPhoto) { photo in
            Group {
                AiTaskImageViewer(imageUrls: [photo.url], initialIndex: 0) {
                    zoomedPhoto = nil
                }
            }
            .ledgerSheet()
        }
    }

    private func stepPage(_ step: RecipeStep, number: Int) -> some View {
        let mentioned = CookingStepIngredients.mentioned(in: step.text, names: ingredientNames)
        return CookingStepPage(
            step: step,
            number: number,
            ingredients: mentioned.map { (name: ingredientNames[$0], amount: amount(for: ingredients[$0])) },
            onZoom: { zoomedPhoto = ZoomedPhoto(url: $0) }
        )
    }

    private func amount(for ingredient: RecipeIngredient) -> String {
        let quantity = Self.scaledQuantity(ingredient.quantity, servings: servings, baseServings: recipe.totalServings)
        return "\(Self.formattedQuantity(quantity)) \(ingredient.servingUnit.displayName)"
    }

    private func move(by delta: Int) {
        withAnimation(reduceMotion ? nil : .default) {
            page = min(max(page + delta, 0), lastPage)
        }
    }

    /// An ingredient's amount for `servings` portions of a recipe written for
    /// `baseServings`. A non-positive base is treated as one, like the macro maths.
    static func scaledQuantity(_ quantity: Double, servings: Double, baseServings: Double) -> Double {
        quantity * servings / (baseServings > 0 ? baseServings : 1)
    }

    /// Up to two decimals, locale-aware, without trailing zeros ("0.75", "2").
    static func formattedQuantity(_ value: Double) -> String {
        value.formatted(.number.precision(.fractionLength(0 ... 2)))
    }

    // MARK: - Accessibility

    /// What VoiceOver reads after Back/Next: focus stays on the button, so the
    /// new page's content would otherwise go unannounced.
    private var spokenSummary: String {
        if isOnDonePage { return "\(L10n.cookingAllDone). \(L10n.cookingEnjoy)" }
        if isOnIngredients { return L10n.ingredients }
        let index = page - stepOffset
        guard steps.indices.contains(index) else { return headerTitle }
        return "\(headerTitle). \(steps[index].text)"
    }

    // MARK: - Idle timer

    /// Guarded so an `onAppear` that isn't preceded by an `onDisappear` (a
    /// presentation over this view) can't record our own `true` as the value to
    /// restore, which would leave the screen awake for good.
    private func holdScreenAwake() {
        guard !holdsIdleTimer else { return }
        previousIdleTimerDisabled = UIApplication.shared.isIdleTimerDisabled
        UIApplication.shared.isIdleTimerDisabled = true
        holdsIdleTimer = true
    }

    private func releaseScreen() {
        guard holdsIdleTimer else { return }
        UIApplication.shared.isIdleTimerDisabled = previousIdleTimerDisabled
        holdsIdleTimer = false
    }
}

/// Which of a recipe's ingredients a step's text names. Steps carry no
/// ingredient links, so this matches words: a word of the step equal to a word
/// of the food's name, or the start or end of one (German compounds: "Reis" in
/// "Basmatireis"). Words under four letters are ignored.
enum CookingStepIngredients {
    nonisolated static func mentioned(in text: String, names: [String]) -> [Int] {
        let stepWords = Set(words(text))
        guard !stepWords.isEmpty else { return [] }
        return names.indices.filter { index in
            words(names[index]).contains { nameWord in
                stepWords.contains { stepWord in
                    nameWord == stepWord || nameWord.hasPrefix(stepWord) || nameWord.hasSuffix(stepWord)
                }
            }
        }
    }

    nonisolated static func words(_ text: String) -> [String] {
        text.folding(options: [.caseInsensitive, .diacriticInsensitive], locale: nil)
            .split { !$0.isLetter }
            .map(String.init)
            .filter { $0.count >= 4 }
    }
}
