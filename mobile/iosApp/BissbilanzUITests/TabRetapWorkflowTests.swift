import XCTest

/// The tab bar acts like the system one: a tap on another tab switches to it and keeps the screen
/// it was left on, a tap on the tab showing takes it back to its first screen. The chat overview
/// Today pushes needs an account, so Today's layout editor stands in for it here. Each popped
/// screen is opened again afterwards: a destination whose state stayed set after the pop would not.
final class TabRetapWorkflowTests: WorkflowUITestCase {
    override class var launchesWithoutAnimations: Bool {
        false
    }

    private var layoutEditor: XCUIElement {
        element(matching: NSPredicate(format: "label == %@", "Dashboard layout"))
    }

    private var backButton: XCUIElement {
        app.navigationBars.buttons["BackButton"]
    }

    func testRetapGoesBackToTheFirstScreen() throws {
        try launch()
        awaitTodayRoot()

        // Before any switch, while the app is still on its landing tab.
        openLayoutEditor()
        openTab("home")
        awaitTodayRoot()

        openLayoutEditor()
        openTab("foods")
        waitUntilGone(layoutEditor, "Today's layout editor behind Foods")
        openTab("home")
        waitFor(layoutEditor, "the layout editor, still open on Today")
        openTab("home")
        awaitTodayRoot()

        // Pushed through `navigationDestination(isPresented:)`.
        openTab("foods")
        openImportPackage()
        openTab("foods")
        waitUntilGone(backButton, "the import screen")
        openImportPackage()
        openTab("foods")
        waitUntilGone(backButton, "the import screen")

        openFromMore("Fasting")
        waitFor(element("fasting.start"), "the Fasting screen")
        openTab("settings")
        waitUntilGone(element("fasting.start"), "the Fasting screen")
        let row = app.buttons.matching(NSPredicate(format: "label == %@ OR label BEGINSWITH %@", "Fasting", "Fasting,"))
        waitFor(row.firstMatch, "the Fasting row in More")
    }

    /// A widget's plain tap opens the dashboard, not a screen left pushed on Today.
    func testWidgetTapOpensTodaysFirstScreen() throws {
        try launch()
        awaitTodayRoot()

        openLayoutEditor()
        openTab("foods")
        waitUntilGone(layoutEditor, "Today's layout editor behind Foods")
        let widgetLink = try XCTUnwrap(URL(string: "bissbilanz://today"))
        app.open(widgetLink)
        awaitTodayRoot()
    }

    private func openLayoutEditor() {
        tap(button(labeled: "Edit dashboard"), "Edit dashboard on Today")
        waitFor(layoutEditor, "the dashboard layout editor")
    }

    private func openImportPackage() {
        tap(element("foods.overflow"), "the Foods overflow menu")
        tap(button(labeled: "Import food package"), "Import food package in the menu")
        waitFor(backButton, "the back button of the import screen")
        waitFor(element(matching: NSPredicate(format: "label == %@", "Import food package")), "the import screen")
    }

    /// Today's first screen, which hides the navigation bar.
    private func awaitTodayRoot() {
        waitUntilGone(layoutEditor, "the layout editor")
        awaitToday()
        waitUntilGone(app.navigationBars.firstMatch, "a navigation bar on Today's first screen")
    }
}
