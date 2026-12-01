import SwiftUI
import UIKit

// Form rows in the Ledger look, for edit and log sheets: a label on the left
// with a compact outlined input, a full-width field under its label, a menu
// picker, a date that opens a calendar in place, an accent "add" row and the
// remove badge on a photo.

/// Label (and an optional caption) on the left, a compact outlined input on
/// the right. Give numeric fields a mono style inside the closure.
struct LedgerInputRow<Field: View>: View {
    let label: String
    var caption: String?
    var fieldWidth: CGFloat?
    let field: Field

    @ScaledMetric(relativeTo: .body) private var scale: CGFloat = 1

    init(_ label: String, caption: String? = nil, fieldWidth: CGFloat? = nil, @ViewBuilder field: () -> Field) {
        self.label = label
        self.caption = caption
        self.fieldWidth = fieldWidth
        self.field = field()
    }

    var body: some View {
        HStack(alignment: .center, spacing: 12) {
            VStack(alignment: .leading, spacing: 2) {
                Text(label)
                    .ledgerType(.bodyDense)
                    .foregroundStyle(Ledger.ink)
                    .fixedSize(horizontal: false, vertical: true)
                if let caption, !caption.isEmpty {
                    Text(caption)
                        .ledgerType(.label)
                        .foregroundStyle(Ledger.secondary)
                        .fixedSize(horizontal: false, vertical: true)
                }
            }
            .frame(maxWidth: .infinity, alignment: .leading)
            LedgerFieldChrome { field }
                .controlSize(.small)
                .frame(width: fieldWidth.map { $0 * scale })
        }
        .padding(.vertical, 8)
        .frame(minHeight: Ledger.Metric.rowHeight)
    }
}

/// A full-width outlined field under a small label: names, notes, step text.
struct LedgerFieldStack<Field: View>: View {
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
                .ledgerType(.labelMedium)
                .foregroundStyle(Ledger.secondary)
                .accessibilityHidden(true)
            LedgerFieldChrome(systemImage: systemImage) { field }
        }
        .padding(.vertical, 8)
    }
}

/// A row whose value is chosen from a menu: label left, the current choice and
/// up/down chevrons right. The menu itself is the system's.
struct LedgerMenuPickerRow<Value: Hashable>: View {
    let label: String
    @Binding var selection: Value
    let options: [Value]
    let title: (Value) -> String

    var body: some View {
        HStack(spacing: 12) {
            Text(label)
                .ledgerType(.bodyDense)
                .foregroundStyle(Ledger.ink)
                .frame(maxWidth: .infinity, alignment: .leading)
            Menu {
                Picker(label, selection: $selection) {
                    ForEach(options, id: \.self) { option in
                        Text(title(option)).tag(option)
                    }
                }
            } label: {
                HStack(spacing: 6) {
                    Text(title(selection))
                        .ledgerType(.bodyDense)
                        .foregroundStyle(Ledger.ink)
                        .lineLimit(1)
                    Image(systemName: "chevron.up.chevron.down")
                        .font(.ledger(.caption, weight: .semibold))
                        .foregroundStyle(Ledger.secondary)
                        .accessibilityHidden(true)
                }
                .frame(minHeight: Ledger.Metric.touchTarget)
                .contentShape(Rectangle())
            }
            .buttonStyle(.ledgerPress)
            .accessibilityLabel(label)
            .accessibilityValue(title(selection))
        }
        .frame(minHeight: Ledger.Metric.rowHeight)
    }
}

/// A date row: label left, the day in mono right; a tap opens the calendar
/// under the row, tinted ink, and a second tap closes it.
struct LedgerDateRow: View {
    let label: String
    @Binding var selection: Date
    var range: ClosedRange<Date>?

    @State private var isExpanded = false
    @Environment(\.accessibilityReduceMotion) private var reduceMotion

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            Button {
                withAnimation(reduceMotion ? nil : .snappy(duration: 0.25)) {
                    isExpanded.toggle()
                }
            } label: {
                HStack(spacing: 8) {
                    Text(label)
                        .ledgerType(.bodyDense)
                        .foregroundStyle(Ledger.ink)
                        .frame(maxWidth: .infinity, alignment: .leading)
                    Text(L10n.dayLabel(selection))
                        .ledgerType(.rowValueLarge)
                        .foregroundStyle(Ledger.ink)
                        .lineLimit(1)
                    Image(systemName: "chevron.down")
                        .font(.ledger(.caption, weight: .semibold))
                        .foregroundStyle(Ledger.secondary)
                        .rotationEffect(.degrees(isExpanded ? 180 : 0))
                        .accessibilityHidden(true)
                }
                .frame(minHeight: Ledger.Metric.touchTarget)
                .contentShape(Rectangle())
            }
            .buttonStyle(.ledgerPress)
            .accessibilityLabel(label)
            .accessibilityValue(DateFormatting.displayString(from: selection))
            .accessibilityAddTraits(isExpanded ? .isSelected : [])

            if isExpanded {
                calendar
                    .datePickerStyle(.graphical)
                    .labelsHidden()
                    .tint(Ledger.ink)
                    .padding(.bottom, 8)
            }
        }
    }

    @ViewBuilder
    private var calendar: some View {
        if let range {
            DatePicker(label, selection: $selection, in: range, displayedComponents: .date)
        } else {
            DatePicker(label, selection: $selection, displayedComponents: .date)
        }
    }
}

/// The label of an "add" row: an accent plus and ink text, 44 high.
struct LedgerAddRowLabel: View {
    let title: String
    var systemImage = "plus"

    @Environment(\.isEnabled) private var isEnabled
    @ScaledMetric(relativeTo: .body) private var glyph: CGFloat = 17

    var body: some View {
        HStack(spacing: 10) {
            Image(systemName: systemImage)
                .font(.system(size: glyph, weight: .semibold))
                .foregroundStyle(isEnabled ? Ledger.accent : Ledger.tertiary)
                .frame(minWidth: 20)
                .accessibilityHidden(true)
            Text(title)
                .ledgerType(.bodyDense)
                .foregroundStyle(isEnabled ? Ledger.ink : Ledger.tertiary)
            Spacer(minLength: 0)
        }
        .frame(minHeight: Ledger.Metric.touchTarget)
        .contentShape(Rectangle())
    }
}

/// The remove badge on the corner of an attached photo: an ink disc with an
/// on-ink cross, inside a 44 point target that grows inwards from the corner.
struct LedgerPhotoRemoveButton: View {
    let accessibilityLabel: String
    var accessibilityHint: String?
    let action: () -> Void

    @ScaledMetric(relativeTo: .body) private var disc: CGFloat = 24

    var body: some View {
        Button(role: .destructive, action: action) {
            Image(systemName: "xmark")
                .font(.system(size: disc * 0.45, weight: .bold))
                .foregroundStyle(Ledger.onInk)
                .frame(width: disc, height: disc)
                .background(Ledger.ink, in: Circle())
                .padding(6)
                .frame(width: Ledger.Metric.touchTarget, height: Ledger.Metric.touchTarget, alignment: .topTrailing)
                .contentShape(Rectangle())
        }
        .buttonStyle(.ledgerPress)
        .accessibilityLabel(accessibilityLabel)
        .accessibilityHint(accessibilityHint ?? "")
    }
}

/// A short status line in the Ledger type: an optional glyph and text in one
/// colour, no fill. Replaces tinted capsules ("New", "Ready for review").
struct LedgerStatusText: View {
    let text: String
    var systemImage: String?
    var tint: Color = Ledger.secondary

    var body: some View {
        HStack(spacing: 5) {
            if let systemImage {
                Image(systemName: systemImage)
                    .font(.ledger(.caption, weight: .semibold))
                    .accessibilityHidden(true)
            }
            Text(text)
                .ledgerType(.captionStrong)
                .lineLimit(2)
        }
        .foregroundStyle(tint)
        .accessibilityElement(children: .combine)
    }
}

extension Color {
    /// A colour token as it looks in light mode, in both modes. For fills the
    /// system draws white text and glyphs on (swipe actions), where the dark
    /// mode tokens are too light to carry them.
    @MainActor
    static func ledgerFill(_ token: UIColor) -> Color {
        Color(uiColor: token.resolvedColor(with: UITraitCollection(userInterfaceStyle: .light)))
    }
}

extension View {
    /// A `List` row of a Ledger form: ground, hairline separator, 24 to the
    /// sides like the screen, and some air above and below the input.
    func ledgerFormListRow(top: CGFloat = 4, bottom: CGFloat = 4) -> some View {
        listRowInsets(EdgeInsets(
            top: top,
            leading: Ledger.Metric.screenPadding,
            bottom: bottom,
            trailing: Ledger.Metric.screenPadding
        ))
        .listRowBackground(Ledger.ground)
        .listRowSeparatorTint(Ledger.hairline)
        .alignmentGuide(.listRowSeparatorLeading) { _ in 0 }
        .alignmentGuide(.listRowSeparatorTrailing) { dimensions in
            dimensions[.trailing]
        }
    }

    /// A Ledger section header as the first row of a `List` section (a real
    /// section header would float in a plain list).
    func ledgerListHeaderRow(top: CGFloat = 22) -> some View {
        listRowInsets(EdgeInsets(
            top: top,
            leading: Ledger.Metric.screenPadding,
            bottom: 0,
            trailing: Ledger.Metric.screenPadding
        ))
        .listRowBackground(Ledger.ground)
        .listRowSeparator(.hidden)
    }

    /// Secondary text under a group of rows (what a form footer was).
    func ledgerListNoteRow() -> some View {
        listRowInsets(EdgeInsets(
            top: 6,
            leading: Ledger.Metric.screenPadding,
            bottom: 6,
            trailing: Ledger.Metric.screenPadding
        ))
        .listRowBackground(Ledger.ground)
        .listRowSeparator(.hidden)
    }
}

/// Secondary caption text for notes under a group.
struct LedgerNote: View {
    let text: String
    var tint: Color = Ledger.secondary

    init(_ text: String, tint: Color = Ledger.secondary) {
        self.text = text
        self.tint = tint
    }

    var body: some View {
        Text(text)
            .ledgerType(.label)
            .foregroundStyle(tint)
            .frame(maxWidth: .infinity, alignment: .leading)
            .fixedSize(horizontal: false, vertical: true)
    }
}
