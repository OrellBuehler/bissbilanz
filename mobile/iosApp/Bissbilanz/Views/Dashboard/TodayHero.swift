import Foundation

/// Which number leads Today, from the account's `todayHeroFigure`. Matched
/// exactly: anything else (absent, unknown, other casing, empty) is `remaining`.
enum TodayHeroFigure: String, CaseIterable, Sendable {
    case remaining
    case eaten
    case budget

    init(stored: String?) {
        self = stored.flatMap(Self.init(rawValue:)) ?? .remaining
    }
}

/// Today's big number ("Today's big number" in the root CLAUDE.md), pinned by
/// `tests/fixtures/shared/today-hero.json` with the web's `todayHero`. Eaten and
/// goal are rounded half up first; every figure and caption comes from them.
struct TodayHero: Equatable, Sendable {
    enum Label: String, Sendable {
        case left, over, eaten, budget, kcal
    }

    enum Tone: String, Sendable {
        case accent, destructive
    }

    struct Caption: Equatable, Sendable {
        enum Kind: String, Sendable {
            case eaten, left, over, goal
        }

        let kind: Kind
        let value: Int
    }

    let eaten: Int
    let goal: Int?
    let figure: Int
    let label: Label
    let tone: Tone
    let over: Bool
    let progress: Double?
    let leftCaption: Caption?
    let rightCaption: Caption?
    let activityNote: Int?

    static func resolve(mode: String?, eaten rawEaten: Double, goal rawGoal: Double?, activityBonus: Int) -> TodayHero {
        let eaten = wholeKcal(rawEaten)
        let goal = wholeKcal(rawGoal ?? 0)
        guard goal > 0 else {
            return TodayHero(
                eaten: eaten,
                goal: nil,
                figure: eaten,
                label: .kcal,
                tone: .accent,
                over: false,
                progress: nil,
                leftCaption: nil,
                rightCaption: nil,
                activityNote: nil
            )
        }

        let left = goal - eaten
        let over = left < 0
        let balance = Caption(kind: over ? .over : .left, value: abs(left))
        let eatenCaption = Caption(kind: .eaten, value: eaten)
        let goalCaption = Caption(kind: .goal, value: goal)
        let overTone: Tone = over ? .destructive : .accent

        let figure: Int
        let label: Label
        let tone: Tone
        let leftCaption: Caption
        let rightCaption: Caption
        switch TodayHeroFigure(stored: mode) {
        case .remaining:
            figure = abs(left)
            label = over ? .over : .left
            tone = overTone
            leftCaption = eatenCaption
            rightCaption = goalCaption
        case .eaten:
            figure = eaten
            label = .eaten
            tone = overTone
            leftCaption = balance
            rightCaption = goalCaption
        case .budget:
            figure = goal
            label = .budget
            tone = .accent
            leftCaption = eatenCaption
            rightCaption = balance
        }

        return TodayHero(
            eaten: eaten,
            goal: goal,
            figure: figure,
            label: label,
            tone: tone,
            over: over,
            progress: Double(eaten) / Double(goal),
            leftCaption: leftCaption,
            rightCaption: rightCaption,
            activityNote: activityBonus > 0 ? activityBonus : nil
        )
    }

    /// Half up, as the web's `Math.round`: 1234.5 is 1235 and -0.5 is 0.
    static func wholeKcal(_ value: Double) -> Int {
        let down = value.rounded(.down)
        return Int(value - down >= 0.5 ? down + 1 : down)
    }
}
