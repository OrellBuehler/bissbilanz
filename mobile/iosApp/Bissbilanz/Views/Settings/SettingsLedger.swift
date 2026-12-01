import SwiftUI

// Ledger blocks for settings-style screens: a group under an eyebrow on the ink
// rule, one hairline row per setting with its current value on the right, and
// the Ledger look for the controls those rows hold. Mirrors Android's
// `ui/components/SettingsLedger.kt`; the names match where practical.

enum SettingsMetric {
    /// A tappable settings row is at least the touch target.
    static let rowHeight: CGFloat = 44
    /// Between the groups of a settings screen.
    static let groupGap: CGFloat = 30
    /// The quiet chevron and up-down marks at the end of a row.
    static let markSize: CGFloat = 12
}

/// A group of settings: the eyebrow title on the ink rule (with an optional
/// trailing action or status), the rows, then an optional caption under them.
struct SettingsSection<Content: View, Trailing: View>: View {
    let title: String
    var footer: String?
    let trailing: Trailing
    let content: Content

    init(
        _ title: String,
        footer: String? = nil,
        @ViewBuilder trailing: () -> Trailing,
        @ViewBuilder content: () -> Content
    ) {
        self.title = title
        self.footer = footer
        self.trailing = trailing()
        self.content = content()
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            LedgerSectionHeader(title) { trailing }
            content
            if let footer, !footer.isEmpty {
                SettingCaption(footer)
                    .padding(.top, 10)
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
    }
}

extension SettingsSection where Trailing == EmptyView {
    init(_ title: String, footer: String? = nil, @ViewBuilder content: () -> Content) {
        self.init(title, footer: footer, trailing: { EmptyView() }, content: content)
    }
}

/// A 13 secondary line: what a setting does, a hint under a group.
struct SettingCaption: View {
    let text: String
    var color: Color = Ledger.secondary

    init(_ text: String, color: Color = Ledger.secondary) {
        self.text = text
        self.color = color
    }

    var body: some View {
        Text(text)
            .ledgerType(.label)
            .foregroundStyle(color)
            .fixedSize(horizontal: false, vertical: true)
            .frame(maxWidth: .infinity, alignment: .leading)
    }
}

/// A row's label: 15 ink, with an optional 13 secondary line under it.
struct SettingLabel: View {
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

/// The frame every settings row shares: at least 44 high, 8 above and below,
/// a hairline under it, dimmed while disabled.
struct SettingRowFrame<Content: View>: View {
    var divider = true
    @ViewBuilder let content: Content

    @Environment(\.isEnabled) private var isEnabled
    @ScaledMetric(relativeTo: .subheadline) private var minHeight: CGFloat = SettingsMetric.rowHeight

    var body: some View {
        content
            .padding(.vertical, 8)
            .frame(maxWidth: .infinity, minHeight: minHeight, alignment: .leading)
            .ledgerDivider(divider)
            .contentShape(Rectangle())
            .opacity(isEnabled ? 1 : 0.4)
    }
}

/// A row's value on the right: mono for numbers, Geist for words.
struct SettingValueText: View {
    let text: String
    var isNumeric = false
    var color: Color = Ledger.secondary

    var body: some View {
        Text(text)
            .ledgerType(isNumeric ? .rowValueLarge : .bodyDense)
            .foregroundStyle(color)
            .multilineTextAlignment(.trailing)
            .lineLimit(2)
    }
}

/// The quiet mark at the end of a row: a chevron for a row that opens another
/// screen, an arrow for one that leaves the app.
struct SettingRowMark: View {
    var systemImage = "chevron.right"

    @ScaledMetric(relativeTo: .subheadline) private var size: CGFloat = SettingsMetric.markSize

    var body: some View {
        Image(systemName: systemImage)
            .font(.system(size: size, weight: .semibold))
            .foregroundStyle(Ledger.tertiary)
            .accessibilityHidden(true)
    }
}

/// A row that opens another screen: label left, an optional value (mono when
/// it is a count) and a quiet chevron right, hairline below.
struct SettingNavRow<Destination: View>: View {
    let label: String
    var supportingText: String?
    var value: String?
    var isNumeric = false
    var divider = true
    let destination: Destination

    init(
        _ label: String,
        supportingText: String? = nil,
        value: String? = nil,
        isNumeric: Bool = false,
        divider: Bool = true,
        @ViewBuilder destination: () -> Destination
    ) {
        self.label = label
        self.supportingText = supportingText
        self.value = value
        self.isNumeric = isNumeric
        self.divider = divider
        self.destination = destination()
    }

    var body: some View {
        NavigationLink {
            destination
        } label: {
            SettingRowFrame(divider: divider) {
                HStack(spacing: 12) {
                    SettingLabel(label: label, supportingText: supportingText)
                    if let value, !value.isEmpty {
                        SettingValueText(text: value, isNumeric: isNumeric)
                    }
                    SettingRowMark()
                }
            }
        }
        .buttonStyle(.ledgerPress)
    }
}

/// A row that does something in place (export, sign out, delete): the label in
/// ink, or in the destructive colour for a destructive role; a spinner while
/// busy, otherwise an optional quiet mark.
struct SettingActionRow: View {
    let label: String
    var supportingText: String?
    var role: ButtonRole?
    var systemImage: String?
    var isBusy = false
    var divider = true
    let action: () -> Void

    init(
        _ label: String,
        supportingText: String? = nil,
        role: ButtonRole? = nil,
        systemImage: String? = nil,
        isBusy: Bool = false,
        divider: Bool = true,
        action: @escaping () -> Void
    ) {
        self.label = label
        self.supportingText = supportingText
        self.role = role
        self.systemImage = systemImage
        self.isBusy = isBusy
        self.divider = divider
        self.action = action
    }

    var body: some View {
        Button(role: role, action: action) {
            SettingRowFrame(divider: divider) {
                HStack(spacing: 12) {
                    SettingLabel(
                        label: label,
                        supportingText: supportingText,
                        color: role == .destructive ? Ledger.destructive : Ledger.ink
                    )
                    if isBusy {
                        ProgressView()
                            .controlSize(.small)
                    } else if let systemImage {
                        SettingRowMark(systemImage: systemImage)
                    }
                }
            }
        }
        .buttonStyle(.ledgerPress)
        .disabled(isBusy)
    }
}

/// A row that opens a web page outside the app, with the quiet arrow.
struct SettingLinkRow: View {
    let label: String
    let destination: URL
    var divider = true

    init(_ label: String, destination: URL, divider: Bool = true) {
        self.label = label
        self.destination = destination
        self.divider = divider
    }

    var body: some View {
        Link(destination: destination) {
            SettingRowFrame(divider: divider) {
                HStack(spacing: 12) {
                    SettingLabel(label: label)
                    SettingRowMark(systemImage: "arrow.up.right")
                }
            }
        }
        .buttonStyle(.ledgerPress)
    }
}

/// A setting picked from a few options: label left, the current choice right in
/// the secondary colour with a small up-down mark, the native menu of options
/// (with its checkmark) on tap. The choice wraps to two lines rather than
/// squeezing the label, so long German options stay readable.
struct SettingChoiceRow<Value: Hashable, Options: View>: View {
    let label: String
    var supportingText: String?
    @Binding var selection: Value
    let valueLabel: String
    var divider = true
    let options: Options

    init(
        _ label: String,
        supportingText: String? = nil,
        selection: Binding<Value>,
        valueLabel: String,
        divider: Bool = true,
        @ViewBuilder options: () -> Options
    ) {
        self.label = label
        self.supportingText = supportingText
        _selection = selection
        self.valueLabel = valueLabel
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
            SettingRowFrame(divider: divider) {
                HStack(spacing: 12) {
                    SettingLabel(label: label, supportingText: supportingText)
                    HStack(spacing: 6) {
                        SettingValueText(text: valueLabel)
                        SettingRowMark(systemImage: "chevron.up.chevron.down")
                    }
                }
            }
        }
        .menuIndicator(.hidden)
        // Borderless keeps the menu's own tap inside a `List` in edit mode,
        // where whole-row taps are off; the label's colours are explicit.
        .buttonStyle(.borderless)
        .accessibilityLabel(label)
        .accessibilityValue(valueLabel)
    }
}

/// A switch as a ledger line: the whole row toggles it, a hairline below.
struct SettingToggleRow: View {
    let label: String
    var supportingText: String?
    @Binding var isOn: Bool
    var divider = true

    init(_ label: String, supportingText: String? = nil, isOn: Binding<Bool>, divider: Bool = true) {
        self.label = label
        self.supportingText = supportingText
        _isOn = isOn
        self.divider = divider
    }

    var body: some View {
        SettingRowFrame(divider: divider) {
            Toggle(isOn: $isOn) {
                SettingLabel(label: label, supportingText: supportingText)
            }
        }
    }
}

/// A switch bound to a setting SwiftUI does not observe (a static wrapper
/// around `UserDefaults`): mirrored in state so the drawn switch follows taps.
struct SettingMirroredToggleRow: View {
    let label: String
    var supportingText: String?
    let read: () -> Bool
    let write: (Bool) -> Void
    var divider = true

    @State private var mirror: Bool?

    init(
        _ label: String,
        supportingText: String? = nil,
        divider: Bool = true,
        read: @escaping () -> Bool,
        write: @escaping (Bool) -> Void
    ) {
        self.label = label
        self.supportingText = supportingText
        self.divider = divider
        self.read = read
        self.write = write
    }

    var body: some View {
        SettingToggleRow(label, supportingText: supportingText, isOn: Binding(
            get: { mirror ?? read() },
            set: { newValue in
                mirror = newValue
                write(newValue)
            }
        ), divider: divider)
    }
}

/// A read-only fact: label left, value right (mono when it is a number).
struct SettingValueRow: View {
    let label: String
    let value: String
    var supportingText: String?
    var isNumeric = true
    var valueColor: Color = Ledger.secondary
    var divider = true

    var body: some View {
        SettingRowFrame(divider: divider) {
            HStack(spacing: 12) {
                SettingLabel(label: label, supportingText: supportingText)
                SettingValueText(text: value, isNumeric: isNumeric, color: valueColor)
            }
        }
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(label)
        .accessibilityValue(value)
    }
}

/// A setting typed in place: label left, an optional mono detail ("27 %"), a
/// compact outlined field right (the number in mono, the unit as a suffix
/// inside the outline), hairline below.
struct SettingFieldRow<Field: View>: View {
    let label: String
    var supportingText: String?
    var detail: String?
    var suffix: String?
    var fieldWidth: CGFloat = 132
    var divider = true
    let field: Field

    @ScaledMetric(relativeTo: .body) private var scale: CGFloat = 1

    init(
        _ label: String,
        supportingText: String? = nil,
        detail: String? = nil,
        suffix: String? = nil,
        fieldWidth: CGFloat = 132,
        divider: Bool = true,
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
        SettingRowFrame(divider: divider) {
            HStack(spacing: 12) {
                SettingLabel(label: label, supportingText: supportingText)
                if let detail {
                    Text(detail)
                        .ledgerType(.metaLarge)
                        .foregroundStyle(Ledger.secondary)
                        .lineLimit(1)
                        .fixedSize()
                }
                LedgerFieldChrome {
                    HStack(spacing: 6) {
                        field
                            .ledgerType(.rowValueLarge)
                            .multilineTextAlignment(.trailing)
                            .accessibilityLabel(label)
                        if let suffix {
                            Text(suffix)
                                .ledgerType(.label)
                                .foregroundStyle(Ledger.secondary)
                                .fixedSize()
                                .accessibilityHidden(true)
                        }
                    }
                }
                .controlSize(.small)
                .frame(width: fieldWidth * scale)
            }
        }
    }
}

/// A date setting: label left, the date in mono right; a tap opens the native
/// calendar under the row (tinted ink) and a second tap closes it.
struct SettingDateRow: View {
    let label: String
    @Binding var selection: Date
    var divider = true

    @State private var isExpanded = false
    @Environment(\.accessibilityReduceMotion) private var reduceMotion

    init(_ label: String, selection: Binding<Date>, divider: Bool = true) {
        self.label = label
        _selection = selection
        self.divider = divider
    }

    var body: some View {
        VStack(spacing: 0) {
            Button {
                withAnimation(reduceMotion ? nil : .snappy(duration: 0.2)) { isExpanded.toggle() }
            } label: {
                SettingRowFrame(divider: divider && !isExpanded) {
                    HStack(spacing: 12) {
                        SettingLabel(label: label)
                        SettingValueText(
                            text: DateFormatting.displayString(from: selection),
                            isNumeric: true,
                            color: isExpanded ? Ledger.ink : Ledger.secondary
                        )
                        SettingRowMark(systemImage: isExpanded ? "chevron.up" : "chevron.down")
                    }
                }
            }
            .buttonStyle(.ledgerPress)
            .accessibilityLabel(label)
            .accessibilityValue(DateFormatting.displayString(from: selection))
            if isExpanded {
                DatePicker(label, selection: $selection, displayedComponents: .date)
                    .datePickerStyle(.graphical)
                    .labelsHidden()
                    .tint(Ledger.ink)
                    .ledgerDivider(divider)
            }
        }
    }
}

/// A text action inside a section header ("Edit"): 13 semibold in the accent
/// colour, with a full touch target that does not grow the header.
struct SettingHeaderAction: View {
    let title: String
    var accessibilityLabel: String?
    let action: () -> Void

    var body: some View {
        Button(action: action) {
            Text(title)
                .ledgerType(.labelStrong)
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

/// A small eyebrow inside a group that splits its rows ("Minerals").
struct SettingSubheader: View {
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
            .padding(.top, 16)
            .padding(.bottom, 4)
            .accessibilityAddTraits(.isHeader)
    }
}

/// Two outlined buttons side by side, equal width (Select all / Deselect all).
struct SettingButtonPair: View {
    let leading: String
    let trailing: String
    let onLeading: () -> Void
    let onTrailing: () -> Void

    var body: some View {
        HStack(spacing: 10) {
            Button(leading, action: onLeading)
                .buttonStyle(.ledgerSecondaryWide)
                .lineLimit(1)
            Button(trailing, action: onTrailing)
                .buttonStyle(.ledgerSecondaryWide)
                .lineLimit(1)
        }
        .controlSize(.small)
        .padding(.vertical, 12)
    }
}
