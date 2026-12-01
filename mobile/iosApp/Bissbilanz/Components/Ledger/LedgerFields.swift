import SwiftUI

// Text inputs of the Ledger forms beyond the row field: a full-width field
// under its name, a multi-line text area, and the outlined menu that sits
// beside a field (a unit after an amount).

/// Free text with its name above it: a 13 secondary caption, then the
/// outlined field. For inputs a row label would leave too narrow (name,
/// brand, notes, step text). The caption is hidden from VoiceOver; the field
/// carries the same name as its own label.
struct LedgerLabeledField<Field: View>: View {
    let label: String
    var systemImage: String?
    let field: Field

    init(_ label: String, systemImage: String? = nil, @ViewBuilder field: () -> Field) {
        self.label = label
        self.systemImage = systemImage
        self.field = field()
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 6) {
            Text(label)
                .ledgerType(.label)
                .foregroundStyle(Ledger.secondary)
                .accessibilityHidden(true)
            LedgerFieldChrome(systemImage: systemImage) {
                field
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
    }
}

/// Multi-line free text as an outlined field that grows between `lines`, its
/// name as the placeholder (a note, a meal description).
struct LedgerTextArea: View {
    let title: String
    @Binding var text: String
    var prompt: String?
    var lines: ClosedRange<Int> = 2 ... 4

    var body: some View {
        TextField(title, text: $text, prompt: ledgerPrompt(prompt ?? title), axis: .vertical)
            .lineLimit(lines)
            .padding(.vertical, 12)
            .ledgerOutlinedField()
    }
}

/// A `LedgerTextArea` under its own section header.
struct LedgerTextAreaSection: View {
    let title: String
    @Binding var text: String
    var prompt: String?
    var lines: ClosedRange<Int>
    var footer: String?

    init(
        _ title: String,
        text: Binding<String>,
        prompt: String? = nil,
        lines: ClosedRange<Int> = 2 ... 4,
        footer: String? = nil
    ) {
        self.title = title
        _text = text
        self.prompt = prompt
        self.lines = lines
        self.footer = footer
    }

    var body: some View {
        LedgerFormSection(title, footer: footer) {
            LedgerTextArea(title: title, text: $text, prompt: prompt, lines: lines)
                .padding(.top, 12)
        }
    }
}

/// The placeholder of a Ledger text field, in the secondary colour.
@MainActor
func ledgerPrompt(_ text: String) -> Text {
    Text(text).foregroundStyle(Ledger.secondary)
}

/// A choice drawn as a compact outlined field (the unit beside an amount):
/// the value beside the up-down mark, 44 high like the field next to it. The
/// native picker inside the menu keeps the checkmark and VoiceOver.
struct LedgerMenuField<Value: Hashable>: View {
    let label: String
    @Binding var selection: Value
    let options: [Value]
    var isNumeric = false
    let title: (Value) -> String

    var body: some View {
        Menu {
            Picker(label, selection: $selection) {
                ForEach(options, id: \.self) { option in
                    Text(title(option)).tag(option)
                }
            }
        } label: {
            LedgerMenuFieldFace(text: title(selection), isNumeric: isNumeric)
        }
        .buttonStyle(.plain)
        .accessibilityLabel(label)
        .accessibilityValue(title(selection))
    }
}

/// The face of a `LedgerMenuField`, for menus built by hand.
struct LedgerMenuFieldFace: View {
    let text: String
    var isNumeric = false

    @ScaledMetric(relativeTo: .body) private var height: CGFloat = Ledger.Metric.controlHeight

    var body: some View {
        HStack(spacing: 6) {
            Text(text)
                .ledgerType(isNumeric ? .rowValueLarge : .bodyDense)
                .foregroundStyle(Ledger.ink)
                .lineLimit(1)
                .minimumScaleFactor(0.8)
            LedgerRowMark(systemImage: "chevron.up.chevron.down")
        }
        .padding(.horizontal, 12)
        .frame(minHeight: height)
        .background(Ledger.ground, in: RoundedRectangle(cornerRadius: Ledger.Radius.control, style: .continuous))
        .overlay {
            RoundedRectangle(cornerRadius: Ledger.Radius.control, style: .continuous)
                .strokeBorder(Ledger.ink, lineWidth: Ledger.Metric.rule)
        }
        .contentShape(Rectangle())
    }
}
