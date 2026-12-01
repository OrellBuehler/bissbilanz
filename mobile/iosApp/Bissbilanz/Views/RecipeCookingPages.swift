import SwiftUI

/// The recipe's name over what the page is ("Step 2 of 4"), Close on the
/// right, and one thin segment per page, ink up to the current one.
struct CookingHeader: View {
    let recipeName: String
    let title: String
    let page: Int
    let pageCount: Int
    let onClose: () -> Void

    var body: some View {
        VStack(alignment: .leading, spacing: 14) {
            LedgerScreenHeader(eyebrow: recipeName, title: title) {
                Button(L10n.close, action: onClose)
                    .buttonStyle(.ledgerQuiet)
            }
            CookingPageIndicator(current: page, total: pageCount)
        }
        .padding(.horizontal, Ledger.Metric.screenPadding)
        .padding(.top, 12)
        .padding(.bottom, 8)
    }
}

private struct CookingPageIndicator: View {
    let current: Int
    let total: Int

    var body: some View {
        HStack(spacing: 3) {
            ForEach(0 ..< max(total, 1), id: \.self) { index in
                RoundedRectangle(cornerRadius: Ledger.Radius.segment, style: .continuous)
                    .fill(index <= current ? Ledger.ink : Ledger.hairline)
            }
        }
        .frame(height: 4)
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(L10n.ledgerRecipesCookingProgress(current + 1, of: max(total, 1)))
    }
}

/// Back as the secondary, Next (Finish on the last page) as the primary
/// button, in the bottom bar.
struct CookingControls: View {
    let canGoBack: Bool
    let isOnDonePage: Bool
    let onBack: () -> Void
    let onNext: () -> Void

    var body: some View {
        LedgerBottomBar {
            Button(action: onBack) {
                HStack(spacing: 6) {
                    Image(systemName: "chevron.left").accessibilityHidden(true)
                    Text(L10n.cookingBack)
                }
            }
            .buttonStyle(.ledgerSecondaryWide)
            .disabled(!canGoBack)

            Button(action: onNext) {
                HStack(spacing: 6) {
                    Text(isOnDonePage ? L10n.cookingFinish : L10n.cookingNext)
                    Image(systemName: isOnDonePage ? "checkmark" : "chevron.right").accessibilityHidden(true)
                }
            }
            .buttonStyle(.ledgerPrimaryWide)
        }
        .controlSize(.large)
    }
}

/// The checklist: a hint, the servings stepper the amounts follow, then every
/// ingredient as a row to tick off.
struct CookingIngredientsPage: View {
    let names: [String]
    let amounts: [String]
    @Binding var servings: Double
    @Binding var checked: Set<Int>

    private static let step = 0.5
    private static let range = 0.5 ... 99.0

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 22) {
                Text(L10n.cookingIngredientsHint)
                    .ledgerType(.bodyDense)
                    .foregroundStyle(Ledger.secondary)
                    .fixedSize(horizontal: false, vertical: true)
                HStack(spacing: 12) {
                    Text(L10n.servings)
                        .ledgerType(.body)
                        .foregroundStyle(Ledger.ink)
                        .frame(maxWidth: .infinity, alignment: .leading)
                    LedgerStepper(
                        value: RecipeCookingView.formattedQuantity(servings),
                        accessibilityLabel: L10n.servings,
                        canDecrement: servings > Self.range.lowerBound,
                        canIncrement: servings < Self.range.upperBound,
                        onDecrement: { servings = max(servings - Self.step, Self.range.lowerBound) },
                        onIncrement: { servings = min(servings + Self.step, Self.range.upperBound) }
                    )
                }
                VStack(alignment: .leading, spacing: 0) {
                    LedgerSectionHeader(L10n.cookingIngredientsReady(checked.count, of: names.count))
                    ForEach(Array(names.enumerated()), id: \.offset) { index, name in
                        CookingIngredientRow(
                            name: name,
                            amount: index < amounts.count ? amounts[index] : "",
                            isChecked: checked.contains(index)
                        ) {
                            if checked.contains(index) {
                                checked.remove(index)
                            } else {
                                checked.insert(index)
                            }
                        }
                    }
                }
            }
            .padding(.horizontal, Ledger.Metric.screenPadding)
            .padding(.top, 12)
            .padding(.bottom, 24)
        }
    }
}

private struct CookingIngredientRow: View {
    let name: String
    let amount: String
    let isChecked: Bool
    let onToggle: () -> Void

    @ScaledMetric(relativeTo: .title3) private var glyph: CGFloat = 22

    var body: some View {
        Button(action: onToggle) {
            HStack(alignment: .firstTextBaseline, spacing: 14) {
                Image(systemName: isChecked ? "checkmark.circle.fill" : "circle")
                    .font(.system(size: glyph, weight: .regular))
                    .foregroundStyle(isChecked ? Ledger.ink : Ledger.tertiary)
                    .accessibilityHidden(true)
                Text(name)
                    .font(.ledger(.title3, weight: .regular))
                    .strikethrough(isChecked)
                    .foregroundStyle(isChecked ? Ledger.secondary : Ledger.ink)
                    .multilineTextAlignment(.leading)
                    .fixedSize(horizontal: false, vertical: true)
                    .frame(maxWidth: .infinity, alignment: .leading)
                Text(amount)
                    .font(.ledgerMono(.title3, weight: .regular))
                    .foregroundStyle(Ledger.secondary)
                    .multilineTextAlignment(.trailing)
                    .lineLimit(1)
                    .minimumScaleFactor(0.8)
            }
            .padding(.vertical, 14)
            .frame(minHeight: 56)
            .ledgerDivider()
            .contentShape(Rectangle())
        }
        .buttonStyle(.ledgerPress)
        .accessibilityElement(children: .combine)
        .accessibilityAddTraits(isChecked ? .isSelected : [])
    }
}

/// One step: its photo (tap to zoom), the step number as an eyebrow, the text
/// large, and the ingredients the step names with their amounts.
struct CookingStepPage: View {
    let step: RecipeStep
    let number: Int
    let ingredients: [(name: String, amount: String)]
    let onZoom: (String) -> Void

    @ScaledMetric(relativeTo: .body) private var photoHeight: CGFloat = 260

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 18) {
                if let url = step.imageUrl, !url.isEmpty {
                    Button {
                        onZoom(url)
                    } label: {
                        FoodImageView(imageUrl: url, contentMode: .fit)
                            .frame(maxWidth: .infinity)
                            .frame(height: photoHeight)
                            .background(Ledger.raised)
                            .clipShape(RoundedRectangle(cornerRadius: Ledger.Radius.large, style: .continuous))
                    }
                    .buttonStyle(.ledgerPress)
                    .accessibilityLabel(L10n.cookingViewPhoto)
                }

                VStack(alignment: .leading, spacing: 8) {
                    Text(L10n.recipeStepNumber(number))
                        .ledgerType(.eyebrow)
                        .foregroundStyle(Ledger.secondary)
                    Text(step.text)
                        .font(.ledger(.title2, weight: .regular))
                        .foregroundStyle(Ledger.ink)
                        .lineSpacing(5)
                        .frame(maxWidth: .infinity, alignment: .leading)
                        .fixedSize(horizontal: false, vertical: true)
                }
                .accessibilityElement(children: .combine)

                if !ingredients.isEmpty {
                    VStack(alignment: .leading, spacing: 0) {
                        LedgerSectionHeader(L10n.ledgerRecipesCookingForThisStep)
                        ForEach(Array(ingredients.enumerated()), id: \.offset) { _, ingredient in
                            LedgerRow(
                                label: ingredient.name,
                                value: ingredient.amount,
                                labelType: .body,
                                valueType: .rowValueLarge
                            )
                        }
                    }
                    .padding(.top, 8)
                }
            }
            .padding(.horizontal, Ledger.Metric.screenPadding)
            .padding(.top, 12)
            .padding(.bottom, 24)
        }
    }
}

/// The closing page: done, enjoy, and the way to log what was cooked.
struct CookingDonePage: View {
    let onLog: () -> Void

    @ScaledMetric(relativeTo: .largeTitle) private var glyph: CGFloat = 40

    var body: some View {
        ScrollView {
            VStack(spacing: 14) {
                Image(systemName: "checkmark")
                    .font(.system(size: glyph, weight: .medium))
                    .foregroundStyle(Ledger.ink)
                    .accessibilityHidden(true)
                Text(L10n.cookingAllDone)
                    .ledgerType(.title)
                    .foregroundStyle(Ledger.ink)
                    .multilineTextAlignment(.center)
                    .accessibilityAddTraits(.isHeader)
                Text(L10n.cookingEnjoy)
                    .ledgerType(.bodyDense)
                    .foregroundStyle(Ledger.secondary)
                    .multilineTextAlignment(.center)
                Button(action: onLog) {
                    Label(L10n.logRecipe, systemImage: "plus")
                }
                .buttonStyle(.ledgerPrimary)
                .padding(.top, 10)
            }
            .padding(Ledger.Metric.screenPadding)
            .padding(.top, 48)
            .frame(maxWidth: .infinity)
        }
    }
}
