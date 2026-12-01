import SwiftUI
import UIKit

// Ledger blocks for the sign-in, system and settings screens that the
// foundation set does not cover: a notice (the raised block), the full-screen
// state, a slider, a weekday picker and swipe-action fills. Android has the
// same pieces in `ui/components/SettingsLedger.kt` (`LedgerNotice`,
// `FullScreenState`, `LedgerSlider`, `LedgerWeekdayPicker`).

// MARK: - Notice

/// A banner as Ledger draws one: the raised block (radius 12, bleeding 16 so
/// its text stays on the 24 line) with an optional mark, an optional bold
/// title, the text and actions under it. Not a tinted card.
struct LedgerNotice<Actions: View>: View {
    enum Tone {
        case neutral
        case warning
        case problem
    }

    let text: String
    var title: String?
    var systemImage: String?
    var tone: Tone = .neutral
    /// Off inside a `List` row, which clips what spills past its bounds.
    var bleeds = true
    let actions: Actions

    init(
        _ text: String,
        title: String? = nil,
        systemImage: String? = nil,
        tone: Tone = .neutral,
        bleeds: Bool = true,
        @ViewBuilder actions: () -> Actions
    ) {
        self.text = text
        self.title = title
        self.systemImage = systemImage
        self.tone = tone
        self.bleeds = bleeds
        self.actions = actions()
    }

    @ScaledMetric(relativeTo: .footnote) private var markSize: CGFloat = 15

    private var markColor: Color {
        switch tone {
        case .neutral: Ledger.secondary
        case .warning: Ledger.warning
        case .problem: Ledger.destructive
        }
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            HStack(alignment: .firstTextBaseline, spacing: 10) {
                if let systemImage {
                    Image(systemName: systemImage)
                        .font(.system(size: markSize, weight: .semibold))
                        .foregroundStyle(markColor)
                        .accessibilityHidden(true)
                }
                VStack(alignment: .leading, spacing: 2) {
                    if let title {
                        Text(title)
                            .ledgerType(.labelStrong)
                            .foregroundStyle(Ledger.ink)
                    }
                    Text(text)
                        .ledgerType(.label)
                        .foregroundStyle(title == nil ? Ledger.ink : Ledger.secondary)
                }
                .fixedSize(horizontal: false, vertical: true)
                .frame(maxWidth: .infinity, alignment: .leading)
            }
            .accessibilityElement(children: .combine)
            actions
        }
        .padding(.vertical, 14)
        .padding(.horizontal, Ledger.Metric.expandedBleed)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(Ledger.raised, in: RoundedRectangle(cornerRadius: Ledger.Radius.large, style: .continuous))
        .padding(.horizontal, bleeds ? -Ledger.Metric.expandedBleed : 0)
    }
}

extension LedgerNotice where Actions == EmptyView {
    init(
        _ text: String,
        title: String? = nil,
        systemImage: String? = nil,
        tone: Tone = .neutral,
        bleeds: Bool = true
    ) {
        self.init(text, title: title, systemImage: systemImage, tone: tone, bleeds: bleeds) { EmptyView() }
    }
}

// MARK: - Full-screen state

/// A full-screen state (sign in, upload local data, update required): the mark
/// and an optional eyebrow over a 30 title and one or two calm lines, set high
/// on the ground; extra content under them; the actions (primary first) at the
/// bottom where a thumb reaches them. Scrolls when it does not fit (large text).
struct LedgerFullScreenState<Mark: View, Extra: View, Actions: View>: View {
    let title: String
    var eyebrow: String?
    var message: String?
    let mark: Mark
    let extra: Extra
    let actions: Actions

    init(
        title: String,
        eyebrow: String? = nil,
        message: String? = nil,
        @ViewBuilder mark: () -> Mark,
        @ViewBuilder extra: () -> Extra,
        @ViewBuilder actions: () -> Actions
    ) {
        self.title = title
        self.eyebrow = eyebrow
        self.message = message
        self.mark = mark()
        self.extra = extra()
        self.actions = actions()
    }

    var body: some View {
        ViewThatFits(in: .vertical) {
            VStack(alignment: .leading, spacing: 0) {
                Spacer(minLength: 24)
                head
                Spacer(minLength: 24)
                Spacer(minLength: 0)
                actionStack
            }
            .padding(.horizontal, Ledger.Metric.screenPadding)
            .padding(.vertical, Ledger.Metric.screenPadding)
            ScrollView {
                VStack(alignment: .leading, spacing: 32) {
                    head
                    actionStack
                }
                .padding(Ledger.Metric.screenPadding)
            }
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity)
        .ledgerScreenBackground()
    }

    private var head: some View {
        VStack(alignment: .leading, spacing: 20) {
            mark
            VStack(alignment: .leading, spacing: 8) {
                if let eyebrow {
                    Text(eyebrow)
                        .ledgerType(.eyebrow)
                        .foregroundStyle(Ledger.secondary)
                }
                LedgerTitle(title, type: .titleLarge)
                    .fixedSize(horizontal: false, vertical: true)
                if let message {
                    Text(message)
                        .ledgerType(.body)
                        .foregroundStyle(Ledger.secondary)
                        .fixedSize(horizontal: false, vertical: true)
                }
            }
            extra
        }
        .frame(maxWidth: .infinity, alignment: .leading)
    }

    private var actionStack: some View {
        VStack(spacing: 10) {
            actions
        }
        .frame(maxWidth: .infinity)
    }
}

extension LedgerFullScreenState where Extra == EmptyView {
    init(
        title: String,
        eyebrow: String? = nil,
        message: String? = nil,
        @ViewBuilder mark: () -> Mark,
        @ViewBuilder actions: () -> Actions
    ) {
        self.init(title: title, eyebrow: eyebrow, message: message, mark: mark, extra: { EmptyView() }, actions: actions)
    }
}

/// The app's mark (`AppLogo`): ink on light, light on dark once the new logo
/// lands; the rounded clip only matters for the older full-bleed icon.
struct LedgerAppMark: View {
    @ScaledMetric(relativeTo: .largeTitle) private var size: CGFloat = 56

    var body: some View {
        Image("AppLogo")
            .resizable()
            .scaledToFit()
            .frame(width: size, height: size)
            .clipShape(RoundedRectangle(cornerRadius: size * 0.22, style: .continuous))
            .accessibilityHidden(true)
    }
}

// MARK: - Slider

/// A slider in the Ledger look: a 4 high track, the part up to the value in
/// `tint` and the rest in `trackTint`, and a 4 wide ink marker for a thumb,
/// the same mark the insight scales use. VoiceOver gets the native slider.
struct LedgerSlider: View {
    @Binding var value: Double
    let range: ClosedRange<Double>
    var step: Double = 0
    var tint: Color = Ledger.ink
    var trackTint: Color = Ledger.hairline
    let accessibilityLabel: String
    let accessibilityValue: String

    @ScaledMetric(relativeTo: .body) private var height: CGFloat = Ledger.Metric.touchTarget

    private var fraction: Double {
        LedgerScaleBar.fraction(value, in: range)
    }

    var body: some View {
        GeometryReader { proxy in
            let width = proxy.size.width
            let filled = width * fraction
            ZStack(alignment: .leading) {
                Capsule()
                    .fill(trackTint)
                    .frame(height: 4)
                Capsule()
                    .fill(tint)
                    .frame(width: max(filled, 0), height: 4)
                Rectangle()
                    .fill(Ledger.ink)
                    .frame(width: 4, height: 22)
                    .offset(x: min(max(filled - 2, 0), max(width - 4, 0)))
            }
            .frame(maxHeight: .infinity)
            .contentShape(Rectangle())
            .gesture(
                DragGesture(minimumDistance: 0)
                    .onChanged { drag in update(x: drag.location.x, width: width) }
            )
        }
        .frame(height: height)
        .accessibilityRepresentation {
            Group {
                if step > 0 {
                    Slider(value: $value, in: range, step: step) {
                        Text(accessibilityLabel)
                    }
                } else {
                    Slider(value: $value, in: range) {
                        Text(accessibilityLabel)
                    }
                }
            }
            .accessibilityValue(accessibilityValue)
        }
    }

    private func update(x: CGFloat, width: CGFloat) {
        guard width > 0 else { return }
        let share = min(max(Double(x / width), 0), 1)
        var next = range.lowerBound + share * (range.upperBound - range.lowerBound)
        if step > 0 {
            next = (next / step).rounded() * step
        }
        value = min(max(next, range.lowerBound), range.upperBound)
    }
}

// MARK: - Weekday picker

/// Several days picked at once (a reminder's weekdays): one outlined row of
/// segments, radius 10 at its ends, a picked day solid ink with on-ink text.
struct LedgerWeekdayPicker: View {
    @Binding var selection: Set<Int>
    /// One short label per day, index 0 first.
    let labels: [String]

    @ScaledMetric(relativeTo: .footnote) private var height: CGFloat = Ledger.Metric.controlHeight

    var body: some View {
        HStack(spacing: 0) {
            ForEach(labels.indices, id: \.self) { day in
                if day > 0 {
                    Rectangle()
                        .fill(Ledger.ink)
                        .frame(width: Ledger.Metric.hairline)
                }
                segment(day)
            }
        }
        .frame(height: height)
        .clipShape(RoundedRectangle(cornerRadius: Ledger.Radius.control, style: .continuous))
        .overlay {
            RoundedRectangle(cornerRadius: Ledger.Radius.control, style: .continuous)
                .strokeBorder(Ledger.ink, lineWidth: Ledger.Metric.rule)
        }
    }

    private func segment(_ day: Int) -> some View {
        let isSelected = selection.contains(day)
        return Button {
            if isSelected {
                selection.remove(day)
            } else {
                selection.insert(day)
            }
        } label: {
            Text(labels[day])
                .ledgerType(isSelected ? .labelStrong : .labelMedium)
                .foregroundStyle(isSelected ? Ledger.onInk : Ledger.ink)
                .lineLimit(1)
                .minimumScaleFactor(0.7)
                .frame(maxWidth: .infinity, maxHeight: .infinity)
                .background(isSelected ? Ledger.ink : Ledger.ground)
                .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .accessibilityAddTraits(isSelected ? .isSelected : [])
    }
}

// MARK: - Swipe actions

extension Color {
    /// The fill of a neutral swipe action (edit, rename). The system draws the
    /// glyph and title in white, so the fill stays dark in both themes: ink on
    /// light, the hairline grey on dark.
    static var ledgerSwipeNeutral: Color {
        Color(uiColor: UIColor { traits in
            traits.userInterfaceStyle == .dark
                ? Ledger.UI.hairline.resolvedColor(with: traits)
                : Ledger.UI.ink.resolvedColor(with: traits)
        })
    }

    /// The fill of a destructive swipe action: the light theme's destructive
    /// red in both themes, which keeps the white title readable.
    static var ledgerSwipeDestructive: Color {
        Color(uiColor: UIColor { _ in
            Ledger.UI.destructive.resolvedColor(with: UITraitCollection(userInterfaceStyle: .light))
        })
    }
}
