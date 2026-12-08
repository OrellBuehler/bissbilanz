import SwiftUI

// MARK: - Screen header

/// Eyebrow line (date, range or context such as "Log to") above a 22 title,
/// with trailing 44 × 44 icon buttons or text buttons. Replaces the navigation
/// bar on a root screen (hide the bar with `.toolbar(.hidden, for: .navigationBar)`).
struct LedgerScreenHeader<TitleContent: View, Trailing: View>: View {
    let eyebrow: String?
    let titleContent: TitleContent
    let trailing: Trailing

    init(
        eyebrow: String?,
        @ViewBuilder titleContent: () -> TitleContent,
        @ViewBuilder trailing: () -> Trailing
    ) {
        self.eyebrow = eyebrow
        self.titleContent = titleContent()
        self.trailing = trailing()
    }

    var body: some View {
        HStack(alignment: .center, spacing: 8) {
            VStack(alignment: .leading, spacing: 2) {
                if let eyebrow {
                    Text(eyebrow)
                        .ledgerType(.eyebrow)
                        .foregroundStyle(Ledger.secondary)
                        .lineLimit(1)
                        .minimumScaleFactor(0.8)
                }
                titleContent
            }
            .frame(maxWidth: .infinity, alignment: .leading)
            HStack(spacing: 4) {
                trailing
            }
        }
        // As tall as the icon buttons it may hold, so a title sits at the same
        // height on every screen, with or without actions beside it.
        .frame(minHeight: Ledger.Metric.touchTarget)
    }
}

extension LedgerScreenHeader where TitleContent == LedgerTitle {
    init(eyebrow: String? = nil, title: String, @ViewBuilder trailing: () -> Trailing) {
        self.init(eyebrow: eyebrow, titleContent: { LedgerTitle(title) }, trailing: trailing)
    }
}

extension LedgerScreenHeader where TitleContent == LedgerTitle, Trailing == EmptyView {
    init(eyebrow: String? = nil, title: String) {
        self.init(eyebrow: eyebrow, titleContent: { LedgerTitle(title) }, trailing: { EmptyView() })
    }
}

/// A screen title in the Ledger title style, marked as a header.
struct LedgerTitle: View {
    let text: String
    var type: LedgerType = .title

    init(_ text: String, type: LedgerType = .title) {
        self.text = text
        self.type = type
    }

    var body: some View {
        Text(text)
            .ledgerType(type)
            .foregroundStyle(Ledger.ink)
            .lineLimit(2)
            .minimumScaleFactor(0.8)
            .accessibilityAddTraits(.isHeader)
    }
}

// MARK: - Section header

/// Eyebrow text left, optional total or status right, 8 below, then a 1.5 ink
/// rule. The head of every ledger group.
struct LedgerSectionHeader<Trailing: View>: View {
    let title: String
    let trailing: Trailing

    init(_ title: String, @ViewBuilder trailing: () -> Trailing) {
        self.title = title
        self.trailing = trailing()
    }

    var body: some View {
        VStack(spacing: 0) {
            HStack(alignment: .firstTextBaseline, spacing: 8) {
                Text(title)
                    .ledgerType(.eyebrow)
                    .foregroundStyle(Ledger.ink)
                    .lineLimit(2)
                    .accessibilityAddTraits(.isHeader)
                Spacer(minLength: 8)
                trailing
            }
            .padding(.bottom, 8)
            Rectangle()
                .fill(Ledger.rule)
                .frame(height: Ledger.Metric.rule)
        }
    }
}

extension LedgerSectionHeader where Trailing == EmptyView {
    init(_ title: String) {
        self.init(title) { EmptyView() }
    }
}

/// The mono total on the right of a section header.
struct LedgerSectionTotal: View {
    let text: String

    init(_ text: String) {
        self.text = text
    }

    var body: some View {
        Text(text)
            .ledgerType(.rowValueStrong)
            .foregroundStyle(Ledger.ink)
            .lineLimit(1)
    }
}

/// A short status on the right of a section header ("Optimal"), in a status colour.
struct LedgerSectionStatus: View {
    let text: String
    var tint: Color = Ledger.secondary

    var body: some View {
        Text(text)
            .ledgerType(.captionStrong)
            .foregroundStyle(tint)
            .lineLimit(1)
            .minimumScaleFactor(0.8)
    }
}

// MARK: - Ledger row

/// Label left (with an optional 13 secondary suffix such as "1.2×"), mono value
/// right in the secondary colour, hairline below. Tappable rows keep this look:
/// wrap them in a `Button` with `.buttonStyle(.ledgerPress)`.
///
/// A group of rows can line up a second figure before the value (`figure`,
/// the time on Today's meal rows): it and the value then sit in columns as
/// wide as the group's widest (`LedgerRowFigure.widest`, `valueWidest`), and a
/// row without one keeps its column. At the accessibility sizes the figure
/// goes under the label instead, which keeps its room.
struct LedgerRow: View {
    let label: String
    var suffix: String?
    let value: String
    var valueColor: Color = Ledger.secondary
    var labelColor: Color = Ledger.ink
    var minHeight: CGFloat = Ledger.Metric.rowHeight
    var labelType: LedgerType = .bodyDense
    var valueType: LedgerType = .rowValue
    var showsDivider = true
    var figure: LedgerRowFigure?
    var valueWidest: String?

    @Environment(\.dynamicTypeSize) private var dynamicTypeSize
    @ScaledMetric(relativeTo: .subheadline) private var scale: CGFloat = 1

    private var figureUnderLabel: Bool {
        figure != nil && dynamicTypeSize.isAccessibilitySize
    }

    private var spokenLabel: String {
        let name = [label, suffix].compactMap { $0 }.joined(separator: " ")
        guard let text = figure?.text else { return name }
        return "\(name), \(text)"
    }

    var body: some View {
        LedgerLabelValueLayout {
            labelColumn
                .frame(maxWidth: .infinity, alignment: .leading)
            valueColumn
        }
        .padding(.vertical, 8)
        .frame(minHeight: minHeight * scale)
        .ledgerDivider(showsDivider)
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(spokenLabel)
        .accessibilityValue(value)
    }

    @ViewBuilder private var labelColumn: some View {
        if figureUnderLabel, let figure, let text = figure.text {
            VStack(alignment: .leading, spacing: 2) {
                labelLine
                Text(text)
                    .ledgerType(valueType)
                    .foregroundStyle(figure.color)
            }
        } else {
            labelLine
        }
    }

    private var labelLine: some View {
        HStack(alignment: .firstTextBaseline, spacing: 6) {
            Text(label)
                .ledgerType(labelType)
                .foregroundStyle(labelColor)
                .lineLimit(2)
            if let suffix, !suffix.isEmpty {
                Text(ChatNumberStyle.styled(suffix, type: .label))
                    .ledgerType(.label)
                    .foregroundStyle(Ledger.secondary)
                    .lineLimit(1)
                    .fixedSize()
            }
        }
    }

    @ViewBuilder private var valueColumn: some View {
        if figure == nil, valueWidest == nil {
            Text(value)
                .ledgerType(valueType)
                .foregroundStyle(valueColor)
                .multilineTextAlignment(.trailing)
                .lineLimit(2)
        } else {
            HStack(spacing: 12) {
                if let figure, !figureUnderLabel {
                    LedgerRowColumn(text: figure.text, widest: figure.widest, type: valueType)
                        .foregroundStyle(figure.color)
                }
                LedgerRowColumn(text: value, widest: valueWidest ?? value, type: valueType)
                    .foregroundStyle(valueColor)
            }
        }
    }
}

/// The second figure of a `LedgerRow`. `widest` is the longest text any row of
/// the group can show ("00:00"); `text` nil leaves the column empty.
struct LedgerRowFigure {
    let text: String?
    let widest: String
    var color: Color = Ledger.secondary
}

/// A one-line figure right aligned in a column as wide as `widest`.
private struct LedgerRowColumn: View {
    let text: String?
    let widest: String
    let type: LedgerType

    var body: some View {
        ZStack(alignment: .trailing) {
            Text(widest)
                .hidden()
            if let text {
                Text(text)
            }
        }
        .ledgerType(type)
        .lineLimit(1)
        .fixedSize()
    }
}

/// A label and a value side by side: the value takes its one-line width (a
/// number never wraps), up to 60 % of the row; a longer text value wraps to a
/// second line inside that share instead of running off the row, and the
/// label keeps the rest.
struct LedgerLabelValueLayout: Layout {
    var spacing: CGFloat = 12
    var maxValueShare: CGFloat = 0.6

    func sizeThatFits(proposal: ProposedViewSize, subviews: Subviews, cache _: inout ()) -> CGSize {
        guard subviews.count == 2 else { return .zero }
        let ideal = subviews.map { $0.sizeThatFits(.unspecified) }
        let width = proposal.width ?? (ideal[0].width + spacing + ideal[1].width)
        let widths = columnWidths(total: width, valueIdeal: ideal[1].width)
        let labelHeight = subviews[0].sizeThatFits(ProposedViewSize(width: widths.label, height: nil)).height
        let valueHeight = subviews[1].sizeThatFits(ProposedViewSize(width: widths.value, height: nil)).height
        return CGSize(width: width, height: max(labelHeight, valueHeight))
    }

    func placeSubviews(in bounds: CGRect, proposal _: ProposedViewSize, subviews: Subviews, cache _: inout ()) {
        guard subviews.count == 2 else { return }
        let widths = columnWidths(total: bounds.width, valueIdeal: subviews[1].sizeThatFits(.unspecified).width)
        subviews[0].place(
            at: CGPoint(x: bounds.minX, y: bounds.midY),
            anchor: .leading,
            proposal: ProposedViewSize(width: widths.label, height: nil)
        )
        subviews[1].place(
            at: CGPoint(x: bounds.maxX, y: bounds.midY),
            anchor: .trailing,
            proposal: ProposedViewSize(width: widths.value, height: nil)
        )
    }

    private func columnWidths(total: CGFloat, valueIdeal: CGFloat) -> (label: CGFloat, value: CGFloat) {
        let available = max(total - spacing, 0)
        let value = min(valueIdeal, available * maxValueShare)
        return (available - value, value)
    }
}

extension View {
    /// The 1-point hairline under a ledger row.
    func ledgerDivider(_ visible: Bool = true) -> some View {
        overlay(alignment: .bottom) {
            if visible {
                Rectangle()
                    .fill(Ledger.hairline)
                    .frame(height: Ledger.Metric.hairline)
            }
        }
    }

    /// For a stacked group whose last child is a ledger row: masks the
    /// hairline-high strip at the bottom of the group, which is where that
    /// row's divider sits, without changing the group's height.
    func ledgerHidingLastDivider() -> some View {
        mask(alignment: .top) {
            Rectangle().padding(.bottom, Ledger.Metric.hairline)
        }
    }

    /// Horizontal screen padding (24).
    func ledgerScreenPadding() -> some View {
        padding(.horizontal, Ledger.Metric.screenPadding)
    }

    /// Ground behind a screen, edge to edge.
    func ledgerScreenBackground() -> some View {
        background(Ledger.ground.ignoresSafeArea())
    }

    /// The rows of a `Form`/`List` section on the ground with hairline
    /// separators, instead of the grouped fill. Apply it to each `Section`
    /// (a modifier on the `Form` itself does not reach the rows).
    func ledgerFormRows() -> some View {
        listRowBackground(Ledger.ground)
            .listRowSeparatorTint(Ledger.hairline)
    }

    /// Ground under the status bar of a root screen without a navigation bar,
    /// so content scrolling up does not run behind the clock.
    func ledgerStatusBarBackground() -> some View {
        // A zero-height top inset whose ground reaches up under the clock:
        // drawn above the scrolling content, where a plain overlay of zero
        // height let the content (and the iOS 26 edge blur) show through.
        safeAreaInset(edge: .top, spacing: 0) {
            Color.clear
                .frame(height: 0)
                .background(Ledger.ground.ignoresSafeArea(edges: .top))
                .allowsHitTesting(false)
        }
    }
}

// MARK: - Bars

/// 10 high, segments with a 3 gap and radius 2, widths by share. Used for the
/// calorie split by macro and for any composition (NOVA groups).
struct LedgerSplitBar: View {
    struct Segment: Identifiable {
        let id: String
        let share: Double
        let tint: Color
    }

    let segments: [Segment]
    var height: CGFloat = 10
    var accessibilityLabel: String = ""

    private var visible: [Segment] {
        segments.filter { $0.share.isFinite && $0.share > 0 }
    }

    var body: some View {
        GeometryReader { proxy in
            let parts = visible
            let total = parts.reduce(0) { $0 + $1.share }
            let gaps = CGFloat(max(parts.count - 1, 0)) * 3
            let width = max(proxy.size.width - gaps, 0)
            HStack(spacing: 3) {
                ForEach(parts) { segment in
                    RoundedRectangle(cornerRadius: Ledger.Radius.segment, style: .continuous)
                        .fill(segment.tint)
                        .frame(width: total > 0 ? width * segment.share / total : 0)
                }
            }
        }
        .frame(height: height)
        .background {
            if visible.isEmpty {
                RoundedRectangle(cornerRadius: Ledger.Radius.segment, style: .continuous)
                    .fill(Ledger.hairline)
            }
        }
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(accessibilityLabel)
    }

    /// Protein, carbs and fat by their share of calories (4/4/9 kcal per gram).
    static func macros(protein: Double, carbs: Double, fat: Double) -> [Segment] {
        [
            Segment(id: "protein", share: protein * 4, tint: Ledger.protein),
            Segment(id: "carbs", share: carbs * 4, tint: Ledger.carbs),
            Segment(id: "fat", share: fat * 9, tint: Ledger.fat),
        ]
    }

    /// Whole-percent shares of protein, carbs and fat, for the spoken label.
    static func macroPercents(protein: Double, carbs: Double, fat: Double) -> (Int, Int, Int) {
        let total = protein * 4 + carbs * 4 + fat * 9
        guard total > 0, total.isFinite else { return (0, 0, 0) }
        return (
            Int((protein * 4 / total * 100).rounded()),
            Int((carbs * 4 / total * 100).rounded()),
            Int((fat * 9 / total * 100).rounded())
        )
    }
}

/// Insights scale: 10-high hairline track, an optional tinted "good" band, and a
/// 3-wide ink marker overshooting the track by 4 top and bottom, with mono tick
/// labels below. The value is clamped into `range` for drawing only.
struct LedgerScaleBar: View {
    struct Tick: Identifiable {
        let value: Double
        let label: String
        var id: Double { value }
    }

    let value: Double
    let range: ClosedRange<Double>
    var goodBand: ClosedRange<Double>?
    var ticks: [Tick] = []
    var accessibilityLabel: String = ""
    var accessibilityValue: String = ""

    private func fraction(_ point: Double) -> Double {
        Self.fraction(point, in: range)
    }

    nonisolated static func fraction(_ point: Double, in range: ClosedRange<Double>) -> Double {
        let span = range.upperBound - range.lowerBound
        guard span > 0, point.isFinite else { return 0 }
        return min(max((point - range.lowerBound) / span, 0), 1)
    }

    var body: some View {
        VStack(spacing: 6) {
            RoundedRectangle(cornerRadius: Ledger.Radius.segment, style: .continuous)
                .fill(Ledger.hairline)
                .frame(height: 10)
                .overlay {
                    GeometryReader { proxy in
                        let width = proxy.size.width
                        if let goodBand {
                            let start = fraction(goodBand.lowerBound) * width
                            let end = fraction(goodBand.upperBound) * width
                            RoundedRectangle(cornerRadius: Ledger.Radius.segment, style: .continuous)
                                .fill(Ledger.positiveBand)
                                .frame(width: max(end - start, 0), height: proxy.size.height)
                                .offset(x: start)
                        }
                        Rectangle()
                            .fill(Ledger.ink)
                            .frame(width: 3, height: proxy.size.height + 8)
                            .position(x: min(max(fraction(value) * width, 1.5), width - 1.5), y: proxy.size.height / 2)
                    }
                }
            if !ticks.isEmpty {
                LedgerScaleTicks(ticks: ticks, range: range)
            }
        }
        .padding(.top, 4)
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(accessibilityLabel)
        .accessibilityValue(accessibilityValue)
    }
}

private struct LedgerScaleTicks: View {
    let ticks: [LedgerScaleBar.Tick]
    let range: ClosedRange<Double>

    var body: some View {
        // The first tick hugs the leading edge, the last the trailing edge,
        // the others centre on their value.
        ZStack(alignment: .topLeading) {
            Color.clear.frame(height: 1)
            GeometryReader { proxy in
                ForEach(Array(ticks.enumerated()), id: \.element.id) { index, tick in
                    tickLabel(tick)
                        .frame(
                            width: proxy.size.width,
                            alignment: alignment(index: index)
                        )
                        .offset(x: offset(index: index, tick: tick, width: proxy.size.width))
                }
            }
        }
        .frame(height: 16)
    }

    private func tickLabel(_ tick: LedgerScaleBar.Tick) -> some View {
        Text(tick.label)
            .ledgerType(.meta)
            .foregroundStyle(Ledger.secondary)
            .lineLimit(1)
            .fixedSize()
    }

    private func alignment(index: Int) -> Alignment {
        if index == 0 { return .leading }
        if index == ticks.count - 1 { return .trailing }
        return .center
    }

    private func offset(index: Int, tick: LedgerScaleBar.Tick, width: CGFloat) -> CGFloat {
        guard index != 0, index != ticks.count - 1 else { return 0 }
        return (LedgerScaleBar.fraction(tick.value, in: range) - 0.5) * width
    }
}

// MARK: - Hero number

/// The headline number of a screen: big mono number + unit on its baseline,
/// a 6-high progress bar, then left and right captions.
struct LedgerHeroNumber: View {
    let value: String
    let unit: String
    var valueColor: Color = Ledger.accent
    var type: LedgerType = .hero
    var progress: Double?
    var barTint: Color = Ledger.accent
    var leadingCaption: String?
    var trailingCaption: String?
    /// Read for the bar, which is otherwise hidden from VoiceOver.
    var progressLabel: String?
    var progressValue: String?

    @ScaledMetric(relativeTo: .largeTitle) private var scale: CGFloat = 1

    var body: some View {
        VStack(alignment: .leading, spacing: 12) {
            HStack(alignment: .firstTextBaseline, spacing: 10) {
                Text(value)
                    .ledgerType(type)
                    .foregroundStyle(valueColor)
                    .lineLimit(1)
                    .minimumScaleFactor(0.4)
                    .contentTransition(.numericText())
                    // Geist's line box is 1.3 em tall around 0.71 em digits;
                    // trim it towards the design's 0.9 line height.
                    .padding(.vertical, -type.size * scale * 0.18)
                Text(unit)
                    .ledgerType(.unit)
                    .foregroundStyle(Ledger.ink)
                    .lineLimit(1)
                    .layoutPriority(1)
            }
            .accessibilityElement(children: .combine)
            if let progress, let progressLabel {
                LedgerBar(value: progress, tint: barTint, height: 6)
                    .accessibilityRepresentation {
                        Text(progressLabel)
                            .accessibilityValue(progressValue ?? "")
                    }
            } else if let progress {
                LedgerBar(value: progress, tint: barTint, height: 6)
            }
            if leadingCaption != nil || trailingCaption != nil {
                HStack(alignment: .firstTextBaseline) {
                    if let leadingCaption {
                        Text(ChatNumberStyle.styled(leadingCaption, type: .label))
                    }
                    Spacer(minLength: 8)
                    if let trailingCaption {
                        Text(ChatNumberStyle.styled(trailingCaption, type: .label))
                    }
                }
                .ledgerType(.label)
                .foregroundStyle(Ledger.secondary)
                .lineLimit(1)
                .accessibilityElement(children: .combine)
            }
        }
    }
}

// MARK: - Macro columns

struct LedgerMacroColumn: Identifiable {
    let id: String
    let label: String
    let value: String
    /// "/150" or " g".
    var suffix = ""
    var progress: Double?
    var tint: Color = Ledger.ink
    var accessibilityValue: String?
}

/// Four equal columns: 12 secondary label, mono 20 value with a 12 suffix, and
/// optionally a 4-high bar in the macro colour. Two by two at accessibility sizes.
struct LedgerMacroColumns: View {
    let columns: [LedgerMacroColumn]
    var spacing: CGFloat = 6

    @Environment(\.dynamicTypeSize) private var dynamicTypeSize

    private var gridColumns: [GridItem] {
        let count = dynamicTypeSize.isAccessibilitySize ? 2 : max(columns.count, 1)
        return Array(repeating: GridItem(.flexible(), spacing: 14, alignment: .topLeading), count: count)
    }

    var body: some View {
        LazyVGrid(columns: gridColumns, alignment: .leading, spacing: 16) {
            ForEach(columns) { column in
                LedgerMacroColumnView(column: column, spacing: spacing)
            }
        }
    }
}

private struct LedgerMacroColumnView: View {
    let column: LedgerMacroColumn
    let spacing: CGFloat

    var body: some View {
        VStack(alignment: .leading, spacing: spacing) {
            Text(column.label)
                .ledgerType(.caption)
                .foregroundStyle(Ledger.secondary)
                .lineLimit(1)
                .minimumScaleFactor(0.75)
            HStack(alignment: .firstTextBaseline, spacing: 0) {
                Text(column.value)
                    .ledgerType(.value)
                    .foregroundStyle(Ledger.ink)
                Text(column.suffix)
                    .ledgerType(.valueSuffix)
                    .foregroundStyle(Ledger.secondary)
            }
            .lineLimit(1)
            .minimumScaleFactor(0.6)
            if let progress = column.progress {
                LedgerBar(value: progress, tint: column.tint, height: 4)
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(column.label)
        .accessibilityValue(column.accessibilityValue ?? column.value + column.suffix)
        .accessibilityIdentifier("macroColumn.\(column.id)")
    }
}

// MARK: - Bottom action bar

/// Ground colour, hairline top border, 14/24 padding: stepper + primary button.
/// Place it with `.safeAreaInset(edge: .bottom)`.
struct LedgerBottomBar<Content: View>: View {
    @ViewBuilder let content: Content

    var body: some View {
        HStack(spacing: 10) {
            content
        }
        .padding(.horizontal, Ledger.Metric.screenPadding)
        .padding(.vertical, 14)
        .frame(maxWidth: .infinity)
        .background(Ledger.ground.ignoresSafeArea(edges: .bottom))
        .overlay(alignment: .top) {
            Rectangle()
                .fill(Ledger.hairline)
                .frame(height: Ledger.Metric.hairline)
        }
    }
}

// MARK: - Expanded row

/// The tapped row of a picker turned into a raised block: raised fill, radius
/// 12, bleeding 16 past the list edges. The one filled surface of the language.
/// Inside a `List`, pass `bleeds: false` and give the row insets 16 narrower
/// than the other rows instead (rows clip what spills past their bounds).
struct LedgerExpandedRow<Content: View>: View {
    var bleeds = true
    @ViewBuilder let content: Content

    var body: some View {
        VStack(alignment: .leading, spacing: 14) {
            content
        }
        .padding(.top, 14)
        .padding(.bottom, 16)
        .padding(.horizontal, Ledger.Metric.expandedBleed)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(Ledger.raised, in: RoundedRectangle(cornerRadius: Ledger.Radius.large, style: .continuous))
        .padding(.horizontal, bleeds ? -Ledger.Metric.expandedBleed : 0)
    }
}

// MARK: - Empty state

/// A quiet empty state in the Ledger type: title, message and an optional action.
struct LedgerEmptyState<Actions: View>: View {
    let title: String
    var message: String?
    let actions: Actions

    init(title: String, message: String? = nil, @ViewBuilder actions: () -> Actions) {
        self.title = title
        self.message = message
        self.actions = actions()
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 6) {
            Text(title)
                .ledgerType(.bodyStrong)
                .foregroundStyle(Ledger.ink)
            if let message {
                Text(message)
                    .ledgerType(.bodyDense)
                    .foregroundStyle(Ledger.secondary)
                    .fixedSize(horizontal: false, vertical: true)
            }
            actions
                .padding(.top, 6)
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .padding(.vertical, 12)
    }
}

extension LedgerEmptyState where Actions == EmptyView {
    init(title: String, message: String? = nil) {
        self.init(title: title, message: message) { EmptyView() }
    }
}
