import XCTest

/// Type the servings of a scanned food instead of stepping to them: a tap on the number selects it
/// wherever it lands, and with the keyboard up the bottom bar stays free for the stepper and the
/// log button.
final class TypeServingsWorkflowTests: WorkflowUITestCase {
    func testReplaceTheServingsAndLogWithTheKeyboardUp() throws {
        let barcode = "2912345678918"
        let skyr = TestFood(name: "Test Skyr", calories: 120, protein: 10, carbs: 8, fat: 6, fiber: 2, barcode: barcode)
        try launch(foods: [skyr], scannedBarcode: barcode)
        awaitToday()

        openLogFood()
        tap(button(labeled: "Scan Barcode"), "Scan Barcode in Log food")
        let servings = waitFor(app.textFields["Servings"], "the servings field")
        let (logButton, meal) = logToButton()

        // The number is right-aligned, so a tap at the left edge puts the cursor before it.
        servings.coordinate(withNormalizedOffset: CGVector(dx: 0.05, dy: 0.5)).tap()
        awaitFocus(servings, "the servings field")
        servings.typeText(XCUIKeyboardKey.delete.rawValue + "3")
        XCTAssertEqual(servings.value as? String, "3", "the servings after deleting and typing")

        let done = waitFor(button(labeled: "Done"), "Done above the keyboard")
        XCTAssertLessThanOrEqual(done.frame.maxY, logButton.frame.minY, "Done should sit above the log button")
        tap(element("stepper.plus"), "More on the servings with the keyboard up")
        XCTAssertEqual(servings.value as? String, "3.5", "the servings after typing and stepping")

        attachScreenshot("Servings typed with the keyboard up")
        logButton.tap()
        waitUntilGone(logButton, "the scanned food's log form")
        closeLogFood()

        waitFor(mealOnToday(meal, containing: skyr.name), "\(skyr.name) under \(meal) on Today")
        awaitDayTotals(skyr.totals(3.5))
    }

    private func attachScreenshot(_ name: String) {
        let screenshot = XCTAttachment(screenshot: app.screenshot())
        screenshot.name = name
        screenshot.lifetime = .keepAlways
        add(screenshot)
    }
}
