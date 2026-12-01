import SwiftUI
import TipKit

// Ledger rows for forms and sheets that the foundation's building blocks do
// not cover yet: a date row and a time row that open their pickers in place,
// a row that opens a menu of choices, a label beside an outlined input, chart
// legend keys and the small swatch that ties a row to a segment. Used by the
// body-tracking screens (weight, sleep, fasting, supplements, calendar) and
// the insights overview; Android has the same rows under the same names
// where it has them (`ChoiceRow`, `LedgerDateRow`, `ShadeSwatch`).

// MARK: - Screen chrome

extension View {
    /// A screen that can be a tab root and also be pushed (from Settings or
    /// the dashboard) or shown in a sheet: as a root it hides the navigation
    /// bar and draws a `LedgerScreenHeader` instead; pushed or presented it
    /// keeps the native bar, so the back button and the swipe back stay.
    /// `isRoot` is `!isPresented`, read outside the screen's own stack.
    func ledgerNavigationBar(isRoot: Bool) -> some View {
        toolbar(isRoot ? .hidden : .automatic, for: .navigationBar)
    }

    /// TipKit tips on the raised fill with the large radius and ink actions,
    /// the one filled block on a ledger screen.
    func ledgerTip() -> some View {
        tipBackground(Ledger.raised)
            .tipCornerRadius(Ledger.Radius.large)
            .tint(Ledger.ink)
    }

    /// Sheet ground behind the content and under the sheet's own corners.
    func ledgerSheetBackground() -> some View {
        ledgerScreenBackground()
            .presentationBackground(Ledger.ground)
    }

    /// A block of a ledger `List` (screen header, figure, chart, section
    /// header) as one row: screen padding, no separator, `top` space above.
    func ledgerBlockRow(top: CGFloat = 22) -> some View {
        padding(.top, top)
            .ledgerListRow()
            .listRowSeparator(.hidden)
    }
}

// MARK: - Tab bar clearance

/// The Ledger tab bar is drawn by `ContentView` in a `safeAreaInset` on the
/// `TabView`, which does not reach the tabs' content: a scroll view inside a
/// tab (root or pushed) ends behind the bar, and a `safeAreaInset` bar of
/// its own sits under it. Lists and scroll views in the tabs end with this
/// much extra room so their last rows can scroll clear of the bar.
enum LedgerTabBarClearance {
    /// Hairline, 7 + 52 + 7 of the bar's row, a little air.
    static let height: CGFloat = 72
    /// The end of a screen's content: the usual 24 plus the bar.
    static let screenEnd: CGFloat = 24 + height
}

extension View {
    /// The last row of a ledger `List` in a tab: empty room the height of the
    /// tab bar plus the usual end space.
    func ledgerListEnd() -> some View {
        frame(height: LedgerTabBarClearance.screenEnd)
            .ledgerBlockRow(top: 0)
            .accessibilityHidden(true)
    }
}

// MARK: - Day label

/// Dates in the app's language (`LedgerDateFormat.locale`) rather than the
/// device's, so a German app does not print "December".
@MainActor
enum LedgerDayLabel {
    /// "Today", "Yesterday" or the date of a "yyyy-MM-dd" day.
    static func text(for isoDay: String) -> String {
        if isoDay == DateFormatting.today { return L10n.today }
        if isoDay == DateFormatting.isoDay(daysBefore: 1) { return L10n.yesterday }
        guard let day = DateFormatting.date(from: isoDay) else { return isoDay }
        return medium(day)
    }

    /// "30 Nov 2026" / "30. Nov. 2026".
    static func medium(_ day: Date) -> String {
        day.formatted(.dateTime.day().month(.abbreviated).year().locale(LedgerDateFormat.locale))
    }

    /// The date of a "yyyy-MM-dd" day, or the string itself when it does not parse.
    static func medium(isoDay: String) -> String {
        DateFormatting.date(from: isoDay).map { medium($0) } ?? isoDay
    }

    /// "December 2026" / "Dezember 2026".
    static func monthYear(_ month: Date) -> String {
        month.formatted(.dateTime.month(.wide).year().locale(LedgerDateFormat.locale))
    }

    /// Chart axis dates, "2 Nov" / "2. Nov.". Read it outside the chart
    /// builder and pass it to `AxisValueLabel(format:)`.
    static var axisDateFormat: Date.FormatStyle {
        .dateTime.day().month(.abbreviated).locale(LedgerDateFormat.locale)
    }
}

// MARK: - Check box

/// The Ledger check: a 1.5 ink outlined square that fills with ink and an
/// on-ink check when on. A graphic only; the row around it is the control.
struct LedgerCheckbox: View {
    let isOn: Bool

    @ScaledMetric(relativeTo: .body) private var size: CGFloat = 22

    var body: some View {
        RoundedRectangle(cornerRadius: 5, style: .continuous)
            .fill(isOn ? Ledger.ink : Ledger.ground)
            .overlay {
                RoundedRectangle(cornerRadius: 5, style: .continuous)
                    .strokeBorder(Ledger.ink, lineWidth: Ledger.Metric.rule)
            }
            .overlay {
                if isOn {
                    Image(systemName: "checkmark")
                        .font(.system(size: size * 0.55, weight: .bold))
                        .foregroundStyle(Ledger.onInk)
                }
            }
            .frame(width: size, height: size)
            .accessibilityHidden(true)
    }
}

// MARK: - Choice row

/// Label left, the chosen value right with an up-down chevron; tapping opens
/// the native menu of choices with a check on the current one.
struct LedgerChoiceRow<Value: Hashable>: View {
    let label: String
    @Binding var selection: Value
    let options: [Value]
    let title: (Value) -> String
    var valueType: LedgerType = .bodyDense

    @ScaledMetric(relativeTo: .subheadline) private var minHeight: CGFloat = 48

    var body: some View {
        Menu {
            Picker(label, selection: $selection) {
                ForEach(options, id: \.self) { option in
                    Text(title(option)).tag(option)
                }
            }
        } label: {
            HStack(spacing: 10) {
                Text(label)
                    .ledgerType(.bodyDense)
                    .foregroundStyle(Ledger.ink)
                    .lineLimit(2)
                    .frame(maxWidth: .infinity, alignment: .leading)
                Text(title(selection))
                    .ledgerType(valueType)
                    .foregroundStyle(Ledger.ink)
                    .lineLimit(1)
                    .minimumScaleFactor(0.8)
                Image(systemName: "chevron.up.chevron.down")
                    .font(.ledger(.caption, weight: .semibold))
                    .foregroundStyle(Ledger.secondary)
                    .accessibilityHidden(true)
            }
            .frame(minHeight: minHeight)
            .contentShape(Rectangle())
        }
        .buttonStyle(.ledgerPress)
        .accessibilityLabel(label)
        .accessibilityValue(title(selection))
    }
}

// MARK: - Date row

/// Label left, the date in mono right with a calendar glyph; tapping opens
/// the graphical calendar below the row (and closes it again).
struct LedgerDateRow: View {
    let label: String
    @Binding var selection: Date
    var range: ClosedRange<Date> = DateFormatting.entryDateRange

    @State private var isExpanded = false
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @ScaledMetric(relativeTo: .subheadline) private var minHeight: CGFloat = 48

    private var valueText: String {
        LedgerDayLabel.medium(selection)
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            Button {
                withAnimation(reduceMotion ? nil : .snappy) { isExpanded.toggle() }
            } label: {
                HStack(spacing: 10) {
                    Text(label)
                        .ledgerType(.bodyDense)
                        .foregroundStyle(Ledger.ink)
                        .lineLimit(2)
                        .frame(maxWidth: .infinity, alignment: .leading)
                    Text(valueText)
                        .ledgerType(.rowValueLarge)
                        .foregroundStyle(isExpanded ? Ledger.accent : Ledger.ink)
                        .lineLimit(1)
                    Image(systemName: "calendar")
                        .font(.ledger(.subheadline))
                        .foregroundStyle(Ledger.secondary)
                        .accessibilityHidden(true)
                }
                .frame(minHeight: minHeight)
                .contentShape(Rectangle())
            }
            .buttonStyle(.ledgerPress)
            .accessibilityLabel(label)
            .accessibilityValue(valueText)
            .accessibilityHint(isExpanded ? L10n.collapse : L10n.expand)

            if isExpanded {
                DatePicker(label, selection: $selection, in: range, displayedComponents: .date)
                    .datePickerStyle(.graphical)
                    .labelsHidden()
                    .tint(Ledger.ink)
                    .padding(.bottom, 8)
            }
        }
    }
}

// MARK: - Time row

/// `TimePickerRow` in the Ledger look: label left, the time (optionally with
/// its day) in mono right; tapping opens hour and minute wheels below the row.
/// The wheels write each field straight into the binding (see `TimePickerRow`
/// for why the system wheel is not used for the clock).
struct LedgerTimePickerRow: View {
    private let label: String?
    @Binding private var selection: Date
    private let caption: String?
    private let range: ClosedRange<Date>?
    private let components: DatePickerComponents

    @State private var isExpanded = false
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @ScaledMetric(relativeTo: .subheadline) private var minHeight: CGFloat = 48

    init(
        _ label: String? = nil,
        selection: Binding<Date>,
        caption: String? = nil,
        in range: ClosedRange<Date>? = nil,
        displayedComponents components: DatePickerComponents = .hourAndMinute
    ) {
        self.label = label
        _selection = selection
        self.caption = caption
        self.range = range
        self.components = components
    }

    private var valueText: String {
        guard components.contains(.date) else { return DateFormatting.timeString(from: selection) }
        return "\(LedgerDayLabel.medium(selection)) \(DateFormatting.timeString(from: selection))"
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            Button {
                withAnimation(reduceMotion ? nil : .snappy) { isExpanded.toggle() }
            } label: {
                LedgerTimePickerRowLabel(
                    label: label,
                    caption: caption,
                    value: valueText,
                    isExpanded: isExpanded,
                    minHeight: minHeight
                )
            }
            .buttonStyle(.ledgerPress)
            .accessibilityLabel(label ?? valueText)
            .accessibilityValue(valueText)
            .accessibilityHint(isExpanded ? L10n.collapse : L10n.expand)

            if isExpanded {
                VStack(spacing: 0) {
                    if components.contains(.date) {
                        dayPicker
                    }
                    LedgerClockWheels(hour: hourBinding, minute: minuteBinding)
                }
                .frame(maxWidth: .infinity)
            }
        }
    }

    private var clock: DateComponents {
        Calendar.current.dateComponents([.hour, .minute], from: selection)
    }

    private func commit(_ value: Date) {
        guard let range else {
            selection = value
            return
        }
        selection = min(max(value, range.lowerBound), range.upperBound)
    }

    private var hourBinding: Binding<Int> {
        Binding(
            get: { clock.hour ?? 0 },
            set: { commit(DateFormatting.replacingClock(of: selection, hour: $0)) }
        )
    }

    private var minuteBinding: Binding<Int> {
        Binding(
            get: { clock.minute ?? 0 },
            set: { commit(DateFormatting.replacingClock(of: selection, minute: $0)) }
        )
    }

    private var dayBinding: Binding<Date> {
        Binding(
            get: { selection },
            set: { commit(DateFormatting.replacingDay(of: selection, with: $0)) }
        )
    }

    private var dayPicker: some View {
        DatePicker(
            "",
            selection: dayBinding,
            in: range ?? DateFormatting.entryDateRange,
            displayedComponents: .date
        )
        .datePickerStyle(.wheel)
        .labelsHidden()
    }
}

private struct LedgerTimePickerRowLabel: View {
    let label: String?
    let caption: String?
    let value: String
    let isExpanded: Bool
    let minHeight: CGFloat

    var body: some View {
        HStack(spacing: 10) {
            if let label {
                VStack(alignment: .leading, spacing: 2) {
                    Text(label)
                        .ledgerType(.bodyDense)
                        .foregroundStyle(Ledger.ink)
                        .lineLimit(2)
                    if let caption {
                        Text(caption)
                            .ledgerType(.label)
                            .foregroundStyle(Ledger.secondary)
                    }
                }
                .frame(maxWidth: .infinity, alignment: .leading)
            }
            Text(value)
                .ledgerType(.rowValueLarge)
                .foregroundStyle(isExpanded ? Ledger.accent : Ledger.ink)
                .lineLimit(1)
                .minimumScaleFactor(0.8)
            Image(systemName: "clock")
                .font(.ledger(.subheadline))
                .foregroundStyle(Ledger.secondary)
                .accessibilityHidden(true)
            if label == nil { Spacer(minLength: 0) }
        }
        .frame(minHeight: minHeight)
        .contentShape(Rectangle())
    }
}

/// Hour and minute wheels with mono rows, the colon between them.
struct LedgerClockWheels: View {
    @Binding var hour: Int
    @Binding var minute: Int

    var body: some View {
        HStack(spacing: 0) {
            Picker("", selection: $hour) {
                ForEach(0 ..< 24, id: \.self) { value in
                    Text(String(format: "%02d", value))
                        .ledgerType(.valueLarge)
                        .tag(value)
                }
            }
            .pickerStyle(.wheel)
            .labelsHidden()
            .frame(maxWidth: .infinity)
            .clipped()

            Text(":")
                .ledgerType(.valueLarge)
                .foregroundStyle(Ledger.secondary)
                .accessibilityHidden(true)

            Picker("", selection: $minute) {
                ForEach(0 ..< 60, id: \.self) { value in
                    Text(String(format: "%02d", value))
                        .ledgerType(.valueLarge)
                        .tag(value)
                }
            }
            .pickerStyle(.wheel)
            .labelsHidden()
            .frame(maxWidth: .infinity)
            .clipped()
        }
        .frame(height: 150)
    }
}

// MARK: - Input row

/// Label left, an outlined input right (36 high, 1.5 ink outline).
struct LedgerInputRow<Field: View>: View {
    let label: String
    var fieldWidth: CGFloat = 104
    @ViewBuilder let field: Field

    @ScaledMetric(relativeTo: .body) private var scale: CGFloat = 1

    var body: some View {
        HStack(spacing: 12) {
            Text(label)
                .ledgerType(.bodyDense)
                .foregroundStyle(Ledger.ink)
                .lineLimit(2)
                .frame(maxWidth: .infinity, alignment: .leading)
            LedgerFieldChrome {
                field
            }
            .controlSize(.small)
            .frame(width: fieldWidth * scale)
        }
        .padding(.vertical, 8)
    }
}

// MARK: - Legend and swatch

/// One key of a chart legend: the mark it stands for, then its label.
struct LedgerLegendKey: View {
    enum Mark {
        case dot
        case line
        case dashed
        case bar
    }

    let mark: Mark
    let label: String
    var tint: Color = Ledger.ink

    var body: some View {
        HStack(spacing: 6) {
            swatch
                .frame(width: 16, height: 10)
                .accessibilityHidden(true)
            Text(label)
                .ledgerType(.label)
                .foregroundStyle(Ledger.secondary)
                .lineLimit(1)
                .minimumScaleFactor(0.8)
        }
    }

    @ViewBuilder
    private var swatch: some View {
        switch mark {
        case .dot:
            Circle().fill(tint).frame(width: 6, height: 6)
        case .line:
            Capsule().fill(tint).frame(height: 2)
        case .dashed:
            LedgerDashedLine()
                .stroke(tint, style: StrokeStyle(lineWidth: 1.5, dash: [4, 3]))
                .frame(height: 2)
        case .bar:
            RoundedRectangle(cornerRadius: Ledger.Radius.segment, style: .continuous)
                .fill(tint)
                .frame(width: 8, height: 10)
        }
    }
}

/// A horizontal line through the middle of its frame, for dashed keys.
struct LedgerDashedLine: Shape {
    func path(in rect: CGRect) -> Path {
        var path = Path()
        path.move(to: CGPoint(x: rect.minX, y: rect.midY))
        path.addLine(to: CGPoint(x: rect.maxX, y: rect.midY))
        return path
    }
}

/// The small square that ties a ledger row to its segment of a split bar or
/// its colour on a chart; `outlined` draws only a frame (a "no data" key).
struct LedgerSwatch: View {
    var tint: Color = Ledger.ink
    var outlined = false

    @ScaledMetric(relativeTo: .footnote) private var size: CGFloat = 10

    var body: some View {
        RoundedRectangle(cornerRadius: Ledger.Radius.segment, style: .continuous)
            .fill(outlined ? Color.clear : tint)
            .overlay {
                if outlined {
                    RoundedRectangle(cornerRadius: Ledger.Radius.segment, style: .continuous)
                        .strokeBorder(Ledger.tertiary, lineWidth: Ledger.Metric.hairline)
                }
            }
            .frame(width: size, height: size)
            .accessibilityHidden(true)
    }
}

/// Steps of ink for series that have no colour of their own (meals in a split
/// bar, heatmap steps): 0 is solid ink, each further step lighter.
func ledgerInkShade(_ index: Int) -> Color {
    switch index {
    case 0: Ledger.ink
    case 1: Ledger.ink.opacity(0.62)
    case 2: Ledger.ink.opacity(0.36)
    case 3: Ledger.ink.opacity(0.18)
    default: Ledger.ink.opacity(max(0.18 - 0.03 * Double(index - 3), 0.08))
    }
}

// MARK: - Sub-label

/// A small secondary eyebrow that opens a sub-block inside a section.
struct LedgerSubLabel: View {
    let text: String

    init(_ text: String) {
        self.text = text
    }

    var body: some View {
        Text(text)
            .ledgerType(.eyebrow)
            .foregroundStyle(Ledger.secondary)
            .frame(maxWidth: .infinity, alignment: .leading)
            .accessibilityAddTraits(.isHeader)
    }
}
