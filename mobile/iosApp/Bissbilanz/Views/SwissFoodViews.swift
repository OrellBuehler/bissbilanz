import SwiftUI

/// "Values per 100 g from the Swiss Food Composition Database, FSVO:
/// naehrwertdaten.ch", worded as on the web: under every Swiss group of a food
/// search and on every page that shows a Swiss food's values. The whole line is
/// the link, so it is one target and VoiceOver reads it as one sentence.
struct SwissFoodAttribution: View {
    let source: String
    var url = SwissFoodSource.defaultURL
    var perHundredGrams = true

    static let linkText = "naehrwertdaten.ch"

    private var sentence: String {
        L10n.swissFoodsSource(source, perHundredGrams: perHundredGrams)
    }

    private var attributed: AttributedString {
        var text = ChatNumberStyle.styled("\(sentence) ", type: .label)
        text.foregroundColor = Ledger.secondary
        var link = AttributedString(Self.linkText)
        link.font = LedgerType.labelMedium.font
        link.foregroundColor = Ledger.accent
        text.append(link)
        return text
    }

    var body: some View {
        Link(destination: url) {
            Text(attributed)
                .multilineTextAlignment(.leading)
                .fixedSize(horizontal: false, vertical: true)
                .frame(maxWidth: .infinity, minHeight: Ledger.Metric.touchTarget, alignment: .leading)
                .contentShape(Rectangle())
        }
        .buttonStyle(.ledgerPress)
        .accessibilityLabel("\(sentence) \(Self.linkText)")
    }
}

/// A Swiss food in a search: name, mono macros and calories per 100 g. In Log
/// food (`isLogMode`) a tap opens its page and the accent "+" adopts it and
/// logs one serving (100 g); on the Foods tab a tap opens the new-food form
/// and the context menu its page.
struct SwissFoodPickerRow: View {
    let product: SwissFoodProduct
    let isLogMode: Bool
    let isAdding: Bool
    let onOpen: () -> Void
    let onAdd: () -> Void
    let onDetails: () -> Void

    private var food: Food {
        product.food
    }

    private var accessibilityText: String {
        [
            product.name,
            MacroSpokenSummary.macros(calories: food.calories, protein: food.protein, carbs: food.carbs, fat: food.fat),
            L10n.swissFoodsSection,
        ].joined(separator: ", ")
    }

    var body: some View {
        HStack(spacing: 4) {
            Button(action: onOpen) {
                LedgerFoodRowContent(
                    name: product.name,
                    calories: food.calories,
                    protein: food.protein,
                    carbs: food.carbs,
                    fat: food.fat
                )
                .contentShape(Rectangle())
            }
            .buttonStyle(.ledgerPress)
            .accessibilityElement(children: .ignore)
            .accessibilityLabel(accessibilityText)
            .accessibilityAddTraits(.isButton)
            .contextMenu {
                // Opened on the next main-actor turn, as the food rows' menu
                // does: a presentation started while the menu animates away
                // can be dropped.
                if !isLogMode {
                    Button {
                        Task { onDetails() }
                    } label: {
                        Label(L10n.details, systemImage: "info.circle")
                    }
                }
            }

            if isLogMode {
                if isAdding {
                    ProgressView()
                        .frame(width: Ledger.Metric.touchTarget, height: Ledger.Metric.touchTarget)
                        .padding(.trailing, -10)
                } else {
                    LedgerAddButton(accessibilityLabel: L10n.quickLogFoodAccessibility(product.name), action: onAdd)
                        .padding(.trailing, -10)
                }
            }
        }
        .disabled(isAdding)
        .ledgerListRow()
    }
}

/// The Swiss group while it loads, or a source of a food search (Swiss
/// database, Open Food Facts) that could not answer: a quiet line, never an
/// alert, that leaves the rest of the search alone.
struct FoodSourceStatusRow: View {
    let text: String

    var body: some View {
        Text(text)
            .ledgerType(.label)
            .foregroundStyle(Ledger.secondary)
            .fixedSize(horizontal: false, vertical: true)
            .frame(maxWidth: .infinity, minHeight: Ledger.Metric.touchTarget, alignment: .leading)
            .ledgerListRow()
            .listRowSeparator(.hidden)
    }
}

/// A Swiss food's page before it is the user's own: the same headline and
/// nutrient ledgers as a food's detail, the source under the figures. In Log
/// food the bottom bar logs an amount (the food is adopted first); on the
/// Foods tab it opens the new-food form with these values.
struct SwissFoodDetailView: View {
    @Environment(\.dismiss) private var dismiss

    let product: SwissFoodProduct
    /// The meal a log goes to; nil on the Foods tab.
    let mealName: String?
    /// Adopts and logs the amount: nil when that worked, else what to say.
    let onLog: @MainActor (Double) async -> String?
    let onCreate: () -> Void

    @State private var servings: Double = 1
    @State private var isLogging = false
    @State private var toastMessage: String?

    var body: some View {
        FoodDetailContent(
            food: product.food,
            servings: servings,
            showsHeader: true,
            sourceURL: SwissFoodSource.url(product.sourceUrl)
        ) {
            LedgerSheetTopBar(onClose: { dismiss() })
        }
        .ledgerScreenBackground()
        .keyboardDismissable()
        .safeAreaInset(edge: .bottom) {
            if let mealName {
                FoodDetailLogBar(
                    food: product.food,
                    servings: $servings,
                    title: L10n.ledgerLogToMeal(mealName),
                    isLogging: isLogging
                ) {
                    Task { await log() }
                }
            } else {
                LedgerBottomBar {
                    Button(L10n.createFood) {
                        onCreate()
                        dismiss()
                    }
                    .buttonStyle(.ledgerPrimaryWide)
                    .controlSize(.large)
                }
            }
        }
        .toast(message: $toastMessage)
    }

    private func log() async {
        guard !isLogging else { return }
        isLogging = true
        defer { isLogging = false }
        if let failure = await onLog(servings) {
            UINotificationFeedbackGenerator().notificationOccurred(.error)
            toastMessage = failure
        } else {
            dismiss()
        }
    }
}

/// The Swiss sheets of a food search: a result's page, and the new-food form
/// it fills (from a Foods tab row, or from the page's "Create food" once the
/// page has gone, since two sheets cannot be up at once).
struct SwissFoodSheets: ViewModifier {
    /// The meal Log food logs to; nil on the Foods tab.
    let mealName: String?
    @Binding var detail: SwissFoodProduct?
    @Binding var template: SwissFoodProduct?
    let onLog: @MainActor (SwissFoodProduct, Double) async -> String?
    let onCreated: (Food) -> Void
    let onSheetDismissed: () -> Void

    @State private var pendingTemplate: SwissFoodProduct?

    func body(content: Content) -> some View {
        content
            .sheet(item: $detail, onDismiss: {
                if let pendingTemplate {
                    template = pendingTemplate
                    self.pendingTemplate = nil
                }
                onSheetDismissed()
            }) { product in
                SwissFoodDetailView(
                    product: product,
                    mealName: mealName,
                    onLog: { await onLog(product, $0) },
                    onCreate: { pendingTemplate = product }
                )
                .ledgerSheet()
            }
            .sheet(item: $template, onDismiss: onSheetDismissed) { product in
                FoodEditSheet(template: product.food, onSaved: onCreated)
                    .ledgerSheet()
            }
    }
}
