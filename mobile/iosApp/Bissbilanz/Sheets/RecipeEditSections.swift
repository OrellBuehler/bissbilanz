import SwiftUI

/// The recipe editor's form: a plain list of Ledger groups (photo, the recipe
/// itself, ingredients, steps, labels) with outlined inputs. A list rather
/// than a scroll view, because ingredients swipe to delete and steps reorder
/// in edit mode.
struct RecipeEditForm: View {
    @Binding var name: String
    @Binding var totalServings: String
    @Binding var cookedWeight: String
    @Binding var isFavorite: Bool
    @Binding var imageUrl: String?
    @Binding var ingredients: [RecipeEditSheet.IngredientRow]
    @Binding var steps: [RecipeEditSheet.StepRow]
    @Binding var editMode: EditMode
    @Binding var labels: [String]
    var focusedStep: FocusState<UUID?>.Binding
    let stepsLoaded: Bool
    let cookedWeightCaption: String
    let canSuggestLabels: Bool
    let isSuggestingLabels: Bool
    let suggestLabelsError: String?
    let inlineMessage: String?
    let onAddIngredient: () -> Void
    let onAddFromRecipe: () -> Void
    let onSuggestLabels: () -> Void

    var body: some View {
        List {
            RecipeEditPhotoSection(imageUrl: $imageUrl)
            RecipeEditBasicsSection(
                name: $name,
                totalServings: $totalServings,
                cookedWeight: $cookedWeight,
                isFavorite: $isFavorite,
                cookedWeightCaption: cookedWeightCaption
            )
            RecipeEditIngredientsSection(
                ingredients: $ingredients,
                onAddIngredient: onAddIngredient,
                onAddFromRecipe: onAddFromRecipe
            )
            RecipeEditStepsSection(
                steps: $steps,
                editMode: $editMode,
                stepsLoaded: stepsLoaded,
                focusedStep: focusedStep
            )
            LabelEditorSection(
                labels: $labels,
                hint: L10n.recipeLabelsHint,
                suggestHint: L10n.suggestRecipeLabelsHint,
                canSuggest: canSuggestLabels,
                isSuggesting: isSuggestingLabels,
                suggestError: suggestLabelsError,
                onSuggest: onSuggestLabels
            )
            .ledgerListRow(top: 4, bottom: 4)

            if let inlineMessage {
                Section {
                    LedgerFormNote(inlineMessage, tint: Ledger.destructive)
                        .ledgerBlockRow(top: 6, bottom: 6)
                }
            }
        }
        .ledgerList()
        .environment(\.editMode, $editMode)
        .keyboardDismissable()
    }
}

private struct RecipeEditPhotoSection: View {
    @Binding var imageUrl: String?

    var body: some View {
        Section {
            LedgerSectionHeader(L10n.recipePhoto)
                .ledgerBlockRow(top: 12)
            FoodImageField(imageUrl: $imageUrl)
                .ledgerListRow(top: 12, bottom: 12)
                .listRowSeparator(.hidden)
        }
    }
}

/// Name, servings, cooked weight and favourite.
private struct RecipeEditBasicsSection: View {
    @Binding var name: String
    @Binding var totalServings: String
    @Binding var cookedWeight: String
    @Binding var isFavorite: Bool
    let cookedWeightCaption: String

    var body: some View {
        Section {
            LedgerSectionHeader(L10n.recipe)
                .ledgerBlockRow()
            LedgerLabeledField(L10n.recipeName) {
                TextField(L10n.recipeName, text: $name)
            }
            .ledgerListRow(top: 4, bottom: 4)
            LedgerFieldRow(L10n.totalServings, fieldWidth: 88) {
                TextField("1", text: $totalServings)
                    .keyboardType(.decimalPad)
                    .multilineTextAlignment(.trailing)
                    .ledgerType(.rowValueLarge)
                    .accessibilityLabel(L10n.totalServings)
            }
            .ledgerListRow(top: 4, bottom: 4)
            LedgerFieldRow(L10n.cookedWeight, supportingText: cookedWeightCaption, fieldWidth: 104) {
                HStack(spacing: 4) {
                    TextField("", text: $cookedWeight)
                        .keyboardType(.decimalPad)
                        .multilineTextAlignment(.trailing)
                        .ledgerType(.rowValueLarge)
                        .accessibilityLabel(L10n.cookedWeight)
                    Text("g")
                        .ledgerType(.rowValueLarge)
                        .foregroundStyle(Ledger.secondary)
                        .accessibilityHidden(true)
                }
            }
            .ledgerListRow(top: 4, bottom: 4)
            Toggle(L10n.favorites, isOn: $isFavorite)
                // Set here as well: the app-wide style did not reach this
                // sheet's list, which drew the system switch.
                .toggleStyle(LedgerToggleStyle())
                .ledgerType(.bodyDense)
                .frame(minHeight: Ledger.Metric.touchTarget)
                .ledgerListRow(top: 4, bottom: 4)
        }
    }
}

/// The ingredients with their amount and unit, swipe to delete, and the two
/// ways to add more.
private struct RecipeEditIngredientsSection: View {
    @Binding var ingredients: [RecipeEditSheet.IngredientRow]
    let onAddIngredient: () -> Void
    let onAddFromRecipe: () -> Void

    private var isFull: Bool {
        ingredients.count >= RecipeIngredientLimits.maxIngredients
    }

    var body: some View {
        Section {
            LedgerSectionHeader(L10n.ingredients) {
                LedgerSectionTotal("\(ingredients.count)")
            }
            .ledgerBlockRow()
            ForEach($ingredients) { $ingredient in
                RecipeIngredientEditRow(ingredient: $ingredient)
                    .ledgerListRow(top: 4, bottom: 4)
            }
            .onDelete { indices in
                ingredients.remove(atOffsets: indices)
            }
            Button(action: onAddIngredient) {
                LedgerAddRowLabel(title: L10n.addIngredient)
            }
            .buttonStyle(.ledgerPress)
            .disabled(isFull)
            .ledgerListRow(top: 4, bottom: 4)
            Button(action: onAddFromRecipe) {
                LedgerAddRowLabel(title: L10n.addFromRecipe, systemImage: "book.closed")
            }
            .buttonStyle(.ledgerPress)
            .disabled(isFull)
            .ledgerListRow(top: 4, bottom: 4)
        }
    }
}

/// Name, a compact amount field and the unit menu. Only units compatible with
/// the ingredient's food (mass with mass, volume with volume) are offered — a
/// mismatch has no conversion.
private struct RecipeIngredientEditRow: View {
    @Binding var ingredient: RecipeEditSheet.IngredientRow

    @ScaledMetric(relativeTo: .body) private var fieldWidth: CGFloat = 76

    var body: some View {
        HStack(spacing: 8) {
            Text(ingredient.food?.name ?? L10n.unknownIngredient)
                .ledgerType(.bodyDense)
                .foregroundStyle(ingredient.food == nil ? Ledger.secondary : Ledger.ink)
                .lineLimit(2)
                .frame(maxWidth: .infinity, alignment: .leading)
            LedgerFieldChrome {
                TextField("1", text: $ingredient.quantity)
                    .keyboardType(.decimalPad)
                    .multilineTextAlignment(.trailing)
                    .ledgerType(.rowValueLarge)
                    .accessibilityLabel(L10n.amount)
            }
            .controlSize(.small)
            .frame(width: fieldWidth)
            Menu {
                Picker(L10n.unit, selection: $ingredient.unit) {
                    ForEach(compatibleUnits(for: ingredient.food?.servingUnit ?? ingredient.unit), id: \.self) { unit in
                        Text(unit.displayName).tag(unit)
                    }
                }
            } label: {
                HStack(spacing: 3) {
                    Text(ingredient.unit.displayName)
                        .ledgerType(.rowValueLarge)
                        .foregroundStyle(Ledger.ink)
                        .lineLimit(1)
                    Image(systemName: "chevron.up.chevron.down")
                        .font(.ledger(.caption2, weight: .semibold))
                        .foregroundStyle(Ledger.secondary)
                        .accessibilityHidden(true)
                }
                .frame(minWidth: Ledger.Metric.touchTarget, minHeight: Ledger.Metric.touchTarget, alignment: .trailing)
                .contentShape(Rectangle())
            }
            .buttonStyle(.ledgerPress)
            .accessibilityLabel(L10n.unit)
            .accessibilityValue(ingredient.unit.displayName)
        }
        .padding(.vertical, 2)
    }
}

/// Ordered cooking steps: text, an optional photo, reorder and delete. The
/// reorder handles only exist in edit mode, toggled from the header, which
/// also keeps the rows short (no photo controls) while one is being dragged.
private struct RecipeEditStepsSection: View {
    @Binding var steps: [RecipeEditSheet.StepRow]
    @Binding var editMode: EditMode
    let stepsLoaded: Bool
    var focusedStep: FocusState<UUID?>.Binding

    @Environment(\.accessibilityReduceMotion) private var reduceMotion

    var body: some View {
        Section {
            LedgerSectionHeader(L10n.recipeSteps) {
                if stepsLoaded, steps.count > 1 {
                    Button(editMode.isEditing ? L10n.done : L10n.recipeStepReorder) {
                        withAnimation(reduceMotion ? nil : .default) {
                            editMode = editMode.isEditing ? .inactive : .active
                        }
                    }
                    .buttonStyle(.ledgerTertiary)
                    .controlSize(.small)
                }
            }
            .ledgerBlockRow()

            if stepsLoaded {
                ForEach(steps) { step in
                    RecipeStepEditRow(
                        id: step.id,
                        number: (steps.firstIndex(where: { $0.id == step.id }) ?? 0) + 1,
                        text: textBinding(for: step.id),
                        imageUrl: step.imageUrl,
                        isEditing: editMode.isEditing,
                        focusedStep: focusedStep
                    ) { url in
                        if let index = steps.firstIndex(where: { $0.id == step.id }) {
                            steps[index].imageUrl = url
                        }
                    }
                    .ledgerListRow(top: 10, bottom: 12)
                }
                .onMove { source, destination in
                    steps.move(fromOffsets: source, toOffset: destination)
                }
                .onDelete { indices in
                    steps.remove(atOffsets: indices)
                }

                if steps.count < RecipeStepLimits.maxSteps {
                    Button {
                        let row = RecipeEditSheet.StepRow(text: "", imageUrl: nil)
                        steps.append(row)
                        focusedStep.wrappedValue = row.id
                    } label: {
                        LedgerAddRowLabel(title: L10n.recipeStepAdd)
                    }
                    .buttonStyle(.ledgerPress)
                    .ledgerListRow(top: 4, bottom: 4)
                } else {
                    LedgerFormNote(L10n.recipeStepsLimit(RecipeStepLimits.maxSteps))
                        .ledgerBlockRow(top: 6, bottom: 6)
                }
            } else {
                LedgerFormNote(L10n.recipeStepsUnavailable)
                    .ledgerBlockRow(top: 6, bottom: 6)
            }
            LedgerFormNote(L10n.recipeStepsFooter)
                .ledgerBlockRow(top: 6, bottom: 6)
        }
    }

    /// By id rather than by index: `ForEach($steps)` bindings index into the
    /// array, and a write that lands after the row was deleted or moved (an
    /// autocorrect commit, say) would otherwise hit the wrong step or trap.
    private func textBinding(for id: UUID) -> Binding<String> {
        Binding(
            get: { steps.first(where: { $0.id == id })?.text ?? "" },
            set: { newValue in
                if let index = steps.firstIndex(where: { $0.id == id }) {
                    steps[index].text = newValue
                }
            }
        )
    }
}

/// "STEP 2" over the outlined text field, then the step's photo controls.
private struct RecipeStepEditRow: View {
    let id: UUID
    let number: Int
    @Binding var text: String
    let imageUrl: String?
    let isEditing: Bool
    var focusedStep: FocusState<UUID?>.Binding
    let onPhotoChange: (String?) -> Void

    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            Text(L10n.recipeStepNumber(number))
                .ledgerType(.eyebrow)
                .foregroundStyle(Ledger.secondary)
                .accessibilityHidden(true)
            LedgerFieldChrome {
                TextField(L10n.recipeStepPlaceholder, text: $text, axis: .vertical)
                    .lineLimit(isEditing ? (1 ... 2) : (2 ... 10))
                    .focused(focusedStep, equals: id)
                    .padding(.vertical, 12)
                    .accessibilityLabel(L10n.recipeStepNumber(number))
            }
            if !isEditing {
                RecipeStepPhotoField(imageUrl: imageUrl, stepNumber: number, onChange: onPhotoChange)
            }
        }
    }
}
