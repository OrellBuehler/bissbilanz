import SwiftUI

/// The labels group of an edit form: section header, the current labels as
/// ledger rows with remove buttons, an outlined field to add one, and an
/// optional "Suggest labels" button. Shared by the food and recipe editors,
/// since both write the same English nouns. A label is normalized on add so
/// what the user sees is exactly what the server stores.
///
/// A plain ledger group, not a `Form` section: inside a ledger form it lays
/// out like the groups around it, and inside a `Form` it is one row that
/// draws its own header and hairlines.
struct LabelEditorSection: View {
    @Binding var labels: [String]
    let hint: String
    let suggestHint: String
    let canSuggest: Bool
    let isSuggesting: Bool
    let suggestError: String?
    let onSuggest: () -> Void

    @State private var labelInput = ""

    private var canAdd: Bool {
        !labelInput.trimmingCharacters(in: .whitespaces).isEmpty
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            LedgerSectionHeader(L10n.labels) {
                if !labels.isEmpty {
                    LedgerSectionTotal("\(labels.count)")
                }
            }
            ForEach(labels, id: \.self) { label in
                LabelEditorRow(label: label) {
                    labels.removeAll { $0 == label }
                }
            }
            LabelEditorInput(text: $labelInput, canAdd: canAdd) { addLabel() }
                .padding(.top, 12)
            LedgerFormNote(hint)
                .padding(.top, 8)
            if canSuggest {
                LabelEditorSuggest(isSuggesting: isSuggesting, hint: suggestHint, onSuggest: onSuggest)
                    .padding(.top, 16)
            }
            if let suggestError {
                LedgerFormNote(suggestError, tint: Ledger.destructive, systemImage: "exclamationmark.circle")
                    .padding(.top, 8)
            }
        }
    }

    private func addLabel() {
        defer { labelInput = "" }
        guard let value = LabelNormalizer.normalize(labelInput),
              !labels.contains(value),
              labels.count < LabelNormalizer.maxLabelsPerFood
        else { return }
        labels.append(value)
    }
}

/// One label: the noun left, the remove button right, a hairline below.
private struct LabelEditorRow: View {
    let label: String
    let onRemove: () -> Void

    var body: some View {
        // Always its own hairline: in the recipe editor the whole group is
        // one list row.
        LedgerRowFrame(divider: true) {
            HStack(spacing: 8) {
                LedgerRowLabel(label: label)
                LedgerIconButton(
                    systemImage: "minus.circle",
                    accessibilityLabel: "\(L10n.removeLabel): \(label)",
                    tint: Ledger.destructive,
                    action: onRemove
                )
                .padding(.vertical, -8)
                .padding(.trailing, -10)
            }
        }
    }
}

/// The outlined field a label is typed into, with the accent "+" that adds it.
private struct LabelEditorInput: View {
    @Binding var text: String
    let canAdd: Bool
    let onAdd: () -> Void

    var body: some View {
        HStack(spacing: 4) {
            TextField(L10n.addLabel, text: $text, prompt: ledgerPrompt(L10n.addLabel))
                .textInputAutocapitalization(.never)
                .autocorrectionDisabled()
                .submitLabel(.done)
                .onSubmit(onAdd)
                .ledgerOutlinedField(systemImage: "tag")
            LedgerAddButton(accessibilityLabel: L10n.addLabel, action: onAdd)
                .disabled(!canAdd)
                .opacity(canAdd ? 1 : 0.4)
                .padding(.trailing, -10)
        }
    }
}

/// "Suggest labels" as an outlined button (with progress while it runs) and
/// the line saying what it sends where.
private struct LabelEditorSuggest: View {
    let isSuggesting: Bool
    let hint: String
    let onSuggest: () -> Void

    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            Button(action: onSuggest) {
                HStack(spacing: 8) {
                    if isSuggesting {
                        ProgressView()
                        Text(L10n.suggestingLabels)
                    } else {
                        Label(L10n.suggestLabels, systemImage: "sparkles")
                    }
                }
            }
            .buttonStyle(.ledgerSecondaryWide)
            .disabled(isSuggesting)
            LedgerFormNote(hint)
        }
    }
}
