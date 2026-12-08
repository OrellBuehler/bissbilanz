import SwiftUI

struct SettingsNutrientReferenceRows: View {
    @Environment(PreferencesRepository.self) private var preferencesRepository
    @Binding var preferences: Preferences

    @State private var isEditing = false

    private var active: NutrientReferenceSet {
        NutrientReferenceSet(stored: preferences.nutrientReferenceSet)
    }

    var body: some View {
        LedgerChoiceRow(
            L10n.ledgerSettingsReferenceValues,
            supportingText: L10n.ledgerSettingsReferenceValuesDesc,
            selection: Binding(
                get: { active },
                set: { newValue in
                    Task { await save(newValue) }
                }
            ),
            valueLabel: Self.label(active)
        ) {
            ForEach(NutrientReferenceSet.allCases, id: \.self) { option in
                Text(Self.label(option)).tag(option)
            }
        }
        if active == .ch {
            Text(ChatNumberStyle.styled(L10n.ledgerSettingsReferenceChNote, type: .label))
                .ledgerType(.label)
                .foregroundStyle(Ledger.secondary)
                .fixedSize(horizontal: false, vertical: true)
                .frame(maxWidth: .infinity, alignment: .leading)
                .padding(.vertical, 12)
                .ledgerDivider()
        }
        if active == .custom {
            SettingsCustomReferencesRow(preferences: preferences) { isEditing = true }
                .sheet(isPresented: $isEditing) {
                    NutrientReferenceEditor(preferences: $preferences)
                        .ledgerSheet()
                }
        }
    }

    private func save(_ set: NutrientReferenceSet) async {
        var update = PreferencesUpdate()
        update.nutrientReferenceSet = set.rawValue
        do {
            preferences = try await preferencesRepository.update(update)
        } catch {
            ErrorReporter.capture(error, context: ["operation": "SettingsNutrientReferenceRows.save"])
            preferences = preferencesRepository.preferences() ?? .defaults
        }
    }

    nonisolated static func label(_ set: NutrientReferenceSet) -> String {
        switch set {
        case .us: L10n.ledgerSettingsReferenceUs
        case .ch: L10n.ledgerSettingsReferenceCh
        case .custom: L10n.ledgerSettingsReferenceCustom
        }
    }
}

struct SettingsCustomReferencesRow: View {
    let preferences: Preferences
    let action: () -> Void

    private var count: String {
        L10n.ledgerSettingsCountOf(
            NutrientReferenceValues.usable(preferences.customNutrientReferences).count,
            NutrientReferenceValues.total
        )
    }

    var body: some View {
        Button(action: action) {
            LedgerRowFrame {
                HStack(spacing: 12) {
                    LedgerRowLabel(
                        label: L10n.ledgerSettingsCustomReferences,
                        supportingText: L10n.ledgerSettingsCustomReferencesDesc
                    )
                    LedgerRowValue(text: count, isNumeric: true)
                    LedgerRowMark()
                }
            }
        }
        .buttonStyle(.ledgerPress)
        .accessibilityLabel(L10n.ledgerSettingsCustomReferences)
        .accessibilityValue(count)
        .accessibilityHint(L10n.ledgerSettingsCustomReferencesDesc)
    }
}

struct NutrientReferenceEditor: View {
    @Environment(PreferencesRepository.self) private var preferencesRepository
    @Environment(\.dismiss) private var dismiss
    @Binding var preferences: Preferences

    @State private var draft: NutrientReferenceDraft
    @State private var untouched: NutrientReferenceDraft
    @State private var isSaving = false

    private let fields: [NutrientReferenceField]

    init(preferences: Binding<Preferences>, draft: NutrientReferenceDraft? = nil) {
        _preferences = preferences
        let initial = draft ?? NutrientReferenceDraft(saved: preferences.wrappedValue.customNutrientReferences)
        _draft = State(initialValue: initial)
        _untouched = State(initialValue: initial)
        fields = NutrientReferenceValues.fields(sex: preferences.wrappedValue.biologicalSex)
    }

    var body: some View {
        let invalid = draft.invalidField(in: fields)
        NavigationStack {
            ScrollView {
                VStack(alignment: .leading, spacing: 18) {
                    LedgerScreenHeader(eyebrow: L10n.settings, title: L10n.ledgerSettingsCustomReferences) {
                        Button(L10n.close) { dismiss() }
                            .buttonStyle(.ledgerQuiet)
                    }
                    NutrientReferenceEditorIntro(draft: $draft, sex: preferences.biologicalSex)
                    LedgerFormSection(L10n.ledgerSettingsReferenceValues, endsOnRow: true) {
                        ForEach(fields) { field in
                            NutrientReferenceFieldRow(
                                field: field,
                                text: Binding(
                                    get: { draft.text(field.key) },
                                    set: { draft.texts[field.key] = $0 }
                                ),
                                isInvalid: field.key == invalid?.key
                            )
                        }
                    }
                }
                .padding(.horizontal, Ledger.Metric.screenPadding)
                .padding(.top, 20)
                .padding(.bottom, 24)
            }
            .ledgerScreenBackground()
            .keyboardDismissable()
            .toolbar(.hidden, for: .navigationBar)
            .safeAreaInset(edge: .bottom) {
                NutrientReferenceEditorBar(
                    invalid: invalid,
                    filled: NutrientReferenceValues.payload(draft.values, sex: preferences.biologicalSex)?.count ?? 0,
                    isSaving: isSaving
                ) {
                    Task { await save() }
                }
            }
            .onChange(of: invalid?.key) { _, key in
                guard let key, let field = fields.first(where: { $0.key == key }) else { return }
                AccessibilityNotification.Announcement(NutrientReferenceEditorBar.message(field)).post()
            }
            .onChange(of: preferences.customNutrientReferences) { _, saved in
                guard let fresh = draft.following(saved: saved, untouched: untouched) else { return }
                draft = fresh
                untouched = fresh
            }
        }
    }

    private func save() async {
        guard draft.invalidField(in: fields) == nil, !isSaving else { return }
        isSaving = true
        var update = PreferencesUpdate()
        update.customNutrientReferences = .some(draft.payload(sex: preferences.biologicalSex))
        do {
            preferences = try await preferencesRepository.update(update)
            dismiss()
        } catch {
            ErrorReporter.capture(error, context: ["operation": "NutrientReferenceEditor.save"])
            preferences = preferencesRepository.preferences() ?? .defaults
        }
        isSaving = false
    }
}

private struct NutrientReferenceEditorIntro: View {
    @Binding var draft: NutrientReferenceDraft
    let sex: String?

    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            LedgerFormNote(L10n.ledgerSettingsCustomReferencesDesc)
            ViewThatFits(in: .horizontal) {
                HStack(spacing: 16) { actions }
                VStack(alignment: .leading, spacing: 0) { actions }
            }
            LedgerFormNote(L10n.ledgerSettingsCustomReferencesFixed)
        }
    }

    @ViewBuilder private var actions: some View {
        NutrientReferenceTextAction(title: L10n.ledgerSettingsCustomReferencesCopyUs) {
            draft.copy(from: .us, sex: sex)
        }
        NutrientReferenceTextAction(title: L10n.ledgerSettingsCustomReferencesCopyCh) {
            draft.copy(from: .ch, sex: sex)
        }
        NutrientReferenceTextAction(title: L10n.ledgerSettingsCustomReferencesClear) {
            draft.clear()
        }
    }
}

private struct NutrientReferenceTextAction: View {
    let title: String
    let action: () -> Void

    var body: some View {
        Button(action: action) {
            Text(title)
                .ledgerType(.labelStrong)
                .foregroundStyle(Ledger.accent)
                .lineLimit(1)
                .fixedSize()
                .frame(minHeight: Ledger.Metric.touchTarget)
                .contentShape(Rectangle())
        }
        .buttonStyle(.ledgerPress)
    }
}

private struct NutrientReferenceFieldRow: View {
    let field: NutrientReferenceField
    @Binding var text: String
    let isInvalid: Bool

    @ScaledMetric(relativeTo: .body) private var scale: CGFloat = 1
    @Environment(\.dynamicTypeSize) private var dynamicTypeSize

    private var name: String {
        nutrientDisplayName(field.key)
    }

    private var hint: String? {
        field.per1000Kcal.map {
            L10n.ledgerSettingsCustomReferencesPerEnergy(
                amount: NutrientReferenceValues.display($0),
                unit: field.unit
            )
        }
    }

    private var placeholder: String {
        field.per1000Kcal == nil ? NutrientReferenceValues.display(field.fallback) : ""
    }

    var body: some View {
        let stacked = dynamicTypeSize.isAccessibilitySize
        let layout = stacked
            ? AnyLayout(VStackLayout(alignment: .leading, spacing: 8))
            : AnyLayout(HStackLayout(alignment: .center, spacing: 12))
        LedgerRowFrame {
            layout {
                VStack(alignment: .leading, spacing: 2) {
                    Text(name)
                        .ledgerType(.bodyDense)
                        .foregroundStyle(Ledger.ink)
                        .fixedSize(horizontal: false, vertical: true)
                    if let hint {
                        Text(ChatNumberStyle.styled(hint, type: .label))
                            .ledgerType(.label)
                            .foregroundStyle(Ledger.secondary)
                            .fixedSize(horizontal: false, vertical: true)
                    }
                }
                .frame(maxWidth: .infinity, alignment: .leading)
                LedgerCompactField(
                    label: name,
                    suffix: field.unit,
                    stroke: isInvalid ? Ledger.destructive : Ledger.ink
                ) {
                    TextField(placeholder, text: $text)
                        .keyboardType(.decimalPad)
                        .accessibilityHint(isInvalid ? NutrientReferenceEditorBar.message(field) : (hint ?? ""))
                }
                .frame(width: stacked ? nil : 124 * scale)
            }
        }
    }
}

private struct NutrientReferenceEditorBar: View {
    let invalid: NutrientReferenceField?
    let filled: Int
    let isSaving: Bool
    let onSave: () -> Void

    static func message(_ field: NutrientReferenceField) -> String {
        L10n.ledgerSettingsCustomReferencesInvalid(
            name: nutrientDisplayName(field.key),
            max: NutrientReferenceValues.display(field.max),
            unit: field.unit
        )
    }

    var body: some View {
        LedgerBottomBar {
            VStack(alignment: .leading, spacing: 10) {
                if let invalid {
                    Text(ChatNumberStyle.styled(Self.message(invalid), type: .label))
                        .ledgerType(.label)
                        .foregroundStyle(Ledger.destructive)
                        .fixedSize(horizontal: false, vertical: true)
                        .frame(maxWidth: .infinity, alignment: .leading)
                }
                HStack(spacing: 12) {
                    if invalid == nil {
                        Text(L10n.ledgerSettingsCountOf(filled, NutrientReferenceValues.total))
                            .ledgerType(.meta)
                            .foregroundStyle(Ledger.secondary)
                            .lineLimit(1)
                            .fixedSize()
                    }
                    Button(L10n.save, action: onSave)
                        .buttonStyle(.ledgerPrimaryWide)
                        .controlSize(.large)
                        .disabled(invalid != nil || isSaving)
                }
            }
        }
    }
}
