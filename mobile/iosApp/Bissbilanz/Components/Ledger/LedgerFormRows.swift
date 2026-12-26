import SwiftUI

// The rows of every Ledger form and settings screen: a group under an eyebrow
// on the ink rule, one hairline row per input with its label on the left and
// its value or control on the right. One frame, one label and one value style,
// so the same kind of row is the same height and type on every screen. Android
// has the same rows in `ui/components/SettingsLedger.kt`.

// MARK: - Group

/// A titled group: the section header on its ink rule (with an optional
/// trailing action or status), the rows, then an optional note under them.
struct LedgerFormSection<Content: View, Trailing: View>: View {
    let title: String
    var footer: String?
    var endsOnRow = false
    let trailing: Trailing
    let content: Content

    init(
        _ title: String,
        footer: String? = nil,
        endsOnRow: Bool = false,
        @ViewBuilder trailing: () -> Trailing,
        @ViewBuilder content: () -> Content
    ) {
        self.title = title
        self.footer = footer
        self.endsOnRow = endsOnRow
        self.trailing = trailing()
        self.content = content()
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            LedgerSectionHeader(title) { trailing }
            if endsOnRow {
                VStack(alignment: .leading, spacing: 0) {
                    content
                }
                .ledgerHidingLastDivider()
            } else {
                content
            }
            if let footer, !footer.isEmpty {
                LedgerFormNote(footer)
                    .padding(.top, 10)
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
    }
}

extension LedgerFormSection where Trailing == EmptyView {
    init(_ title: String, footer: String? = nil, endsOnRow: Bool = false, @ViewBuilder content: () -> Content) {
        self.init(title, footer: footer, endsOnRow: endsOnRow, trailing: { EmptyView() }, content: content)
    }
}

/// A section header that opens and closes its group: the eyebrow on the ink
/// rule, an optional status or count, and a quiet chevron that points down
/// while the group is open. The caller wraps it in a `Button`.
struct LedgerCollapsibleHeader<Trailing: View>: View {
    let title: String
    let isExpanded: Bool
    let trailing: Trailing

    init(_ title: String, isExpanded: Bool, @ViewBuilder trailing: () -> Trailing) {
        self.title = title
        self.isExpanded = isExpanded
        self.trailing = trailing()
    }

    var body: some View {
        LedgerSectionHeader(title) {
            HStack(spacing: 8) {
                trailing
                Image(systemName: "chevron.down")
                    .font(.ledger(.caption, weight: .semibold))
                    .foregroundStyle(Ledger.tertiary)
                    .rotationEffect(.degrees(isExpanded ? 0 : -90))
                    .accessibilityHidden(true)
            }
        }
        // The header is shorter than a touch target: the tappable area grows
        // upwards into the gap above it without moving anything.
        .padding(.top, 18)
        .contentShape(Rectangle())
        .padding(.top, -18)
    }
}

extension LedgerCollapsibleHeader where Trailing == EmptyView {
    init(_ title: String, isExpanded: Bool) {
        self.init(title, isExpanded: isExpanded) { EmptyView() }
    }
}

/// An accent text action in a section header ("+ Add", "Edit"), with a full
/// touch target that does not grow the header.
struct LedgerSectionAction: View {
    let title: String
    var systemImage: String?
    var accessibilityLabel: String?
    let action: () -> Void

    var body: some View {
        Button(action: action) {
            HStack(spacing: 4) {
                if let systemImage {
                    Image(systemName: systemImage)
                        .font(.ledger(.footnote, weight: .semibold))
                        .accessibilityHidden(true)
                }
                Text(title)
                    .ledgerType(.labelStrong)
            }
            .foregroundStyle(Ledger.accent)
            .padding(.vertical, 12)
            .padding(.horizontal, 8)
            .contentShape(Rectangle())
        }
        .buttonStyle(.ledgerPress)
        .padding(.vertical, -12)
        .padding(.trailing, -8)
        .accessibilityLabel(accessibilityLabel ?? title)
    }
}

/// A hint, a caption under a group or a status line: 13 in the secondary
/// colour (or a status colour), wrapping, with an optional leading glyph.
struct LedgerFormNote: View {
    let text: String
    var tint: Color
    var systemImage: String?

    init(_ text: String, tint: Color = Ledger.secondary, systemImage: String? = nil) {
        self.text = text
        self.tint = tint
        self.systemImage = systemImage
    }

    var body: some View {
        HStack(alignment: .firstTextBaseline, spacing: 6) {
            if let systemImage {
                Image(systemName: systemImage)
                    .font(.ledger(.footnote, weight: .semibold))
                    .accessibilityHidden(true)
            }
            Text(text)
                .ledgerType(.label)
                .fixedSize(horizontal: false, vertical: true)
        }
        .foregroundStyle(tint)
        .frame(maxWidth: .infinity, alignment: .leading)
    }
}

/// A secondary sentence with its numbers in mono: a line under a figure, or
/// small print at `.label`.
struct LedgerNumberText: View {
    let text: String
    var type: LedgerType

    init(_ text: String, type: LedgerType = .bodyDense) {
        self.text = text
        self.type = type
    }

    var body: some View {
        Text(ChatNumberStyle.styled(text, type: type))
            .ledgerType(type)
            .foregroundStyle(Ledger.secondary)
            .fixedSize(horizontal: false, vertical: true)
            .frame(maxWidth: .infinity, alignment: .leading)
    }
}

/// A small secondary eyebrow that opens a sub-block inside a group ("Minerals").
struct LedgerSubLabel: View {
    let text: String

    init(_ text: String) {
        self.text = text
    }

    var body: some View {
        Text(text)
            .ledgerType(.eyebrow)
            .foregroundStyle(Ledger.secondary)
            .fixedSize(horizontal: false, vertical: true)
            .frame(maxWidth: .infinity, alignment: .leading)
            .accessibilityAddTraits(.isHeader)
    }
}

// MARK: - Row parts

/// The frame every form row shares: at least 48 high, 8 above and below, a
/// hairline under it (left to the list's separators inside a `ledgerList()`),
/// dimmed while disabled.
struct LedgerRowFrame<Content: View>: View {
    /// nil follows the container: a hairline in a stack, none in a list.
    var divider: Bool?
    @ViewBuilder let content: Content

    @Environment(\.isEnabled) private var isEnabled
    @Environment(\.ledgerRowDividers) private var rowDividers
    @ScaledMetric(relativeTo: .subheadline) private var minHeight: CGFloat = Ledger.Metric.formRowHeight

    var body: some View {
        content
            .padding(.vertical, 8)
            .frame(maxWidth: .infinity, minHeight: minHeight, alignment: .leading)
            .ledgerDivider(divider ?? rowDividers)
            .contentShape(Rectangle())
            .opacity(isEnabled ? 1 : 0.4)
    }
}

/// A row's label: 15 ink, with an optional 13 secondary line under it.
struct LedgerRowLabel: View {
    let label: String
    var supportingText: String?
    var color: Color = Ledger.ink
    var supportingColor: Color = Ledger.secondary

    var body: some View {
        VStack(alignment: .leading, spacing: 2) {
            Text(label)
                .ledgerType(.bodyDense)
                .foregroundStyle(color)
                .fixedSize(horizontal: false, vertical: true)
            if let supportingText, !supportingText.isEmpty {
                Text(supportingText)
                    .ledgerType(.label)
                    .foregroundStyle(supportingColor)
                    .fixedSize(horizontal: false, vertical: true)
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
    }
}

/// A row's value on the right: mono for numbers and dates, Geist for words,
/// in the secondary colour.
struct LedgerRowValue: View {
    let text: String
    var isNumeric = false
    var color: Color = Ledger.secondary

    var body: some View {
        Text(text)
            .ledgerType(isNumeric ? .rowValueLarge : .bodyDense)
            .foregroundStyle(color)
            .multilineTextAlignment(.trailing)
            .lineLimit(2)
            .minimumScaleFactor(0.85)
    }
}

/// The quiet mark at the end of a row: a chevron for a row that opens another
/// screen, an arrow for one that leaves the app, up-down for a menu, a
/// calendar or clock for a picker that opens in place.
struct LedgerRowMark: View {
    var systemImage = "chevron.right"

    @ScaledMetric(relativeTo: .subheadline) private var size: CGFloat = 13

    var body: some View {
        Image(systemName: systemImage)
            .font(.system(size: size, weight: .semibold))
            .foregroundStyle(Ledger.tertiary)
            .accessibilityHidden(true)
    }
}

// MARK: - Rows

/// A label on the left and any control on the right (a stepper, a menu
/// field). Stacks at accessibility text sizes so the control never squeezes
/// the label.
struct LedgerFormRow<Control: View>: View {
    let label: String
    var supportingText: String?
    var divider: Bool?
    let control: Control

    @Environment(\.dynamicTypeSize) private var dynamicTypeSize

    init(
        _ label: String,
        supportingText: String? = nil,
        divider: Bool? = nil,
        @ViewBuilder control: () -> Control
    ) {
        self.label = label
        self.supportingText = supportingText
        self.divider = divider
        self.control = control()
    }

    var body: some View {
        let layout = dynamicTypeSize.isAccessibilitySize
            ? AnyLayout(VStackLayout(alignment: .leading, spacing: 8))
            : AnyLayout(HStackLayout(alignment: .center, spacing: 12))
        LedgerRowFrame(divider: divider) {
            layout {
                LedgerRowLabel(label: label, supportingText: supportingText)
                control
            }
        }
    }
}

/// A value typed in place: label left, an optional mono detail ("27 %"), and
/// a compact outlined field right with the number in mono and the unit as a
/// suffix inside the outline.
struct LedgerFieldRow<Field: View>: View {
    let label: String
    var supportingText: String?
    var detail: String?
    var suffix: String?
    var fieldWidth: CGFloat
    var divider: Bool?
    let field: Field

    @ScaledMetric(relativeTo: .body) private var scale: CGFloat = 1
    @Environment(\.dynamicTypeSize) private var dynamicTypeSize

    init(
        _ label: String,
        supportingText: String? = nil,
        detail: String? = nil,
        suffix: String? = nil,
        fieldWidth: CGFloat = 124,
        divider: Bool? = nil,
        @ViewBuilder field: () -> Field
    ) {
        self.label = label
        self.supportingText = supportingText
        self.detail = detail
        self.suffix = suffix
        self.fieldWidth = fieldWidth
        self.divider = divider
        self.field = field()
    }

    var body: some View {
        let stacked = dynamicTypeSize.isAccessibilitySize
        let layout = stacked
            ? AnyLayout(VStackLayout(alignment: .leading, spacing: 8))
            : AnyLayout(HStackLayout(alignment: .center, spacing: 12))
        LedgerRowFrame(divider: divider) {
            layout {
                LedgerRowLabel(label: label, supportingText: supportingText)
                if let detail {
                    Text(detail)
                        .ledgerType(.metaLarge)
                        .foregroundStyle(Ledger.secondary)
                        .lineLimit(1)
                        .fixedSize()
                }
                LedgerCompactField(label: label, suffix: suffix) { field }
                    .frame(width: stacked ? nil : fieldWidth * scale)
            }
        }
    }
}

/// The compact outlined input of a row (44 high, like the controls beside it):
/// the value in mono, right-aligned, and an optional unit after it in the
/// secondary colour.
struct LedgerCompactField<Field: View>: View {
    var label: String?
    var suffix: String?
    var stroke: Color = Ledger.ink
    @ViewBuilder let field: Field

    var body: some View {
        LedgerFieldChrome(stroke: stroke) {
            HStack(spacing: 6) {
                field
                    .ledgerType(.rowValueLarge)
                    .multilineTextAlignment(.trailing)
                    .accessibilityLabel(accessibilityLabel)
                if let suffix, !suffix.isEmpty {
                    Text(suffix)
                        .ledgerType(.label)
                        .foregroundStyle(Ledger.secondary)
                        .fixedSize()
                        .accessibilityHidden(true)
                }
            }
        }
        .controlSize(.small)
    }

    private var accessibilityLabel: String {
        guard let label else { return suffix ?? "" }
        guard let suffix, !suffix.isEmpty else { return label }
        return "\(label) (\(suffix))"
    }
}

/// A setting picked from a few options: label left, the current choice right
/// in the secondary colour with the up-down mark, the native menu of options
/// (with its checkmark) on tap. The choice wraps to two lines rather than
/// squeezing the label, so long German options stay readable.
struct LedgerChoiceRow<Value: Hashable, Options: View>: View {
    let label: String
    var supportingText: String?
    @Binding var selection: Value
    let valueLabel: String
    var isNumeric: Bool
    var divider: Bool?
    let options: Options

    init(
        _ label: String,
        supportingText: String? = nil,
        selection: Binding<Value>,
        valueLabel: String,
        isNumeric: Bool = false,
        divider: Bool? = nil,
        @ViewBuilder options: () -> Options
    ) {
        self.label = label
        self.supportingText = supportingText
        _selection = selection
        self.valueLabel = valueLabel
        self.isNumeric = isNumeric
        self.divider = divider
        self.options = options()
    }

    var body: some View {
        Menu {
            Picker(selection: $selection) {
                options
            } label: {
                Text(label)
            }
            .pickerStyle(.inline)
        } label: {
            LedgerRowFrame(divider: divider) {
                HStack(spacing: 12) {
                    LedgerRowLabel(label: label, supportingText: supportingText)
                    HStack(spacing: 6) {
                        LedgerRowValue(text: valueLabel, isNumeric: isNumeric)
                        LedgerRowMark(systemImage: "chevron.up.chevron.down")
                    }
                }
                // A borderless button centres a label that wraps.
                .multilineTextAlignment(.leading)
            }
        }
        .menuIndicator(.hidden)
        // Borderless keeps the menu's own tap inside a `List` in edit mode,
        // where whole-row taps are off; the label's colours are explicit.
        .buttonStyle(.borderless)
        .accessibilityLabel(label)
        .accessibilityValue(valueLabel)
        .accessibilityHint(supportingText ?? "")
    }
}

/// The options of a `LedgerChoiceRow` built from a list of values.
struct LedgerChoiceOptions<Value: Hashable>: View {
    let options: [Value]
    let title: (Value) -> String

    var body: some View {
        ForEach(options, id: \.self) { option in
            Text(title(option)).tag(option)
        }
    }
}

extension LedgerChoiceRow where Options == LedgerChoiceOptions<Value> {
    init(
        _ label: String,
        supportingText: String? = nil,
        selection: Binding<Value>,
        options: [Value],
        isNumeric: Bool = false,
        divider: Bool? = nil,
        title: @escaping (Value) -> String
    ) {
        self.init(
            label,
            supportingText: supportingText,
            selection: selection,
            valueLabel: title(selection.wrappedValue),
            isNumeric: isNumeric,
            divider: divider
        ) {
            LedgerChoiceOptions(options: options, title: title)
        }
    }
}

/// A switch as a ledger row: the whole row toggles it.
struct LedgerToggleRow: View {
    let label: String
    var supportingText: String?
    @Binding var isOn: Bool
    var divider: Bool?

    init(_ label: String, supportingText: String? = nil, isOn: Binding<Bool>, divider: Bool? = nil) {
        self.label = label
        self.supportingText = supportingText
        _isOn = isOn
        self.divider = divider
    }

    var body: some View {
        LedgerRowFrame(divider: divider) {
            Toggle(isOn: $isOn) {
                LedgerRowLabel(label: label, supportingText: supportingText)
            }
        }
    }
}

/// A read-only fact in a form: label left, value right (mono when it is a
/// number). The 48-high form counterpart of the dense `LedgerRow`.
struct LedgerValueRow: View {
    let label: String
    let value: String
    var supportingText: String?
    var isNumeric = true
    var valueColor: Color = Ledger.secondary
    var divider: Bool?

    var body: some View {
        LedgerRowFrame(divider: divider) {
            LedgerLabelValueLayout {
                LedgerRowLabel(label: label, supportingText: supportingText)
                LedgerRowValue(text: value, isNumeric: isNumeric, color: valueColor)
            }
        }
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(label)
        .accessibilityValue(value)
    }
}

/// The face of an "add" row at the end of a group ("Add ingredient", "Add
/// nutrient"): an add affordance, so glyph and text carry the accent. 44 high.
struct LedgerAddRowLabel: View {
    let title: String
    var systemImage = "plus"

    @Environment(\.isEnabled) private var isEnabled

    var body: some View {
        HStack(spacing: 8) {
            Image(systemName: systemImage)
                .font(.ledger(.subheadline, weight: .semibold))
                .frame(minWidth: 18)
                .accessibilityHidden(true)
            Text(title)
                .ledgerType(.textButton)
            Spacer(minLength: 0)
        }
        .foregroundStyle(isEnabled ? Ledger.accent : Ledger.tertiary)
        .frame(maxWidth: .infinity, minHeight: Ledger.Metric.touchTarget, alignment: .leading)
        .contentShape(Rectangle())
    }
}
