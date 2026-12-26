import shared
import SwiftUI

// Pieces the weight, sleep and overview insight sections share: a ledger row
// with its own bar, a correlation on its −1…+1 scale, the correlation ledger,
// sleep quality on its 0…10 scale and an hour-of-day histogram. The Android
// counterparts live in `ui/components/insights/InsightLedger.kt`.

extension Double {
    /// A figure with an explicit sign and a true minus: "+0.42", "−0.42", "0.00".
    func ledgerSigned(decimals: Int) -> String {
        let value = isFinite ? self : 0
        let digits = String(format: "%.\(decimals)f", abs(value))
        let magnitude = MacroFormat.fixed(abs(value), digits: decimals)
        if (Double(digits) ?? 0) == 0 { return magnitude }
        return (value < 0 ? "\u{2212}" : "+") + magnitude
    }
}

/// "Likely between 2150 and 2500" under a maintenance figure; nothing without a
/// range.
struct LikelyRangeLine: View {
    let low: Double?
    let high: Double?

    var body: some View {
        if let low, let high {
            LedgerNumberText(
                L10n.ledgerInsightsLikelyRange(low: MacroFormat.kcal(low), high: MacroFormat.kcal(high))
            )
        }
    }
}

/// A ledger row with a thin bar under its label and value: goal adherence,
/// nutrient adequacy, a macro's top sources, caffeine by hour. An optional
/// mono rank on the left and a mono caption under the bar.
struct InsightBarRow: View {
    let label: String
    var suffix: String?
    let value: String
    let progress: Double
    var tint: Color = Ledger.ink
    var valueColor: Color = Ledger.ink
    var caption: String?
    var rank: String?
    var labelType: LedgerType = .bodyDense
    /// `.meta` (mono 12) for numbers, `.label` for a caption that is mostly words.
    var captionType: LedgerType = .meta
    var showsDivider = true

    @ScaledMetric(relativeTo: .subheadline) private var rankWidth: CGFloat = 20

    private var spokenLabel: String {
        [rank, label, suffix].compactMap { $0 }.joined(separator: " ")
    }

    var body: some View {
        HStack(alignment: .firstTextBaseline, spacing: 12) {
            if let rank {
                Text(rank)
                    .ledgerType(.rowValue)
                    .foregroundStyle(Ledger.secondary)
                    .frame(minWidth: rankWidth, alignment: .leading)
            }
            VStack(alignment: .leading, spacing: 6) {
                HStack(alignment: .firstTextBaseline, spacing: 12) {
                    HStack(alignment: .firstTextBaseline, spacing: 6) {
                        Text(label)
                            .ledgerType(labelType)
                            .foregroundStyle(Ledger.ink)
                            .lineLimit(2)
                        if let suffix, !suffix.isEmpty {
                            Text(suffix)
                                .ledgerType(.label)
                                .foregroundStyle(Ledger.secondary)
                                .lineLimit(1)
                                .minimumScaleFactor(0.8)
                        }
                    }
                    .frame(maxWidth: .infinity, alignment: .leading)
                    Text(value)
                        .ledgerType(.rowValue)
                        .foregroundStyle(valueColor)
                        .lineLimit(1)
                        .fixedSize()
                }
                LedgerBar(value: progress, tint: tint, height: 4)
                if let caption {
                    Text(caption)
                        .ledgerType(captionType)
                        .foregroundStyle(Ledger.secondary)
                        .lineLimit(2)
                }
            }
        }
        .padding(.vertical, 9)
        .frame(maxWidth: .infinity, alignment: .leading)
        .ledgerDivider(showsDivider)
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(spokenLabel)
        .accessibilityValue([value, caption].compactMap { $0 }.joined(separator: ", "))
    }
}

/// A correlation coefficient on its −1 to +1 scale, zero in the middle. No
/// good band: which direction is good depends on what is being correlated.
struct InsightCorrelationScale: View {
    let r: Double

    var body: some View {
        LedgerScaleBar(
            value: r,
            range: -1 ... 1,
            ticks: [
                LedgerScaleBar.Tick(value: -1, label: "\u{2212}1"),
                LedgerScaleBar.Tick(value: 0, label: "0"),
                LedgerScaleBar.Tick(value: 1, label: "+1"),
            ],
            accessibilityLabel: L10n.ledgerInsightCorrelationScale(r.ledgerSigned(decimals: 2)),
            accessibilityValue: r.ledgerSigned(decimals: 2)
        )
    }
}

/// How strong a correlation is, in words: the status of a correlation section.
func insightCorrelationStrength(_ r: Double) -> String {
    switch abs(r) {
    case 0.5...: L10n.ledgerInsightCorrelationStrong
    case 0.3...: L10n.ledgerInsightCorrelationModerate
    default: L10n.ledgerInsightCorrelationWeak
    }
}

/// A correlation screen as a ledger: the strongest link (the list comes
/// strongest first) as the figure, labelled with the nutrient's name, on its
/// scale, then every nutrient with its coefficient, the strong ones in ink.
struct InsightCorrelationLedger: View {
    let correlations: [NutrientCorrelation]
    let figureLabel: (String) -> String

    var body: some View {
        if let top = correlations.first {
            VStack(alignment: .leading, spacing: 10) {
                InsightHeadline(
                    value: top.correlation.r.ledgerSigned(decimals: 2),
                    caption: figureLabel(nutrientDisplayName(top.nutrientKey))
                )
                InsightCorrelationScale(r: top.correlation.r)
                VStack(alignment: .leading, spacing: 0) {
                    ForEach(correlations, id: \.nutrientKey) { item in
                        InsightCorrelationRow(item: item)
                    }
                }
                .ledgerHidingLastDivider()
                .padding(.top, 4)
            }
        }
    }
}

private struct InsightCorrelationRow: View {
    let item: NutrientCorrelation

    private var isStrong: Bool {
        abs(item.correlation.r) >= 0.5
    }

    var body: some View {
        LedgerRow(
            label: nutrientDisplayName(item.nutrientKey),
            value: item.correlation.r.ledgerSigned(decimals: 2),
            valueColor: isStrong ? Ledger.ink : Ledger.secondary,
            minHeight: Ledger.Metric.compactRowHeight,
            valueType: isStrong ? .rowValueStrong : .rowValue
        )
    }
}

/// A 0 to 10 sleep quality on its scale.
struct InsightSleepQualityScale: View {
    let quality: Double

    var body: some View {
        LedgerScaleBar(
            value: quality,
            range: 0 ... 10,
            ticks: [
                LedgerScaleBar.Tick(value: 0, label: "0"),
                LedgerScaleBar.Tick(value: 5, label: "5"),
                LedgerScaleBar.Tick(value: 10, label: "10"),
            ],
            accessibilityLabel: L10n.ledgerInsightSleepQualityScale(quality.rounded1),
            accessibilityValue: L10n.insightsQualityOutOf10(quality.rounded1)
        )
    }
}

/// When in the day something happens: one ink bar per hour (midnight first),
/// empty hours as a hairline stub, mono hour ticks below.
struct InsightHourHistogram: View {
    let counts: [Int]

    @ScaledMetric(relativeTo: .footnote) private var height: CGFloat = 44

    private var peakHour: Int {
        counts.indices.max { counts[$0] < counts[$1] } ?? 0
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 6) {
            InsightHourBars(counts: counts)
                .frame(height: height)
            InsightTickRow(labels: ["00", "06", "12", "18", "24"])
        }
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(L10n.ledgerInsightMealHours(peakHour))
    }
}

private struct InsightHourBars: View {
    let counts: [Int]

    var body: some View {
        GeometryReader { proxy in
            let slots = max(counts.count, 1)
            let slot = proxy.size.width / CGFloat(slots)
            let gap = min(slot * 0.25, 3)
            let peak = CGFloat(max(counts.max() ?? 0, 1))
            HStack(alignment: .bottom, spacing: gap) {
                ForEach(Array(counts.enumerated()), id: \.offset) { _, count in
                    RoundedRectangle(cornerRadius: 1, style: .continuous)
                        .fill(count > 0 ? Ledger.ink : Ledger.hairline)
                        .frame(height: count > 0 ? max(proxy.size.height * CGFloat(count) / peak, 2) : 1)
                        .frame(maxWidth: .infinity)
                }
            }
            .frame(width: proxy.size.width, height: proxy.size.height, alignment: .bottom)
        }
    }
}

/// Mono tick labels spread evenly under a chart: first flush left, last
/// flush right.
struct InsightTickRow: View {
    let labels: [String]

    var body: some View {
        HStack(spacing: 0) {
            ForEach(Array(labels.enumerated()), id: \.offset) { index, label in
                if index > 0 { Spacer(minLength: 4) }
                Text(label)
                    .ledgerType(.meta)
                    .foregroundStyle(Ledger.secondary)
                    .lineLimit(1)
                    .fixedSize()
            }
        }
        .accessibilityHidden(true)
    }
}

/// The two captions under a two-part split bar ("Before 2pm 62%" …
/// "After 2pm 38%"), label in secondary, share in mono ink.
struct InsightShareLegend: View {
    let leading: (label: String, share: Int)
    let trailing: (label: String, share: Int)

    var body: some View {
        HStack(alignment: .firstTextBaseline) {
            caption(leading.label, leading.share)
            Spacer(minLength: 8)
            caption(trailing.label, trailing.share)
        }
        .accessibilityHidden(true)
    }

    private func caption(_ label: String, _ share: Int) -> some View {
        HStack(alignment: .firstTextBaseline, spacing: 4) {
            Text(label)
                .ledgerType(.label)
                .foregroundStyle(Ledger.secondary)
                .lineLimit(1)
                .minimumScaleFactor(0.8)
            Text(verbatim: "\(share)%")
                .ledgerType(.metaLarge)
                .foregroundStyle(Ledger.ink)
        }
    }
}

/// A figure with a second, smaller mono figure beside it on the right
/// ("+180 kcal on weekends" … "+9%").
struct InsightHeadlineAside: View {
    let value: String
    let caption: String
    let aside: String

    var body: some View {
        HStack(alignment: .firstTextBaseline, spacing: 12) {
            InsightHeadline(value: value, caption: caption)
            Text(aside)
                .ledgerType(.metaLarge)
                .foregroundStyle(Ledger.secondary)
                .lineLimit(1)
                .fixedSize()
        }
    }
}

extension View {
    /// A scroll target 100 points above the section, so scrolling to `id`
    /// leaves the section header clear of the pinned tabs. Used by the store
    /// screenshot run to open Insights on a section further down.
    func insightScrollAnchor(_ id: String) -> some View {
        background(alignment: .top) {
            Color.clear
                .frame(height: 1)
                .alignmentGuide(.top) { _ in 100 }
                .id(id)
                .accessibilityHidden(true)
        }
    }
}

/// Unboxes a Kotlin `List<Int>` without letting Swift bridge each element to
/// `KotlinInt` (see `swiftDoubles` for the crash that cast caused on a map).
func insightInts(_ values: [KotlinInt]) -> [Int] {
    (values as NSArray).compactMap { ($0 as? NSNumber)?.intValue }
}
