import Observation
import SwiftData
import SwiftUI

/// The food or recipe Today asks "How was it?" about.
struct RatingQuestion: Equatable {
    let itemId: String
    let isRecipe: Bool
    let name: String
    let brand: String?
    let mealType: String

    /// "every · Yesterday · Lunch"
    var caption: String {
        [brand.flatMap { $0.isEmpty ? nil : $0 }, L10n.yesterday, L10n.mealName(mealType)]
            .compactMap { $0 }
            .joined(separator: " · ")
    }
}

/// Picks Today's question and keeps it on screen once it is answered, until
/// Today is loaded again.
@MainActor
@Observable
final class RatingPromptModel {
    private(set) var question: RatingQuestion?
    /// The stars just given to `question`.
    private(set) var stars: Int?

    private let store: RatingPromptStore
    /// Stays set once found, so a user who rates is looked up once.
    private var hasRatings = false
    /// The day yesterday's entries were read from the server for: Today itself
    /// refreshes only the day on screen.
    private var refreshedOn: String?

    init(store: RatingPromptStore = RatingPromptStore()) {
        self.store = store
    }

    func load(
        now: Date,
        entries: EntryRepository,
        foods: FoodRepository,
        recipes: RecipeRepository,
        container: ModelContainer
    ) async {
        let today = now.isoDateString
        let yesterday = now.adding(days: -1).isoDateString
        guard store.answeredOn != today else {
            show(nil)
            return
        }
        if !hasRatings {
            hasRatings = recipes.recipes().contains { Rating.stars($0.rating) != nil }
        }
        if !hasRatings {
            hasRatings = await RatedFoodsReader.hasAny(container: container)
        }
        guard hasRatings else { return }
        if refreshedOn != today {
            do {
                try await entries.refresh(date: yesterday)
                refreshedOn = today
            } catch {
                // The question then comes from what this device holds; the next load tries again.
                ErrorReporter.addBreadcrumb(
                    "yesterday's entries refresh failed",
                    category: "sync",
                    level: .warning,
                    data: ["reason": ErrorReporter.reason(for: error)]
                )
            }
        }
        guard !Task.isCancelled else { return }
        show(nextQuestion(
            today: today, entries: entries.entries(date: yesterday), foods: foods, recipes: recipes
        ))
    }

    /// False when the rating could not be stored.
    func rate(_ stars: Int?, foods: FoodRepository, recipes: RecipeRepository) async -> Bool {
        guard let question else { return true }
        settle(question)
        let previous = self.stars
        self.stars = stars
        do {
            if question.isRecipe {
                try await recipes.rate(id: question.itemId, .stars(stars))
            } else {
                try await foods.rate(id: question.itemId, .stars(stars))
            }
            return true
        } catch {
            ErrorReporter.captureWarning(
                "Rating yesterday's meal failed", context: ["reason": ErrorReporter.reason(for: error)]
            )
            self.stars = previous
            return false
        }
    }

    func dismiss() {
        guard let question else { return }
        settle(question)
        show(nil)
    }

    func nextQuestion(
        today: String,
        entries: [Entry],
        foods: FoodRepository,
        recipes: RecipeRepository
    ) -> RatingQuestion? {
        let eaten = entries.filter { $0.supplementId == nil }
        var unrated: Set<String> = []
        for entry in eaten {
            // An item this device doesn't hold can't be rated from here.
            if let foodId = entry.foodId {
                if let food = foods.food(id: foodId), Rating.stars(food.rating) == nil { unrated.insert(foodId) }
            } else if let recipeId = entry.recipeId, let recipe = recipes.recipe(id: recipeId),
                      Rating.stars(recipe.rating) == nil
            {
                unrated.insert(recipeId)
            }
        }
        let picked = RatingPrompt.pick(RatingPromptInput(
            today: today,
            answeredOn: store.answeredOn,
            asked: store.asked,
            hasRatings: true,
            unrated: unrated,
            yesterday: eaten.map {
                RatingPromptEntry(id: $0.id, itemId: $0.foodId ?? $0.recipeId, kcal: $0.totalCalories)
            }
        ))
        guard let entry = eaten.first(where: { $0.id == picked }),
              let itemId = entry.foodId ?? entry.recipeId
        else { return nil }
        return RatingQuestion(
            itemId: itemId,
            isRecipe: entry.foodId == nil,
            name: entry.displayName,
            brand: entry.foodId.flatMap { foods.food(id: $0)?.brand },
            mealType: entry.mealType
        )
    }

    private func settle(_ question: RatingQuestion) {
        store.settle(question.itemId, today: AppClock.now.isoDateString)
    }

    private func show(_ next: RatingQuestion?) {
        guard question != next else { return }
        question = next
        stars = nil
    }
}

/// Today's question about yesterday's biggest unrated meal; a star or the x
/// ends the questions for the day.
struct RatingPromptCard: View {
    let question: RatingQuestion
    let stars: Int?
    let onRate: (Int?) -> Void
    let onDismiss: () -> Void

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            LedgerSectionHeader(L10n.ratingPromptTitle) {
                RatingPromptDismissButton(name: question.name, action: onDismiss)
            }
            NavigationLink {
                RatingPromptDestination(question: question)
            } label: {
                VStack(alignment: .leading, spacing: 3) {
                    Text(question.name)
                        .ledgerType(.body)
                        .foregroundStyle(Ledger.ink)
                        .lineLimit(1)
                    Text(question.caption)
                        .ledgerType(.label)
                        .foregroundStyle(Ledger.secondary)
                        .lineLimit(1)
                }
                .padding(.top, 12)
                .padding(.bottom, 4)
                .frame(maxWidth: .infinity, alignment: .leading)
                .contentShape(Rectangle())
            }
            .buttonStyle(.ledgerPress)
            StarRating(stars: stars, label: L10n.ratingPromptTitle, onChange: onRate)
            if stars != nil {
                NavigationLink {
                    RatingPromptDestination(question: question)
                } label: {
                    Text(L10n.ratingAddNote)
                        .ledgerType(.textButton)
                        .foregroundStyle(Ledger.accent)
                        .frame(minHeight: Ledger.Metric.touchTarget)
                        .contentShape(Rectangle())
                }
                .buttonStyle(.ledgerPress)
                .accessibilityIdentifier("rating.prompt.note")
            }
        }
    }
}

/// The x in the section header, 44 points to touch without making the header taller.
private struct RatingPromptDismissButton: View {
    let name: String
    let action: () -> Void

    var body: some View {
        Button(action: action) {
            Image(systemName: "xmark")
                .font(.ledger(.footnote, weight: .semibold))
                .foregroundStyle(Ledger.secondary)
                .padding(15)
                .contentShape(Rectangle())
        }
        .buttonStyle(.ledgerPress)
        .padding(-15)
        .accessibilityLabel(L10n.ratingPromptDismiss(name))
    }
}

/// Where the note is written: the food's or the recipe's own page.
private struct RatingPromptDestination: View {
    let question: RatingQuestion

    var body: some View {
        if question.isRecipe {
            RecipeDetailView(recipeId: question.itemId)
        } else {
            FoodDetailView(foodId: question.itemId)
        }
    }
}
