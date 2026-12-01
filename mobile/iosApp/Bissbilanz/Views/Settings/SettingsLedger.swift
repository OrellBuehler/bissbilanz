import SwiftUI

// The settings flavour of the Ledger form rows (`Components/Ledger/
// LedgerFormRows.swift`): rows that open another screen, act in place or leave
// the app, all on the shared row frame, label and mark. Mirrors Android's
// `ui/components/SettingsLedger.kt`; the names match where practical.

enum SettingsMetric {
    /// A settings row: the height of every form row.
    static let rowHeight: CGFloat = Ledger.Metric.formRowHeight
    /// Between the groups of a settings screen.
    static let groupGap: CGFloat = 30
}

/// A row that opens another screen: label left, an optional value (mono when
/// it is a count) and a quiet chevron right, hairline below.
struct SettingNavRow<Destination: View>: View {
    let label: String
    var supportingText: String?
    var value: String?
    var isNumeric = false
    var divider: Bool?
    let destination: Destination

    init(
        _ label: String,
        supportingText: String? = nil,
        value: String? = nil,
        isNumeric: Bool = false,
        divider: Bool? = nil,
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
            LedgerRowFrame(divider: divider) {
                HStack(spacing: 12) {
                    LedgerRowLabel(label: label, supportingText: supportingText)
                    if let value, !value.isEmpty {
                        LedgerRowValue(text: value, isNumeric: isNumeric)
                    }
                    LedgerRowMark()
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
    var divider: Bool?
    let action: () -> Void

    init(
        _ label: String,
        supportingText: String? = nil,
        role: ButtonRole? = nil,
        systemImage: String? = nil,
        isBusy: Bool = false,
        divider: Bool? = nil,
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
            LedgerRowFrame(divider: divider) {
                HStack(spacing: 12) {
                    LedgerRowLabel(
                        label: label,
                        supportingText: supportingText,
                        color: role == .destructive ? Ledger.destructive : Ledger.ink
                    )
                    if isBusy {
                        ProgressView()
                            .controlSize(.small)
                    } else if let systemImage {
                        LedgerRowMark(systemImage: systemImage)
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
    var divider: Bool?

    init(_ label: String, destination: URL, divider: Bool? = nil) {
        self.label = label
        self.destination = destination
        self.divider = divider
    }

    var body: some View {
        Link(destination: destination) {
            LedgerRowFrame(divider: divider) {
                HStack(spacing: 12) {
                    LedgerRowLabel(label: label)
                    LedgerRowMark(systemImage: "arrow.up.right")
                }
            }
        }
        .buttonStyle(.ledgerPress)
    }
}

/// A switch bound to a setting SwiftUI does not observe (a static wrapper
/// around `UserDefaults`): mirrored in state so the drawn switch follows taps.
struct SettingMirroredToggleRow: View {
    let label: String
    var supportingText: String?
    let read: () -> Bool
    let write: (Bool) -> Void
    var divider: Bool?

    @State private var mirror: Bool?

    init(
        _ label: String,
        supportingText: String? = nil,
        divider: Bool? = nil,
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
        LedgerToggleRow(label, supportingText: supportingText, isOn: Binding(
            get: { mirror ?? read() },
            set: { newValue in
                mirror = newValue
                write(newValue)
            }
        ), divider: divider)
    }
}

/// The sub-heading inside a settings group ("Minerals"), with the room above
/// and below it that the settings groups use.
struct SettingSubheader: View {
    let text: String

    init(_ text: String) {
        self.text = text
    }

    var body: some View {
        LedgerSubLabel(text)
            .padding(.top, 16)
            .padding(.bottom, 4)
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
