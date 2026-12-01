import SwiftUI
import UIKit

// Form pieces of the Ledger language for the logging and food screens (log
// form, entry editor, quick entry, AI meal sheet, food editor): labelled
// input rows, groups, notes and the headline those forms open with. Built
// from the foundation's tokens and blocks only.

// MARK: - Groups

/// A titled group of a ledger form: the section header on its ink rule, the
/// rows, and an optional note under them.
struct LedgerFormSection<Content: View>: View {
    let title: String
    var footer: String?
    let content: Content

    init(_ title: String, footer: String? = nil, @ViewBuilder content: () -> Content) {
        self.title = title
        self.footer = footer
        self.content = content()
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            LedgerSectionHeader(title)
            content
            if let footer, !footer.isEmpty {
                LedgerFormNote(footer)
                    .padding(.top, 10)
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
    }
}

/// A hint or status line in a form: 13 in the secondary colour (or a status
/// colour), wrapping, with an optional leading glyph.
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

// MARK: - Rows

/// The label side of a form row: 15 ink, with an optional 12 secondary caption.
struct LedgerFormLabel: View {
    let label: String
    var caption: String?

    var body: some View {
        VStack(alignment: .leading, spacing: 2) {
            Text(label)
                .ledgerType(.bodyDense)
                .foregroundStyle(Ledger.ink)
                .lineLimit(2)
            if let caption, !caption.isEmpty {
                Text(caption)
                    .ledgerType(.caption)
                    .foregroundStyle(Ledger.secondary)
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
    }
}

/// One labelled input of a ledger form: the label on the left, the control on
/// the right, a hairline below. Stacks at accessibility text sizes so the
/// control never squeezes the label.
struct LedgerFormRow<Control: View>: View {
    let label: String
    var caption: String?
    var showsDivider: Bool
    let control: Control

    @Environment(\.dynamicTypeSize) private var dynamicTypeSize

    init(
        _ label: String,
        caption: String? = nil,
        showsDivider: Bool = true,
        @ViewBuilder control: () -> Control
    ) {
        self.label = label
        self.caption = caption
        self.showsDivider = showsDivider
        self.control = control()
    }

    var body: some View {
        let layout = dynamicTypeSize.isAccessibilitySize
            ? AnyLayout(VStackLayout(alignment: .leading, spacing: 8))
            : AnyLayout(HStackLayout(alignment: .center, spacing: 12))
        layout {
            LedgerFormLabel(label: label, caption: caption)
            control
        }
        .padding(.vertical, 6)
        .frame(maxWidth: .infinity, minHeight: Ledger.Metric.fieldHeight, alignment: .leading)
        .ledgerDivider(showsDivider)
    }
}

/// A labelled choice: the current value in an outlined control with an
/// up-down chevron, opening the options as a menu.
struct LedgerMenuRow<Value: Hashable>: View {
    let label: String
    @Binding var selection: Value
    let options: [Value]
    var caption: String?
    var showsDivider: Bool
    let title: (Value) -> String

    init(
        _ label: String,
        selection: Binding<Value>,
        options: [Value],
        caption: String? = nil,
        showsDivider: Bool = true,
        title: @escaping (Value) -> String
    ) {
        self.label = label
        _selection = selection
        self.options = options
        self.caption = caption
        self.showsDivider = showsDivider
        self.title = title
    }

    var body: some View {
        LedgerFormRow(label, caption: caption, showsDivider: showsDivider) {
            LedgerMenuPicker(label: label, selection: $selection, options: options, title: title)
        }
    }
}

/// A picker drawn as `LedgerMenuValue`. The native picker inside the menu
/// keeps the checkmark on the current option and the VoiceOver behaviour.
struct LedgerMenuPicker<Value: Hashable>: View {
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
            LedgerMenuValue(text: title(selection), isNumeric: isNumeric)
        }
        .buttonStyle(.plain)
        .accessibilityLabel(label)
        .accessibilityValue(title(selection))
    }
}

/// The face of a menu choice: the value beside an up-down chevron in a
/// 36-high outlined control, inside a 44-high touch area.
struct LedgerMenuValue: View {
    let text: String
    var isNumeric = false

    @ScaledMetric(relativeTo: .subheadline) private var height: CGFloat = 36

    var body: some View {
        HStack(spacing: 6) {
            Text(text)
                .ledgerType(isNumeric ? .rowValueLarge : .bodyDense)
                .foregroundStyle(Ledger.ink)
                .lineLimit(1)
                .minimumScaleFactor(0.8)
            Image(systemName: "chevron.up.chevron.down")
                .font(.ledger(.caption2, weight: .semibold))
                .foregroundStyle(Ledger.secondary)
                .accessibilityHidden(true)
        }
        .padding(.horizontal, 12)
        .frame(minHeight: height)
        .background(Ledger.ground, in: RoundedRectangle(cornerRadius: Ledger.Radius.control, style: .continuous))
        .overlay {
            RoundedRectangle(cornerRadius: Ledger.Radius.control, style: .continuous)
                .strokeBorder(Ledger.ink, lineWidth: Ledger.Metric.rule)
        }
        .frame(minHeight: Ledger.Metric.touchTarget)
        .contentShape(Rectangle())
    }
}

/// The value of a date or time row: mono figures in a 36-high outlined chip,
/// solid ink while its picker is open below the row.
struct LedgerValueChip: View {
    let text: String
    var isActive = false

    @ScaledMetric(relativeTo: .subheadline) private var height: CGFloat = 36

    var body: some View {
        Text(text)
            .ledgerType(.rowValueLarge)
            .foregroundStyle(isActive ? Ledger.onInk : Ledger.ink)
            .lineLimit(1)
            .minimumScaleFactor(0.8)
            .padding(.horizontal, 12)
            .frame(minHeight: height)
            .background(
                isActive ? Ledger.ink : Ledger.ground,
                in: RoundedRectangle(cornerRadius: Ledger.Radius.control, style: .continuous)
            )
            .overlay {
                RoundedRectangle(cornerRadius: Ledger.Radius.control, style: .continuous)
                    .strokeBorder(Ledger.ink, lineWidth: Ledger.Metric.rule)
            }
            .frame(minHeight: Ledger.Metric.touchTarget)
    }
}

/// A labelled date: the mono date in an outlined chip that opens the
/// graphical calendar in place, the way `TimePickerRow` opens its wheels.
struct LedgerFormDateRow: View {
    let label: String
    @Binding var selection: Date
    var range: ClosedRange<Date>?
    var showsDivider: Bool

    @State private var isExpanded = false
    @Environment(\.accessibilityReduceMotion) private var reduceMotion

    init(_ label: String, selection: Binding<Date>, in range: ClosedRange<Date>? = nil, showsDivider: Bool = true) {
        self.label = label
        _selection = selection
        self.range = range
        self.showsDivider = showsDivider
    }

    private var valueText: String {
        LedgerDateText.day(selection)
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            Button {
                withAnimation(reduceMotion ? nil : .snappy) { isExpanded.toggle() }
            } label: {
                HStack(spacing: 12) {
                    LedgerFormLabel(label: label)
                    LedgerValueChip(text: valueText, isActive: isExpanded)
                }
                .padding(.vertical, 6)
                .frame(minHeight: Ledger.Metric.fieldHeight)
                .contentShape(Rectangle())
            }
            .buttonStyle(.plain)
            .accessibilityLabel(label)
            .accessibilityValue(valueText)

            if isExpanded {
                LedgerCalendar(selection: $selection, range: range)
                    .padding(.bottom, 8)
            }
        }
        .ledgerDivider(showsDivider)
    }
}

/// Dates in form chips, in the app's language rather than the region's
/// ("1 Dec 2026" / "1. Dez. 2026"), like the Ledger headers.
enum LedgerDateText {
    @MainActor
    static func day(_ date: Date) -> String {
        date.formatted(.dateTime.day().month(.abbreviated).year().locale(LedgerDateFormat.locale))
    }
}

/// The graphical date picker in ink, bounded when a range is given.
private struct LedgerCalendar: View {
    @Binding var selection: Date
    let range: ClosedRange<Date>?

    var body: some View {
        Group {
            if let range {
                DatePicker("", selection: $selection, in: range, displayedComponents: .date)
            } else {
                DatePicker("", selection: $selection, displayedComponents: .date)
            }
        }
        .datePickerStyle(.graphical)
        .labelsHidden()
        .tint(Ledger.ink)
        // Month and weekday names in the app's language, like the chip.
        .environment(\.locale, LedgerDateFormat.locale)
    }
}

/// A switch row: label (and caption) left, the Ledger switch right.
struct LedgerToggleRow: View {
    let label: String
    var caption: String?
    @Binding var isOn: Bool
    var showsDivider: Bool

    init(_ label: String, caption: String? = nil, isOn: Binding<Bool>, showsDivider: Bool = true) {
        self.label = label
        self.caption = caption
        _isOn = isOn
        self.showsDivider = showsDivider
    }

    var body: some View {
        Toggle(isOn: $isOn) {
            LedgerFormLabel(label: label, caption: caption)
        }
        .padding(.vertical, 6)
        .frame(minHeight: Ledger.Metric.fieldHeight)
        .ledgerDivider(showsDivider)
    }
}

/// Free text with its name above it: a 12 secondary caption, then the
/// outlined field. For inputs a row label would leave too narrow (name,
/// brand, notes). The caption is hidden from VoiceOver; the field carries
/// the same name as its own label.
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
                .ledgerType(.caption)
                .foregroundStyle(Ledger.secondary)
                .accessibilityHidden(true)
            LedgerFieldChrome(systemImage: systemImage) {
                field
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
    }
}

/// Multi-line free text under its own section header, as an outlined field
/// that grows between `lines` (a note, a meal description).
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
            TextField(title, text: $text, prompt: ledgerPrompt(prompt ?? title), axis: .vertical)
                .lineLimit(lines)
                .padding(.vertical, 12)
                .ledgerOutlinedField()
                .padding(.top, 12)
        }
    }
}

/// The placeholder of a Ledger text field, in the secondary colour.
@MainActor
func ledgerPrompt(_ text: String) -> Text {
    Text(text).foregroundStyle(Ledger.secondary)
}

/// The accent "+ Add …" at the end of a group (a nutrient, a label): an add
/// affordance, so it carries the accent colour. 44 high.
struct LedgerAddLabel: View {
    let title: String

    var body: some View {
        HStack(spacing: 8) {
            Image(systemName: "plus")
                .font(.ledger(.subheadline, weight: .semibold))
                .accessibilityHidden(true)
            Text(title)
                .ledgerType(.textButton)
        }
        .foregroundStyle(Ledger.accent)
        .frame(maxWidth: .infinity, minHeight: Ledger.Metric.touchTarget, alignment: .leading)
        .contentShape(Rectangle())
    }
}

// MARK: - Headline

/// The head of a log or entry form: eyebrow and title with the photo beside
/// them, the calorie figure in accent with an optional caption, and the
/// protein / carbs / fat / fiber columns. Without totals only the title shows.
struct LedgerFigureHeadline: View {
    let eyebrow: String?
    let title: String
    var imageUrl: String?
    let totals: DashboardTotals?
    var caption: String?

    @ScaledMetric(relativeTo: .title) private var imageSize: CGFloat = 56

    var body: some View {
        VStack(alignment: .leading, spacing: 18) {
            HStack(alignment: .top, spacing: 12) {
                VStack(alignment: .leading, spacing: 4) {
                    if let eyebrow, !eyebrow.isEmpty {
                        Text(eyebrow)
                            .ledgerType(.eyebrow)
                            .foregroundStyle(Ledger.secondary)
                            .lineLimit(2)
                    }
                    LedgerTitle(title)
                }
                .frame(maxWidth: .infinity, alignment: .leading)
                if let imageUrl, !imageUrl.isEmpty {
                    FoodImageView(imageUrl: imageUrl)
                        .frame(width: imageSize, height: imageSize)
                        .clipShape(RoundedRectangle(cornerRadius: Ledger.Radius.control, style: .continuous))
                        .accessibilityHidden(true)
                }
            }
            if let totals {
                VStack(alignment: .leading, spacing: 16) {
                    LedgerHeroNumber(
                        value: MacroFormat.kcal(totals.calories),
                        unit: "kcal",
                        type: .figure,
                        leadingCaption: caption
                    )
                    LedgerMacroColumns(columns: columns(totals), spacing: 2)
                }
            }
        }
    }

    private func columns(_ totals: DashboardTotals) -> [LedgerMacroColumn] {
        [
            column("protein", L10n.protein, totals.protein),
            column("carbs", L10n.carbs, totals.carbs),
            column("fat", L10n.fat, totals.fat),
            column("fiber", L10n.fiber, totals.fiber),
        ]
    }

    private func column(_ id: String, _ name: String, _ grams: Double) -> LedgerMacroColumn {
        LedgerMacroColumn(id: id, label: name, value: MacroFormat.nutrient(grams), suffix: " g")
    }
}

/// The top line of a sheet whose title sits in its headline: Close on the
/// left, the sheet's own actions on the right (the food detail's layout).
struct LedgerSheetTopBar<Actions: View>: View {
    let onClose: () -> Void
    let actions: Actions

    init(onClose: @escaping () -> Void, @ViewBuilder actions: () -> Actions) {
        self.onClose = onClose
        self.actions = actions()
    }

    var body: some View {
        HStack(spacing: 4) {
            Button(L10n.close, action: onClose)
                .buttonStyle(.ledgerQuiet)
            Spacer(minLength: 8)
            actions
        }
    }
}

extension LedgerSheetTopBar where Actions == EmptyView {
    init(onClose: @escaping () -> Void) {
        self.init(onClose: onClose) { EmptyView() }
    }
}

// MARK: - Swipe actions

/// Fills for swipe actions. The system draws their labels in white in both
/// appearances, so the fills keep the light-mode token values, which carry
/// white text at 4.5:1 or better; the dark-mode tokens are too light for it.
@MainActor
enum LedgerSwipe {
    static var destructive: Color {
        lightValue(Ledger.UI.destructive)
    }

    static var neutral: Color {
        lightValue(Ledger.UI.secondary)
    }

    private static func lightValue(_ color: UIColor) -> Color {
        Color(uiColor: color.resolvedColor(with: UITraitCollection(userInterfaceStyle: .light)))
    }
}

// MARK: - Camera surfaces

extension View {
    /// Camera and photo screens are dark whatever the appearance setting: the
    /// tokens resolve to their dark values over the picture.
    func ledgerCameraAppearance() -> some View {
        environment(\.colorScheme, .dark)
    }

    /// The navigation bar of a photo screen: the dark ground behind it, light
    /// bar text and a light status bar, whatever the appearance setting.
    func ledgerCameraNavigationBar() -> some View {
        toolbarBackground(Ledger.ground, for: .navigationBar)
            .toolbarBackground(.visible, for: .navigationBar)
            .toolbarColorScheme(.dark, for: .navigationBar)
            .environment(\.colorScheme, .dark)
    }

    /// A Ledger panel over a camera picture: the (dark) ground behind the
    /// content, nearly opaque, radius 12.
    func ledgerCameraPanel() -> some View {
        padding(.horizontal, 16)
            .padding(.vertical, 14)
            .background(
                Ledger.ground.opacity(0.9),
                in: RoundedRectangle(cornerRadius: Ledger.Radius.large, style: .continuous)
            )
    }
}
