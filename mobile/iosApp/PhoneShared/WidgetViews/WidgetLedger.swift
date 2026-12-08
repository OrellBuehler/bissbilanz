import SwiftUI
import UIKit
import WidgetKit

// The Ledger building blocks at widget size. Compiled into the widget
// extension and the app (`PhoneShared/`), so the app's debug widget gallery
// draws exactly the views the Home Screen gets.

/// The colours a widget draws with. In full colour these are the Ledger tokens;
/// a tinted Home Screen (accented) or the Lock Screen (vibrant) keeps only the
/// hierarchy of a widget's colours, so there it draws with primary, secondary
/// and a translucent track instead of colours the system would flatten into one.
struct WidgetTone {
    let fullColor: Bool

    init(fullColor: Bool = true) {
        self.fullColor = fullColor
    }

    init(_ mode: WidgetRenderingMode) {
        fullColor = mode == .fullColor
    }

    var ink: Color {
        fullColor ? Ledger.ink : .primary
    }

    var secondary: Color {
        fullColor ? Ledger.secondary : .secondary
    }

    var hairline: Color {
        fullColor ? Ledger.hairline : Color.primary.opacity(0.25)
    }

    var accent: Color {
        fullColor ? Ledger.accent : .primary
    }

    var destructive: Color {
        fullColor ? Ledger.destructive : .primary
    }

    /// A macro colour, kept only in full colour.
    func tint(_ color: Color) -> Color {
        fullColor ? color : .primary
    }
}

/// The Ledger type scale at widget size: the same faces and character as the
/// app, one step smaller for a canvas of a few centimetres.
enum WidgetType {
    /// Calories left on the large Day overview.
    static var heroLarge: LedgerType { LedgerType(face: .monoMedium, size: 40, tracking: -1.8, relativeTo: .largeTitle) }
    /// The headline figure of a small widget.
    static var hero: LedgerType { LedgerType(face: .monoMedium, size: 36, tracking: -1.6, relativeTo: .largeTitle) }
    /// Calories left on a medium widget.
    static var heroMedium: LedgerType { LedgerType(face: .monoMedium, size: 32, tracking: -1.3, relativeTo: .largeTitle) }
    /// "kcal left" beside or under a figure.
    static var unit: LedgerType { LedgerType(face: .medium, size: 13, relativeTo: .footnote) }
    /// Macro column values.
    static var value: LedgerType { LedgerType(face: .monoMedium, size: 16, tracking: -0.4, relativeTo: .body) }
    /// The secondary "/150" after a value.
    static var suffix: LedgerType { LedgerType(face: .monoRegular, size: 11, relativeTo: .caption2) }
    /// Captions and column labels.
    static var label: LedgerType { LedgerType(face: .regular, size: 12, relativeTo: .caption) }
    /// A quiet message (empty states).
    static var message: LedgerType { LedgerType(face: .medium, size: 13, relativeTo: .footnote) }
    /// Meal row labels.
    static var row: LedgerType { LedgerType(face: .regular, size: 14, relativeTo: .subheadline) }
    /// Food names in the favorites and quick add rows.
    static var rowStrong: LedgerType { LedgerType(face: .medium, size: 13, relativeTo: .footnote) }
    /// Right-aligned numbers in rows.
    static var rowValue: LedgerType { LedgerType(face: .monoRegular, size: 13, relativeTo: .footnote) }
    /// "146 kcal" under a food, "2001 / 2200 kcal" under a small figure.
    static var meta: LedgerType { LedgerType(face: .monoRegular, size: 11, relativeTo: .caption2) }
    /// The line above a widget's headline.
    static var eyebrow: LedgerType {
        LedgerType(face: .semibold, size: 11, tracking: 1.1, relativeTo: .caption2, uppercase: true)
    }

    static var button: LedgerType { LedgerType(face: .semibold, size: 14, relativeTo: .subheadline) }
}

/// Upper-case, tracked caption above a widget's headline.
struct WidgetEyebrow: View {
    let text: String
    let tone: WidgetTone

    var body: some View {
        Text(text)
            .ledgerType(WidgetType.eyebrow)
            .foregroundStyle(tone.secondary)
            .lineLimit(1)
            .minimumScaleFactor(0.8)
    }
}

/// A headline figure in Geist Mono, with Geist's tall line box trimmed towards
/// the design's tight line height.
struct WidgetFigure: View {
    let text: String
    let type: LedgerType
    let color: Color
    var accentable = false

    var body: some View {
        Text(text)
            .ledgerType(type)
            .foregroundStyle(color)
            .lineLimit(1)
            .minimumScaleFactor(0.5)
            .padding(.vertical, -type.size * 0.16)
            .widgetAccentable(accentable)
    }
}

/// The 1-point rule between rows.
struct WidgetHairline: View {
    let tone: WidgetTone

    var body: some View {
        Rectangle()
            .fill(tone.hairline)
            .frame(height: Ledger.Metric.hairline)
    }
}

/// Today's headline in the app's terms: calories left of the (activity-adjusted)
/// goal the snapshot carries, or by how much it is exceeded, from whole kcal
/// as Today takes them (`CaloriesLeft`).
struct WidgetCaloriesLeft {
    let calories: CaloriesLeft

    init(_ snapshot: WidgetSnapshot) {
        calories = snapshot.caloriesLeft
    }

    var eaten: Double {
        Double(calories.eaten)
    }

    var goal: Double {
        Double(calories.goal)
    }

    /// No goal only before the app has written its first snapshot.
    var hasGoal: Bool {
        calories.hasGoal
    }

    var isOver: Bool {
        calories.isOver
    }

    var progress: Double {
        hasGoal ? eaten / goal : 0
    }

    func figure(_ strings: WidgetStrings) -> String {
        hasGoal ? strings.integer(Double(abs(calories.left))) : "–"
    }

    func unit(_ strings: WidgetStrings) -> String {
        isOver ? strings.kcalOver : strings.kcalLeft
    }

    func color(_ tone: WidgetTone) -> Color {
        isOver ? tone.destructive : tone.accent
    }

    /// "2001 / 2200 kcal".
    func meta(_ strings: WidgetStrings) -> String {
        "\(strings.integer(eaten)) / \(strings.integer(goal)) kcal"
    }

    func spoken(_ strings: WidgetStrings) -> String {
        "\(figure(strings)) \(unit(strings)), \(strings.eaten(strings.integer(eaten))), \(strings.goal(strings.integer(goal)))"
    }
}

/// What a calories headline shows under its bar.
enum WidgetCaptions {
    case none
    /// "2001 / 2200 kcal" in mono, for a small widget.
    case meta
    /// "2001 eaten" left and "2200 goal" right, as on Today.
    case eatenGoal
}

/// The hero number block of Today at widget size: calories left in the accent
/// (the overage in the destructive colour), its unit, a 6-high bar of what is
/// eaten, and the eaten and goal captions.
struct WidgetCaloriesHero: View {
    let snapshot: WidgetSnapshot
    let tone: WidgetTone
    var figureType: LedgerType = WidgetType.hero
    /// The unit on the figure's baseline; below it on a narrow widget.
    var unitBeside = true
    var captions: WidgetCaptions = .eatenGoal

    private var strings: WidgetStrings {
        snapshot.strings
    }

    private var calories: WidgetCaloriesLeft {
        WidgetCaloriesLeft(snapshot)
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            if unitBeside {
                HStack(alignment: .firstTextBaseline, spacing: 6) {
                    figure
                    unit
                }
            } else {
                figure
                unit
                    .padding(.top, 2)
            }
            LedgerBar(
                value: calories.progress,
                tint: calories.color(tone),
                height: 6,
                track: tone.hairline,
                accentable: true
            )
            .padding(.top, 10)
            WidgetCaloriesCaptions(snapshot: snapshot, tone: tone, captions: captions)
        }
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(strings.calories)
        .accessibilityValue(calories.spoken(strings))
    }

    private var figure: some View {
        WidgetFigure(text: calories.figure(strings), type: figureType, color: calories.color(tone), accentable: true)
    }

    private var unit: some View {
        Text(calories.unit(strings))
            .ledgerType(WidgetType.unit)
            .foregroundStyle(tone.ink)
            .lineLimit(1)
            .minimumScaleFactor(0.8)
            .layoutPriority(1)
    }
}

private struct WidgetCaloriesCaptions: View {
    let snapshot: WidgetSnapshot
    let tone: WidgetTone
    let captions: WidgetCaptions

    private var strings: WidgetStrings {
        snapshot.strings
    }

    var body: some View {
        let calories = WidgetCaloriesLeft(snapshot)
        switch captions {
        case .none:
            EmptyView()
        case .meta:
            Text(calories.meta(strings))
                .ledgerType(WidgetType.meta)
                .foregroundStyle(tone.secondary)
                .lineLimit(1)
                .minimumScaleFactor(0.7)
                .padding(.top, 6)
        case .eatenGoal:
            HStack(alignment: .firstTextBaseline, spacing: 6) {
                Text(caption(strings.eaten, calories.eaten))
                Spacer(minLength: 0)
                Text(caption(strings.goal, calories.goal))
            }
            .ledgerType(WidgetType.label)
            .foregroundStyle(tone.secondary)
            .lineLimit(1)
            .minimumScaleFactor(0.75)
            .padding(.top, 6)
        }
    }

    /// "2001 eaten" with the figure in mono.
    private func caption(_ sentence: (String) -> String, _ value: Double) -> AttributedString {
        let figure = strings.integer(value)
        var text = AttributedString(sentence(figure))
        if let range = text.range(of: figure) {
            text[range].font = WidgetType.meta.font
        }
        return text
    }
}

/// One column of the macro row: label, mono value with its "/goal", thin bar.
struct WidgetMacroColumn: Identifiable {
    let id: String
    let label: String
    let value: String
    let suffix: String
    let progress: Double
    let tint: Color
}

/// The macro columns of Today: a 12 secondary label, the mono value with its
/// secondary "/goal", and a 4-high bar in the macro colour on a hairline track.
struct WidgetMacroColumns: View {
    let columns: [WidgetMacroColumn]
    let tone: WidgetTone
    var valueType: LedgerType = WidgetType.value

    var body: some View {
        HStack(alignment: .top, spacing: 12) {
            ForEach(columns) { column in
                WidgetMacroColumnView(column: column, tone: tone, valueType: valueType)
            }
        }
    }

    /// Protein, carbs, fat and fiber against the day's goals.
    static func macros(_ snapshot: WidgetSnapshot) -> [WidgetMacroColumn] {
        [WidgetMetric.protein, .carbs, .fat, .fiber].map { metric in
            let value = metric.value(in: snapshot)
            let goal = metric.goal(in: snapshot)
            return WidgetMacroColumn(
                id: metric.rawValue,
                label: metric.name(snapshot.strings),
                value: snapshot.strings.integer(value),
                suffix: "/\(snapshot.strings.integer(goal))",
                progress: goal > 0 ? value / goal : 0,
                tint: metric.tint
            )
        }
    }
}

private struct WidgetMacroColumnView: View {
    let column: WidgetMacroColumn
    let tone: WidgetTone
    let valueType: LedgerType

    var body: some View {
        VStack(alignment: .leading, spacing: 3) {
            Text(column.label)
                .ledgerType(WidgetType.label)
                .foregroundStyle(tone.secondary)
                .lineLimit(1)
                .minimumScaleFactor(0.75)
            HStack(alignment: .firstTextBaseline, spacing: 0) {
                Text(column.value)
                    .ledgerType(valueType)
                    .foregroundStyle(tone.ink)
                Text(column.suffix)
                    .ledgerType(WidgetType.suffix)
                    .foregroundStyle(tone.secondary)
            }
            .lineLimit(1)
            .minimumScaleFactor(0.6)
            LedgerBar(
                value: column.progress,
                tint: tone.tint(column.tint),
                height: 4,
                track: tone.hairline,
                accentable: true
            )
            .padding(.top, 3)
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(column.label)
        .accessibilityValue(column.value + column.suffix)
    }
}

/// The metric a macro widget tracks, as plain data the views can take (the
/// widget's configuration enum, `MacroKindAppEnum`, maps onto it).
enum WidgetMetric: String, CaseIterable, Sendable {
    case calories
    case protein
    case carbs
    case fat
    case fiber

    /// The accent for calories, the macro colours for the rest. Only ever on
    /// thin bars, and on the calorie figure.
    var tint: Color {
        switch self {
        case .calories: Ledger.accent
        case .protein: Ledger.protein
        case .carbs: Ledger.carbs
        case .fat: Ledger.fat
        case .fiber: Ledger.fiber
        }
    }

    func name(_ strings: WidgetStrings) -> String {
        switch self {
        case .calories: strings.calories
        case .protein: strings.protein
        case .carbs: strings.carbs
        case .fat: strings.fat
        case .fiber: strings.fiber
        }
    }

    func value(in snapshot: WidgetSnapshot) -> Double {
        switch self {
        case .calories: snapshot.calories
        case .protein: snapshot.protein
        case .carbs: snapshot.carbs
        case .fat: snapshot.fat
        case .fiber: snapshot.fiber
        }
    }

    func goal(in snapshot: WidgetSnapshot) -> Double {
        switch self {
        case .calories: snapshot.calorieGoal
        case .protein: snapshot.proteinGoal
        case .carbs: snapshot.carbGoal
        case .fat: snapshot.fatGoal
        case .fiber: snapshot.fiberGoal
        }
    }
}

/// The label of a Ledger primary button: solid ink with on-ink text. Where the
/// system flattens colours (tinted, Lock Screen) it becomes the secondary
/// look, an ink outline, so the text never vanishes into its own fill.
struct WidgetInkButtonLabel: View {
    let title: String
    var systemImage: String?
    let tone: WidgetTone
    var height: CGFloat = 36

    var body: some View {
        HStack(spacing: 6) {
            if let systemImage {
                Image(systemName: systemImage)
            }
            Text(title)
        }
        .ledgerType(WidgetType.button)
        .lineLimit(1)
        .minimumScaleFactor(0.8)
        .foregroundStyle(tone.fullColor ? Ledger.onInk : tone.ink)
        .padding(.horizontal, 12)
        .frame(maxWidth: .infinity, minHeight: height)
        .background {
            let shape = RoundedRectangle(cornerRadius: Ledger.Radius.control, style: .continuous)
            if tone.fullColor {
                shape.fill(Ledger.ink)
            } else {
                shape.strokeBorder(tone.ink, lineWidth: Ledger.Metric.rule)
            }
        }
    }
}

/// The accent "+" of a row that logs a food, as on Today's favorites.
struct WidgetPlusGlyph: View {
    let tone: WidgetTone

    var body: some View {
        Image(systemName: "plus")
            .font(.system(size: 15, weight: .semibold))
            .foregroundStyle(tone.accent)
            .widgetAccentable()
            .frame(width: 28, height: 28)
            .contentShape(Rectangle())
    }
}

/// A food's name over its calories per serving, with its photo when the app has
/// cached one.
struct WidgetFoodLabel: View {
    let food: WidgetSnapshot.FavoriteFood
    let strings: WidgetStrings
    let tone: WidgetTone
    var showsThumbnail = false

    var body: some View {
        HStack(spacing: 8) {
            if showsThumbnail, let thumbnail = WidgetFoodThumbnail(imageUrl: food.imageUrl, size: 24) {
                thumbnail
            }
            VStack(alignment: .leading, spacing: 1) {
                Text(food.name)
                    .ledgerType(WidgetType.rowStrong)
                    .foregroundStyle(tone.ink)
                    .lineLimit(1)
                Text("\(strings.integer(food.calories)) kcal")
                    .ledgerType(WidgetType.meta)
                    .foregroundStyle(tone.secondary)
                    .lineLimit(1)
            }
            Spacer(minLength: 0)
        }
        .contentShape(Rectangle())
    }
}

/// One quiet line in place of content (no favorites yet).
struct WidgetMessage: View {
    let text: String
    let tone: WidgetTone

    var body: some View {
        Text(text)
            .ledgerType(WidgetType.message)
            .foregroundStyle(tone.secondary)
            .multilineTextAlignment(.center)
            .frame(maxWidth: .infinity, maxHeight: .infinity)
    }
}

/// Square food thumbnail for the favorites widget.
///
/// Renders only what `LocalImageStore` already holds on disk — the app warms
/// the favorites' images into it on every snapshot publish. Deliberately no
/// `AsyncImage` and no download: a widget extension has no business doing
/// network I/O, and the ~30 MB address-space budget rules out full-size
/// decodes, so the bytes go through `CGImageSourceCreateThumbnailAtIndex`.
struct WidgetFoodThumbnail: View {
    private let image: UIImage
    private let size: CGFloat

    /// Fails when nothing is cached for `imageUrl`, so callers write
    /// `if let thumbnail = WidgetFoodThumbnail(...)` and a row without a
    /// picture keeps its plain layout — an always-present view would still
    /// cost its stack's spacing while drawing nothing.
    init?(imageUrl: String?, size: CGFloat) {
        // Scale for the densest screen a widget of ours can land on.
        guard let image = LocalImageStore.thumbnail(for: imageUrl, maxPixel: Int(size * 3)) else {
            return nil
        }
        self.image = image
        self.size = size
    }

    var body: some View {
        Image(uiImage: image)
            .resizable()
            .interpolation(.medium)
            .widgetAccentedRenderingMode(.desaturated)
            .aspectRatio(contentMode: .fill)
            .frame(width: size, height: size)
            .clipShape(RoundedRectangle(cornerRadius: 6, style: .continuous))
            .accessibilityHidden(true)
    }
}

extension View {
    /// The Ledger ground behind a widget, edge to edge. The system removes it
    /// where a widget has no background of its own (tinted, Lock Screen,
    /// StandBy).
    func bissbilanzWidgetBackground() -> some View {
        containerBackground(for: .widget) {
            Ledger.ground
        }
    }

    /// Widgets are fixed canvases: text grows with Dynamic Type up to a size
    /// the layouts still hold.
    func widgetTypeLimit() -> some View {
        dynamicTypeSize(...DynamicTypeSize.xLarge)
    }
}
