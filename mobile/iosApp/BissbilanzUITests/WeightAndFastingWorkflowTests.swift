import XCTest

/// Smoke tests for body tracking: a weight entry lands in History, and a fast started and ended
/// lands in the fasting history.
final class WeightAndFastingWorkflowTests: WorkflowUITestCase {
    func testLogAWeight() throws {
        try launch()
        awaitToday()

        openFromMore("Weight")
        tap(button(labeled: "Log Weight"), "Log Weight")
        type("72.4", into: app.textFields["Weight (kg)"], "the weight field")
        tap(button(labeled: "Save"), "Save on the weight")
        waitUntilGone(app.textFields["Weight (kg)"], "the weight form")
        waitFor(
            app.buttons.matching(NSPredicate(format: "label CONTAINS %@", "72.4 kg")).firstMatch,
            "the new weight in History"
        )
    }

    func testStartAndEndAFast() throws {
        try launch()
        awaitToday()

        openFromMore("Fasting")
        let noFasts = element(matching: NSPredicate(format: "label BEGINSWITH %@", "No fasts yet"))
        waitFor(noFasts, "the empty fasting history")
        tap(element("fasting.start"), "Start Fast")
        tap(element("fasting.end"), "End Fast")
        let confirm = app.buttons.matching(NSPredicate(
            format: "label == %@ AND identifier != %@",
            "End Fast",
            "fasting.end"
        )).firstMatch
        tap(confirm, "End Fast in the confirmation")
        waitFor(element("fasting.start"), "Start Fast once the fast has ended")
        waitUntilGone(noFasts, "the empty fasting history")
    }
}
