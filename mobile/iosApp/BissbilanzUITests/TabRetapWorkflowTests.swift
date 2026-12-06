import XCTest

/// The tab bar acts like the system one: a tap on another tab switches to it and keeps the screen
/// it was left on, a tap on the tab showing takes it back to its first screen. The chat overview
/// Today pushes needs an account, so Today's layout editor stands in for it here.
final class TabRetapWorkflowTests: WorkflowUITestCase {
    func testRetapGoesBackToTheFirstScreen() throws {
        try launch()
        awaitToday()

        let layoutEditor = element(matching: NSPredicate(format: "label == %@", "Dashboard layout"))
        tap(button(labeled: "Edit dashboard"), "Edit dashboard on Today")
        waitFor(layoutEditor, "the dashboard layout editor")

        openTab("foods")
        waitUntilGone(layoutEditor, "Today's layout editor behind Foods")
        openTab("home")
        waitFor(layoutEditor, "the layout editor, still open on Today")

        openTab("home")
        waitUntilGone(layoutEditor, "the layout editor")
        awaitToday()

        openFromMore("Fasting")
        waitFor(element("fasting.start"), "the Fasting screen")
        openTab("settings")
        waitUntilGone(element("fasting.start"), "the Fasting screen")
        let row = app.buttons.matching(NSPredicate(format: "label == %@ OR label BEGINSWITH %@", "Fasting", "Fasting,"))
        waitFor(row.firstMatch, "the Fasting row in More")
    }
}
