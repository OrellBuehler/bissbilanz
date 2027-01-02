import XCTest

/// Switch Training on in Settings, where it takes the place of Favorites in the full tab bar, log
/// a workout of one exercise set by set and a run by hand, and find both in the history; or enter
/// a workout of the past with its exercise.
final class TrainingWorkflowTests: WorkflowUITestCase {
    private let exercise = "Barbell back squat"

    func testLogAWorkoutAndARun() throws {
        try launch()
        awaitToday()
        switchTrainingOn()

        openTab("training")
        tap(element("training.start"), "Start workout")
        addExercise()
        logThreeSets()

        waitFor(app.staticTexts["All sets done"], "the summary after the last set")
        tap(button(labeled: "Finish workout"), "Finish workout")
        waitFor(button(labelStartingWith: "Set 3, 62.5 kg × "), "the last set of the finished workout")
        back()
        waitFor(button(labelStartingWith: "Workout, Today, \(exercise)"), "the workout in the history")

        logARun()
        // The run ended now, so just after midnight it belongs to the day before.
        let startedToday = Calendar.current.isDateInToday(Date(timeIntervalSinceNow: -35 * 60))
        let day = startedToday ? "Today" : "Yesterday"
        waitFor(button(labelStartingWith: "Running, \(day), 35 min"), "the run in the history")
    }

    func testEnterAPastWorkout() throws {
        try launch()
        awaitToday()
        switchTrainingOn()

        openTab("training")
        tap(element("training.enterPast"), "Enter a past workout")
        tap(element("training.saveDetails"), "Continue on the details")
        tap(element("training.addExercise"), "Add exercise in the past workout")
        pickExercise()

        let weight = app.textFields["Weight (kg)"]
        tap(weight, "the weight of the first set")
        awaitFocus(weight, "the weight of the first set")
        weight.typeText("62.5")
        tap(button(labeled: "Hide keyboard"), "Hide keyboard")
        tap(button(labeled: "Done"), "Done on the first set")
        waitFor(button(labelStartingWith: "Set 1, 62.5 kg × "), "the first set, counted")
        back()
        waitFor(button(labelStartingWith: "Workout, "), "the workout in the history")
    }

    private func switchTrainingOn() {
        openTab("settings")
        let toggle = app.switches["settings.training"]
        scrollTo(toggle, "the Training switch")
        toggle.coordinate(withNormalizedOffset: CGVector(dx: 0.93, dy: 0.5)).tap()
        tap(element("training.replace.favorites"), "Training instead of Favorites")
        waitFor(element("tab.training"), "the Training tab")
    }

    private func addExercise() {
        tap(button(labeled: "Add exercise"), "Add exercise in the empty workout")
        pickExercise()
        waitFor(element("workout.done"), "the first set")
    }

    private func pickExercise() {
        let search = app.textFields["Search exercises"]
        tap(search, "the exercise search field")
        awaitFocus(search, "the exercise search field")
        search.typeText("back squat")
        tap(button(labelStartingWith: exercise), "\(exercise) in the results")
    }

    /// The first set asks for its weight, the others take it over. Done closes a set here, so the
    /// keyboard has a button of its own.
    private func logThreeSets() {
        tap(element("workout.done"), "Done without a weight")
        let weight = app.textFields["Weight, kg"]
        awaitFocus(weight, "the missing weight")
        weight.typeText("62.5")
        tap(button(labeled: "Hide keyboard"), "Hide keyboard")
        for number in 1 ... 3 {
            waitFor(app.staticTexts["Set \(number) of 3"], "set \(number)")
            tap(element("workout.done"), "Done on set \(number)")
        }
    }

    private func logARun() {
        tap(element("training.logCardio"), "Log cardio")
        type("35", into: app.textFields["training.minutes"], "the minutes")
        dismissKeyboard()
        let save = element("training.saveCardio")
        tap(save, "Log on the cardio form")
        waitUntilGone(save, "the cardio form")
    }
}
