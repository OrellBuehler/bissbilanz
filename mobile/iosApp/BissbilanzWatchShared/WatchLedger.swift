import SwiftUI

/// The Ledger type scale at watch size, shared by the watch app and its
/// complications: Geist for text, Geist Mono for every number, at the sizes the
/// Wear OS app uses. They follow the watch's text size setting.
enum WatchType {
    /// The calories-left figure.
    static var hero: LedgerType { LedgerType(face: .monoMedium, size: 40, tracking: -1.6, relativeTo: .largeTitle) }
    /// The headline number of the weight and sleep pages, and of an estimate.
    static var figure: LedgerType { LedgerType(face: .monoMedium, size: 34, tracking: -1.2, relativeTo: .title) }
    /// Stepper values.
    static var stepper: LedgerType { LedgerType(face: .monoMedium, size: 20, relativeTo: .title3) }
    /// Macro values under the hero.
    static var value: LedgerType { LedgerType(face: .monoMedium, size: 13, relativeTo: .footnote) }
    /// Right-aligned and secondary numbers in rows: "520", "146 kcal".
    static var rowValue: LedgerType { LedgerType(face: .monoRegular, size: 13, relativeTo: .footnote) }
    /// "1460 / 2200 kcal", "−0.4 kg".
    static var meta: LedgerType { LedgerType(face: .monoRegular, size: 12, relativeTo: .caption) }
    /// A food's name at the top of its log page.
    static var title: LedgerType { LedgerType(face: .semibold, size: 16, tracking: -0.2, relativeTo: .headline) }
    /// Row labels.
    static var body: LedgerType { LedgerType(face: .regular, size: 15, relativeTo: .body) }
    /// The unit beside or under a figure: "kcal left".
    static var unit: LedgerType { LedgerType(face: .medium, size: 13, relativeTo: .footnote) }
    /// Captions and status lines.
    static var label: LedgerType { LedgerType(face: .regular, size: 12, relativeTo: .caption) }
    /// The P / C / F / Fb over the macro bars.
    static var macroLabel: LedgerType { LedgerType(face: .regular, size: 11, relativeTo: .caption2) }
    /// Section headers and the line above a page's figure.
    static var eyebrow: LedgerType {
        LedgerType(face: .semibold, size: 11, tracking: 1.1, relativeTo: .caption2, uppercase: true)
    }

    /// Button labels.
    static var button: LedgerType { LedgerType(face: .semibold, size: 15, relativeTo: .body) }

    /// Side inset of a scrolling page, so rows and their values clear the
    /// screen's rounded edge and the scroll indicator.
    static let pageInset: CGFloat = 8
}

/// Today's headline in the phone's terms: calories left of the (activity-
/// adjusted) goal the phone sends, or by how much it is exceeded, from whole
/// kcal as Today takes them (`CaloriesLeft`).
struct WatchCaloriesLeft {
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

    /// No goal only before the phone has sent anything.
    var hasGoal: Bool {
        calories.hasGoal
    }

    var isOver: Bool {
        calories.isOver
    }

    var progress: Double {
        hasGoal ? min(max(eaten / goal, 0), 1) : 0
    }

    var color: Color {
        isOver ? Ledger.destructive : Ledger.accent
    }

    func figure(_ strings: WatchStrings) -> String {
        hasGoal ? strings.integer(Double(abs(calories.left))) : "–"
    }

    func unit(_ strings: WatchStrings) -> String {
        isOver ? strings.kcalOver : strings.kcalLeft
    }
}
