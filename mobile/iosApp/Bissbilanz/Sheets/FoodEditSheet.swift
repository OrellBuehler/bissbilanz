import SwiftUI

/// Presentation wrapper for `FoodEditForm`: supplies the `NavigationStack` a
/// flat sheet needs and makes the form draw its own header with Close. Flows
/// that push the form into their own stack (the barcode scanner) use
/// `FoodEditForm` directly.
struct FoodEditSheet: View {
    @Environment(\.dismiss) private var dismiss

    let existingFood: Food?
    let initialBarcode: String?
    let onSaved: (Food) -> Void

    init(food: Food? = nil, barcode: String? = nil, onSaved: @escaping (Food) -> Void = { _ in }) {
        existingFood = food
        initialBarcode = barcode
        self.onSaved = onSaved
    }

    var body: some View {
        NavigationStack {
            FoodEditForm(food: existingFood, barcode: initialBarcode) { saved in
                onSaved(saved)
                dismiss()
            }
            .closable { dismiss() }
        }
    }
}

/// Bare food create/edit form: no `NavigationStack`, and it never dismisses
/// itself — `@Environment(\.dismiss)` pops when pushed and dismisses when
/// presented, so the enclosing container decides what happens after `onSaved`
/// and one body stays correct in both modes.
///
/// A ledger of labelled inputs: photo, name / brand / barcode, serving, the
/// main macros and the optional nutrients under their section headers, then
/// labels and favourite; Save sits in the bottom bar with whatever keeps it
/// disabled said right above it. Pushed, it keeps the navigation bar; as a
/// sheet root (`closable`) it draws its title and Close itself.
struct FoodEditForm: View {
    @Environment(FoodRepository.self) private var foodRepository
    @Environment(FoodLabeler.self) private var foodLabeler
    @Environment(FoodImageLoader.self) private var foodImageLoader

    let existingFood: Food?
    let onSaved: (Food) -> Void
    /// Set by `FoodEditSheet`: the form is the root of a sheet and draws its
    /// own header with Close instead of the navigation bar.
    private var onClose: (() -> Void)?

    @State private var name = ""
    @State private var brand = ""
    @State private var barcode = ""
    @State private var showBarcodeScanner = false
    @State private var servingSize = "100"
    @State private var servingUnit: ServingUnit = .g
    @State private var calories = ""
    @State private var protein = ""
    @State private var carbs = ""
    @State private var fat = ""
    @State private var fiber = ""
    /// Whether the entered macro/nutrient values are per 100 g/ml (true) or for
    /// one serving (false). Per-100 g entries are scaled to the per-serving
    /// basis the food record stores when saving, so the user never has to do
    /// the math themselves.
    @State private var perHundredBasis = false
    @State private var isFavorite = false
    @State private var imageUrl: String?
    @State private var originalImageUrl: String?
    @State private var labels: [String] = []
    @State private var originalLabels: [String] = []
    @State private var isSaving = false
    @State private var errorMessage: String?
    /// Collapsed by default — additional nutrients are edited far less often
    /// than the core fields above, so hiding them behind one disclosure keeps
    /// the common case (name, macros, save) short. Mirrors web's collapsible
    /// "Advanced" section (`FoodForm.svelte`) and Android's `showAdvanced`
    /// toggle. Labels get their own always-visible group below instead —
    /// they're a form of their own (search matching), not a nutrient.
    @State private var showAdvanced = false
    @State private var isSuggestingLabels = false
    @State private var suggestLabelsError: String?

    /// Additional nutrients keyed by their FoodCreate field name. The user can
    /// add any supported nutrient here; the label scanner also fills a few.
    @State private var additionalValues: [String: String] = [:]

    let initialBarcode: String?

    init(food: Food? = nil, barcode: String? = nil, onSaved: @escaping (Food) -> Void = { _ in }) {
        existingFood = food
        initialBarcode = barcode
        self.onSaved = onSaved
    }

    /// The form as the root of a sheet: its title and Close in its own header
    /// instead of the navigation bar.
    func closable(_ action: @escaping () -> Void) -> FoodEditForm {
        var form = self
        form.onClose = action
        return form
    }

    private var title: String {
        existingFood != nil ? L10n.editFood : L10n.createFood
    }

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 28) {
                if let onClose {
                    LedgerScreenHeader(title: title) {
                        Button(L10n.close, action: onClose)
                            .buttonStyle(.ledgerQuiet)
                    }
                    .padding(.top, 16)
                }
                if existingFood == nil {
                    FoodEditScanLabel { parsed in
                        apply(parsed)
                    }
                }
                LedgerFormSection(L10n.foodPhoto) {
                    FoodImageField(imageUrl: $imageUrl)
                        .padding(.top, 12)
                }
                FoodEditBasics(
                    name: $name,
                    brand: $brand,
                    barcode: $barcode,
                    isFavorite: $isFavorite,
                    onScanBarcode: { showBarcodeScanner = true }
                )
                FoodEditServing(servingSize: $servingSize, servingUnit: $servingUnit)
                FoodEditMacros(
                    perHundredBasis: $perHundredBasis,
                    servingUnit: servingUnit,
                    calories: $calories,
                    protein: $protein,
                    carbs: $carbs,
                    fat: $fat,
                    fiber: $fiber
                )
                FoodEditAdvanced(isExpanded: $showAdvanced, values: $additionalValues)
                // Labels get their own group, separate from the nutrient
                // fields above — folding both into one "Advanced" disclosure
                // read as one undifferentiated pile of fields.
                LabelEditorSection(
                    labels: $labels,
                    hint: L10n.labelsHint,
                    suggestHint: L10n.suggestLabelsHint,
                    canSuggest: foodLabeler.isAvailable,
                    isSuggesting: isSuggestingLabels,
                    suggestError: suggestLabelsError
                ) {
                    Task { await suggestLabels() }
                }
            }
            .padding(.horizontal, Ledger.Metric.screenPadding)
            .padding(.top, onClose == nil ? 12 : 0)
            .padding(.bottom, 24)
        }
        .keyboardDismissable()
        .ledgerScreenBackground()
        .safeAreaInset(edge: .bottom) {
            LedgerBottomBar {
                VStack(spacing: 10) {
                    if let inlineMessage {
                        LedgerFormNote(inlineMessage, tint: Ledger.destructive, systemImage: "exclamationmark.circle")
                    }
                    Button(L10n.save) {
                        Task { await save() }
                    }
                    .buttonStyle(.ledgerPrimaryWide)
                    .controlSize(.large)
                    .disabled(formIssue != nil || isSaving)
                }
            }
        }
        .navigationTitle(title)
        .navigationBarTitleDisplayMode(.inline)
        .toolbar(onClose == nil ? .automatic : .hidden, for: .navigationBar)
        .onAppear { prefill() }
        .sheet(isPresented: $showBarcodeScanner) {
            Group {
                BarcodeCaptureView { scanned in
                    barcode = scanned
                }
            }
            .ledgerSheet()
        }
    }

    private var formInput: FoodFormValidator.Input {
        FoodFormValidator.Input(
            name: name,
            brand: brand,
            barcode: barcode,
            servingSize: servingSize,
            calories: calories,
            protein: protein,
            carbs: carbs,
            fat: fat,
            fiber: fiber,
            additionalValues: additionalValues
        )
    }

    private var formIssue: FoodFormValidator.Issue? {
        FoodFormValidator.issue(for: formInput)
    }

    private var inlineMessage: String? {
        if let issue = formIssue, issue != .nameRequired {
            return issue.message
        }
        return errorMessage
    }

    /// Runs the labeller on the form's current values and merges its
    /// suggestions into `labels` for review — nothing is saved until the
    /// user hits Save, same as a manually typed label. Includes the form's
    /// current photo (already uploaded, even if the food itself isn't saved
    /// yet) when the OS supports attaching one — see
    /// `FoodLabeler.attachableImage(for:)`.
    private func suggestLabels() async {
        isSuggestingLabels = true
        suggestLabelsError = nil
        do {
            let image = await foodImageLoader.image(for: imageUrl)
            let suggestions = try await foodLabeler.labels(for: FoodLabelInput(
                name: name,
                brand: brand.isEmpty ? nil : brand,
                servingUnit: servingUnit,
                ingredientsText: existingFood?.ingredientsText,
                image: image
            ))
            labels = LabelNormalizer.normalizeAll(labels + suggestions).sorted()
        } catch {
            suggestLabelsError = (error as? FoodLabelerError)?.localizedMessage ?? error.localizedDescription
        }
        isSuggestingLabels = false
    }

    private func prefill() {
        if let bc = initialBarcode, existingFood == nil {
            barcode = bc
        }
        guard let food = existingFood else { return }
        name = food.name
        brand = food.brand ?? ""
        barcode = food.barcode ?? ""
        // Without a trailing ".0", so the mono fields read "150", not "150.0".
        servingSize = Self.numberString(food.servingSize)
        servingUnit = food.servingUnit
        calories = Self.numberString(food.calories)
        protein = Self.numberString(food.protein)
        carbs = Self.numberString(food.carbs)
        fat = Self.numberString(food.fat)
        fiber = Self.numberString(food.fiber)
        isFavorite = food.isFavorite
        imageUrl = food.imageUrl
        originalImageUrl = food.imageUrl
        labels = food.labels ?? []
        originalLabels = labels

        // Surface any extended nutrients already stored on the food so they can
        // be reviewed and edited alongside newly added ones.
        let encoded = (try? JSONPatch.dictionary(of: food)) ?? [:]
        for spec in NutrientCatalog.all {
            if let number = encoded[spec.key] as? NSNumber {
                additionalValues[spec.key] = Self.numberString(number.doubleValue)
            }
        }
    }

    /// Prefills the editable fields from a scanned nutrition label. Values are
    /// per 100 g or 100 ml (`NutritionLabelScanner`'s canonical basis regardless of
    /// which recognition path produced them); the user adjusts the serving
    /// and confirms before saving.
    private func apply(_ parsed: ParsedNutrition) {
        servingSize = "100"
        servingUnit = parsed.isVolume ? .ml : .g
        // The parser reports per-100 g values, so switch the basis to match;
        // the user can change the serving and the totals are scaled on save.
        perHundredBasis = true
        if let value = parsed.calories { calories = Self.numberString(value) }
        if let value = parsed.protein { protein = Self.numberString(value) }
        if let value = parsed.carbs { carbs = Self.numberString(value) }
        if let value = parsed.fat { fat = Self.numberString(value) }
        if let value = parsed.fiber { fiber = Self.numberString(value) }
        if let value = parsed.sugar { additionalValues["sugar"] = Self.numberString(value) }
        if let value = parsed.saturatedFat { additionalValues["saturatedFat"] = Self.numberString(value) }
        if let value = parsed.salt { additionalValues["salt"] = Self.numberString(value) }
        if let value = parsed.sodium { additionalValues["sodium"] = Self.numberString(value) }
        // Extended fields only the Foundation Models path fills in (see
        // `ParsedNutrition`) — nil for anything scanned via Vision+parser.
        if let value = parsed.monounsaturatedFat { additionalValues["monounsaturatedFat"] = Self.numberString(value) }
        if let value = parsed.polyunsaturatedFat { additionalValues["polyunsaturatedFat"] = Self.numberString(value) }
        if let value = parsed.transFat { additionalValues["transFat"] = Self.numberString(value) }
        if let value = parsed.cholesterol { additionalValues["cholesterol"] = Self.numberString(value) }
        if let value = parsed.potassium { additionalValues["potassium"] = Self.numberString(value) }
        if let value = parsed.calcium { additionalValues["calcium"] = Self.numberString(value) }
        if let value = parsed.iron { additionalValues["iron"] = Self.numberString(value) }
        if let value = parsed.vitaminD { additionalValues["vitaminD"] = Self.numberString(value) }
        if let value = parsed.addedSugars { additionalValues["addedSugars"] = Self.numberString(value) }
        // Never overwrite a barcode the user already typed or the form was
        // opened with.
        if let value = parsed.barcode, barcode.isEmpty { barcode = value }
    }

    /// Renders a parsed value without a trailing ".0".
    private static func numberString(_ value: Double) -> String {
        value == value.rounded() ? String(Int(value)) : String(value)
    }

    private func save() async {
        errorMessage = nil
        let values: FoodFormValidator.Values
        switch FoodFormValidator.validate(formInput) {
        case let .success(validated):
            values = validated
        case let .failure(issue):
            errorMessage = issue.message
            return
        }
        let barcodeText = values.barcode ?? ""
        // A barcode another food already owns would only come back as a parked 409
        // after the upload; say so now. An unchanged barcode is left alone, so a
        // food that already shares one locally can still be edited.
        if barcodeText != (existingFood?.barcode ?? ""),
           let other = foodRepository.foodWithBarcode(barcodeText, excluding: existingFood?.id)
        {
            errorMessage = L10n.syncBarcodeInUse(by: other.name)
            return
        }
        isSaving = true

        let serving = values.servingSize
        // The food record stores per-serving values. When the user entered the
        // per-100 g/ml basis, normalize the serving to grams/milliliters first
        // (e.g. 33 cl = 330 ml) and scale by servingInBase/100; per-serving
        // entries are stored as-is (factor 1).
        let servingInBase = serving * servingUnit.baseUnitsPerUnit
        let factor = perHundredBasis && servingInBase > 0 ? servingInBase / 100 : 1

        var foodData = FoodCreate(
            name: values.name,
            brand: values.brand,
            servingSize: serving,
            servingUnit: servingUnit,
            calories: values.calories * factor,
            protein: values.protein * factor,
            carbs: values.carbs * factor,
            fat: values.fat * factor,
            fiber: values.fiber * factor,
            barcode: values.barcode,
            isFavorite: isFavorite
        )

        // Overlay the additional nutrient values onto the matching FoodCreate
        // fields by their JSON key, scaled by the same basis factor. Blank rows
        // are skipped.
        var patch: [String: Any] = [:]
        for (key, value) in values.additional {
            patch[key] = value * factor
        }
        if !patch.isEmpty {
            foodData = (try? JSONPatch.merged(FoodCreate.self, base: foodData, patch: patch)) ?? foodData
        }

        // No id yet on a create, so the already-uploaded URL rides along on the
        // create body — `foodCreateSchema` accepts it.
        if existingFood == nil { foodData.imageUrl = imageUrl }

        do {
            var saved: Food = if let existing = existingFood {
                try await foodRepository.updateFood(id: existing.id, foodData)
            } else {
                try await foodRepository.createFood(foodData)
            }
            // Separate from the body when editing: `FoodCreate` omits nil
            // optionals, so a removal sent that way would be dropped and the
            // old image would stay.
            if let existing = existingFood, imageUrl != originalImageUrl {
                saved = try await foodRepository.setImage(id: existing.id, imageUrl: imageUrl)
            }
            // Labels live in their own table; only an actual edit is sent,
            // because a user write replaces whatever a labeller seeded.
            if existingFood == nil ? !labels.isEmpty : labels != originalLabels {
                saved = try await foodRepository.setLabels(id: saved.id, labels: labels)
            }
            onSaved(saved)
            // No-ops unless the food still has no labels at all, so this
            // never overrides what was just typed or scanned above.
            FoodAutoLabeler.labelIfNeeded(
                saved,
                labeler: foodLabeler,
                foodRepository: foodRepository,
                foodImageLoader: foodImageLoader
            )
        } catch {
            errorMessage = error.localizedDescription
        }
        isSaving = false
    }
}

/// "Scan label" for a new food: pushed, not presented — the scan is a step
/// inside this form's flow, and it works in whichever stack encloses the form
/// (the sheet wrapper's or the barcode scanner's).
private struct FoodEditScanLabel: View {
    let onParsed: (ParsedNutrition) -> Void

    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            NavigationLink {
                NutritionLabelScanView { parsed in
                    onParsed(parsed)
                }
            } label: {
                Label(L10n.scanLabel, systemImage: "doc.text.viewfinder")
            }
            .buttonStyle(.ledgerSecondaryWide)
            LedgerFormNote(L10n.scanLabelFooter)
        }
    }
}

/// Name, brand and barcode as outlined fields (the barcode with its scan
/// button), and the favourite switch.
private struct FoodEditBasics: View {
    @Binding var name: String
    @Binding var brand: String
    @Binding var barcode: String
    @Binding var isFavorite: Bool
    let onScanBarcode: () -> Void

    @ScaledMetric(relativeTo: .body) private var glyph: CGFloat = 19

    var body: some View {
        VStack(alignment: .leading, spacing: 14) {
            LedgerSectionHeader(L10n.details)
            LedgerLabeledField(L10n.name) {
                TextField(L10n.name, text: $name, prompt: ledgerPrompt(L10n.name))
            }
            LedgerLabeledField(L10n.brand) {
                TextField(L10n.brand, text: $brand, prompt: ledgerPrompt(L10n.brand))
            }
            LedgerLabeledField(L10n.barcode) {
                HStack(spacing: 6) {
                    TextField(L10n.barcode, text: $barcode, prompt: ledgerPrompt(L10n.barcode))
                        .keyboardType(.numberPad)
                        .ledgerType(.rowValueLarge)
                    Button(action: onScanBarcode) {
                        Image(systemName: "barcode.viewfinder")
                            .font(.system(size: glyph, weight: .medium))
                            .foregroundStyle(Ledger.ink)
                            .frame(minWidth: 36, minHeight: 36)
                            .contentShape(Rectangle())
                    }
                    .buttonStyle(.ledgerPress)
                    .accessibilityLabel(L10n.scanBarcode)
                }
            }
            LedgerToggleRow(L10n.favorite, isOn: $isFavorite)
        }
    }
}

/// The serving amount as a mono field beside its unit.
private struct FoodEditServing: View {
    @Binding var servingSize: String
    @Binding var servingUnit: ServingUnit

    @ScaledMetric(relativeTo: .body) private var unitWidth: CGFloat = 132

    var body: some View {
        LedgerFormSection(L10n.servingSize) {
            HStack(spacing: 10) {
                LedgerFieldChrome {
                    TextField("100", text: $servingSize, prompt: Text("100").foregroundStyle(Ledger.tertiary))
                        .keyboardType(.decimalPad)
                        .ledgerType(.rowValueLarge)
                        .accessibilityLabel(L10n.servingSize)
                }
                .frame(maxWidth: .infinity)
                Menu {
                    Picker(L10n.unit, selection: $servingUnit) {
                        ForEach(ServingUnit.allCases, id: \.self) { unit in
                            Text(unit.displayName).tag(unit)
                        }
                    }
                } label: {
                    LedgerFieldChrome {
                        HStack(spacing: 6) {
                            Text(servingUnit.displayName)
                                .ledgerType(.rowValueLarge)
                                .lineLimit(1)
                            Spacer(minLength: 4)
                            Image(systemName: "chevron.up.chevron.down")
                                .font(.ledger(.caption2, weight: .semibold))
                                .foregroundStyle(Ledger.secondary)
                                .accessibilityHidden(true)
                        }
                    }
                    .contentShape(Rectangle())
                }
                .buttonStyle(.plain)
                .frame(width: unitWidth)
                .accessibilityLabel(L10n.unit)
                .accessibilityValue(servingUnit.displayName)
            }
            .padding(.top, 12)
        }
    }
}

/// What the values are entered for, then the five main nutrient inputs.
private struct FoodEditMacros: View {
    @Binding var perHundredBasis: Bool
    let servingUnit: ServingUnit
    @Binding var calories: String
    @Binding var protein: String
    @Binding var carbs: String
    @Binding var fat: String
    @Binding var fiber: String

    private func basisTitle(_ perHundred: Bool) -> String {
        guard perHundred else { return L10n.perServing }
        return servingUnit.isVolume ? L10n.per100Ml : L10n.per100
    }

    var body: some View {
        LedgerFormSection(L10n.mainMacros, footer: L10n.macroBasisFooter) {
            LedgerChoiceRow(L10n.valuesPer, selection: $perHundredBasis, options: [false, true]) { basisTitle($0) }
            NutrientInputField(label: L10n.calories, text: $calories, unit: "kcal")
            NutrientInputField(label: L10n.protein, text: $protein, unit: "g")
            NutrientInputField(label: L10n.carbs, text: $carbs, unit: "g")
            NutrientInputField(label: L10n.fat, text: $fat, unit: "g")
            NutrientInputField(label: L10n.fiber, text: $fiber, unit: "g")
        }
    }
}

/// The additional nutrients behind an "Advanced" disclosure: a header that
/// opens and closes the group, the added nutrients with remove buttons, and
/// the categorized menu that adds one. Offers every catalog nutrient, not
/// only those enabled in Settings, since a food carries them all.
private struct FoodEditAdvanced: View {
    @Binding var isExpanded: Bool
    @Binding var values: [String: String]

    @Environment(\.accessibilityReduceMotion) private var reduceMotion

    private var addedNutrients: [AdditionalNutrientSpec] {
        NutrientCatalog.all.filter { values[$0.key] != nil }
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            Button {
                withAnimation(reduceMotion ? nil : .snappy) { isExpanded.toggle() }
            } label: {
                FoodEditAdvancedHeader(count: addedNutrients.count, isExpanded: isExpanded)
            }
            .buttonStyle(.ledgerPress)
            .accessibilityHint(isExpanded ? L10n.collapse : L10n.expand)
            if isExpanded {
                ForEach(addedNutrients) { spec in
                    RemovableNutrientField(label: spec.label, text: binding(for: spec.key), unit: spec.unit) {
                        values[spec.key] = nil
                    }
                }
                Menu {
                    ForEach(NutrientCatalog.categories) { category in
                        if category.nutrients.contains(where: { values[$0.key] == nil }) {
                            Menu(category.title) {
                                ForEach(category.nutrients) { spec in
                                    if values[spec.key] == nil {
                                        Button(spec.label) { values[spec.key] = "" }
                                    }
                                }
                            }
                        }
                    }
                } label: {
                    LedgerAddRowLabel(title: L10n.addNutrient)
                }
                .buttonStyle(.ledgerPress)
            }
        }
    }

    private func binding(for key: String) -> Binding<String> {
        Binding(
            get: { values[key] ?? "" },
            set: { values[key] = $0 }
        )
    }
}

/// "ADVANCED" as a section header with the count of added nutrients and a
/// chevron, so the disclosure reads as the head of its group.
private struct FoodEditAdvancedHeader: View {
    let count: Int
    let isExpanded: Bool

    var body: some View {
        VStack(spacing: 0) {
            HStack(alignment: .firstTextBaseline, spacing: 8) {
                Text(L10n.advanced)
                    .ledgerType(.eyebrow)
                    .foregroundStyle(Ledger.ink)
                Spacer(minLength: 8)
                if count > 0 {
                    Text(L10n.nutrientCount(count))
                        .ledgerType(.caption)
                        .foregroundStyle(Ledger.secondary)
                }
                Image(systemName: isExpanded ? "chevron.up" : "chevron.down")
                    .font(.ledger(.caption, weight: .semibold))
                    .foregroundStyle(Ledger.secondary)
                    .accessibilityHidden(true)
            }
            .padding(.bottom, 8)
            .frame(minHeight: Ledger.Metric.touchTarget, alignment: .bottom)
            Rectangle()
                .fill(Ledger.ink)
                .frame(height: Ledger.Metric.rule)
        }
        .contentShape(Rectangle())
        .accessibilityElement(children: .combine)
        .accessibilityAddTraits(.isHeader)
    }
}
