@testable import Bissbilanz
import SwiftUI
import Testing
import UIKit

extension SnapshotTests {
    /// The training screens on three workouts of the last days, with one running since 11:45
    /// whose last set was closed 40 seconds ago: the overview, the running workout and its
    /// summary, a past workout, the form for a new one, the settings of an exercise, the exercises
    /// and the cardio form, and the workouts of the day on Today.
    @MainActor
    @Suite
    struct Training {
        @Test func overview() async throws {
            try await snapshot { NavigableTab.training.tabRoot }
        }

        @Test func overviewGerman() async throws {
            try await snapshot(locale: .de, styles: [.light]) { NavigableTab.training.tabRoot }
        }

        @Test func workout() async throws {
            try await snapshot(whole: true) { WorkoutView { _ in } }
        }

        @Test func workoutGerman() async throws {
            try await snapshot(locale: .de, styles: [.light]) { WorkoutView { _ in } }
        }

        @Test func workoutSummary() async throws {
            try await snapshot(styles: [.light], running: .complete) { WorkoutView { _ in } }
        }

        @Test func session() async throws {
            try await snapshot(whole: true, running: nil) {
                NavigationStack { TrainingSessionView(sessionId: TrainingDemo.push) }
            }
        }

        @Test func pastWorkoutGerman() async throws {
            try await snapshot(locale: .de, styles: [.light], running: nil) { WorkoutDetailsSheet { _ in } }
        }

        @Test func exerciseSettings() async throws {
            let library = try await TrainingDemo.library(.en)
            let session = try TrainingDemo.pushed(library)
            let item = try #require(session.doc.items.first)
            try await snapshot(styles: [.light]) { WorkoutItemSheet(item: item, library: library) { _ in } }
        }

        @Test func exercises() async throws {
            try await snapshot(styles: [.light]) { NavigationStack { TrainingExercisesView() } }
        }

        @Test func exercise() async throws {
            try await snapshot(styles: [.light]) {
                NavigationStack { TrainingExerciseView(exerciseId: "barbell-bench-press") }
            }
        }

        @Test func cardio() async throws {
            let library = try await TrainingDemo.library(.en)
            try await snapshot(running: nil) { CardioSheet(library: library, last: TrainingDemo.run) }
        }

        @Test func cardioGerman() async throws {
            let library = try await TrainingDemo.library(.de)
            try await snapshot(locale: .de, styles: [.light], running: nil) {
                CardioSheet(library: library, last: TrainingDemo.run)
            }
        }

        @Test func today() async throws {
            try await snapshot(today: TrainingDemo.todaysRun) { DashboardView() }
        }

        @Test func todayEmptyGerman() async throws {
            try await snapshot(locale: .de, styles: [.light], running: nil) { DashboardView() }
        }

        @Test func tabQuestion() async throws {
            try await snapshot(styles: [.light], running: nil) {
                TrainingTabSheet(tabs: [.foods, .favorites], onAdd: {}, onReplace: { _ in })
            }
        }

        /// A fresh seeded app per image, as the screens get.
        private func snapshot<Content: View>(
            locale: AppLocale = .en,
            styles: [UIUserInterfaceStyle] = [.light, .dark],
            whole: Bool = false,
            running: TrainingDemo.Running? = .resting,
            today: TrainingSession? = nil,
            fileID: StaticString = #fileID,
            filePath: StaticString = #filePath,
            testName: String = #function,
            line: UInt = #line,
            column: UInt = #column,
            @ViewBuilder content: () -> Content
        ) async throws {
            try SnapshotEnvironment.require()
            defer { L10n.currentLocale = .en }
            for style in styles {
                let app = try SnapshotApp(locale: locale)
                try await TrainingDemo.seed(app, running: running, today: today)
                let isWhole = whole && style == .light
                let image = try await SnapshotRenderer.screen(app.host(content()), style: style, whole: isWhole)
                assertImageSnapshot(
                    image,
                    named: isWhole ? "\(style.snapshotName)-full" : style.snapshotName,
                    fileID: fileID,
                    filePath: filePath,
                    testName: testName,
                    line: line,
                    column: column
                )
            }
        }
    }
}

/// The demo workouts, tapped together through the same rule as real ones.
@MainActor
private enum TrainingDemo {
    enum Running {
        case resting
        case complete
    }

    static let push = "10000000-0000-4000-8000-000000000001"
    private static let legs = "10000000-0000-4000-8000-000000000002"
    private static let current = "10000000-0000-4000-8000-000000000003"
    private static let minute: Int64 = 60000

    static let run = TrainingCardioEntry(
        id: "10000000-0000-4000-8000-000000000004", activity: "running", date: "2026-06-07",
        startedAt: "2026-06-07T06:10:00.000Z", minutes: 35, distanceM: 6200, workoutEffort: 5, bodyWeightKg: 76.8
    ).session()

    static let todaysRun = TrainingCardioEntry(
        id: "10000000-0000-4000-8000-000000000005", activity: "running", date: "2026-06-10",
        startedAt: "2026-06-10T05:10:00.000Z", minutes: 35, distanceM: 6200, workoutEffort: 5, bodyWeightKg: 76.8
    ).session()

    static func library(_ locale: AppLocale) async throws -> TrainingLibrary {
        try TrainingLibrary(catalog: await TrainingAssets.shared.catalog(), own: [], language: locale.rawValue)
    }

    /// The card on Today comes first, above the meals.
    static func seed(_ app: SnapshotApp, running: Running?, today: TrainingSession?) async throws {
        var changes = PreferencesUpdate()
        changes.trainingEnabled = true
        changes.showTrainingWidget = true
        changes.widgetOrder = [DashboardSection.training.rawValue, DashboardSection.daylog.rawValue]
        _ = try await app.preferencesRepository.update(changes)
        let library = try await library(.en)
        var sessions = try history(library)
        if let today { sessions.append(today) }
        for session in sessions {
            app.trainingRepository.save(TrainingResults.applied(to: session))
        }
        guard let running else { return }
        let started = try workout(current, startedAt: "2026-06-10T09:45:00.000Z", items: pushDay(library))
        let state = switch running {
        case .resting: started.lift(0, kg: 62.5, reps: 8, sets: 2, from: now - 40000 - 3 * minute)
        case .complete: allDone(started, from: now - 40 * minute)
        }
        try app.workoutFile.write(WorkoutDraft(state: state))
        app.workoutStore.reload()
    }

    private static var now: Int64 {
        WorkoutInstant.millis(SnapshotEnvironment.now)
    }

    static func pushed(_ library: TrainingLibrary) throws -> TrainingSession {
        try #require(history(library).first)
    }

    private static func history(_ library: TrainingLibrary) throws -> [TrainingSession] {
        let pushStart = "2026-06-08T17:00:00.000Z"
        let legsStart = "2026-06-05T16:30:00.000Z"
        let pushAt = WorkoutInstant.millis(pushStart)
        let legsAt = WorkoutInstant.millis(legsStart)
        let pushed = try allDone(workout(push, startedAt: pushStart, items: pushDay(library)), from: pushAt + 5 * minute)
        let legItems = try items(["barbell-back-squat", "romanian-deadlift", "standing-calf-raise"], library)
        let squatted = workout(legs, startedAt: legsStart, name: "Legs", items: legItems)
            .lift(0, kg: 82.5, reps: 6, effort: 1, from: legsAt + 6 * minute)
            .lift(1, kg: 70, reps: 8, effort: 2, from: legsAt + 22 * minute)
            .lift(2, kg: 50, reps: 12, from: legsAt + 36 * minute)
        return [
            pushed.apply(.finish(), at: pushAt + 52 * minute).session,
            run,
            squatted.apply(.finish(), at: legsAt + 48 * minute).session,
        ]
    }

    private static func allDone(_ workout: WorkoutState, from start: Int64) -> WorkoutState {
        workout
            .lift(0, kg: 60, reps: 8, effort: 2, from: start)
            .lift(1, kg: 45, reps: 10, effort: 1, from: start + 10 * minute)
            .lift(2, kg: 8, reps: 12, from: start + 20 * minute)
            .lift(3, kg: nil, reps: nil, from: start + 30 * minute)
    }

    private static func pushDay(_ library: TrainingLibrary) throws -> [TrainingItem] {
        try items(["barbell-bench-press", "seated-cable-row", "dumbbell-lateral-raise", "plank"], library)
    }

    private static func items(_ ids: [String], _ library: TrainingLibrary) throws -> [TrainingItem] {
        try ids.map { id in
            let info = try #require(library[id]?.info, "\(id) is no exercise of the catalogue")
            return TrainingItem.new(info, last: nil, rules: library.catalog.rules)
        }
    }

    private static func workout(
        _ id: String, startedAt: String, name: String? = nil, items: [TrainingItem]
    ) -> WorkoutState {
        WorkoutState(
            id: id, date: String(startedAt.prefix(10)), startedAt: startedAt,
            doc: TrainingSessionDoc(
                name: name, bodyWeightKg: 76.8, activity: TrainingValue.strength, items: items
            )
        )
    }
}

extension WorkoutState {
    /// Closes the first `sets` sets of the exercise at `index`, three minutes apart.
    fileprivate func lift(
        _ index: Int, kg: Double?, reps: Int?, effort: Double? = nil, sets: Int = 3, from start: Int64
    ) -> WorkoutState {
        var state = self
        for (number, set) in doc.items[index].sets.prefix(sets).enumerated() {
            let at = start + Int64(number) * 180_000
            if let kg, let reps {
                state = state.apply(.edit(setId: set.id, values: [.kg: kg, .reps: Double(reps)]), at: at)
            }
            state = state.apply(.done(setId: set.id), at: at)
            if state.effortAskedFor == set.id {
                state = state.apply(.effort(setId: set.id, value: effort), at: at)
            }
        }
        return state
    }
}
