import XCTest

/// Scan the barcode of a food already in the store and log it. The simulator has no camera, so the
/// scanner reads the code from `UI_TEST_SCANNED_BARCODE` (see `UITestLaunch` in the app) and runs
/// the same lookup and log step a real scan does.
final class BarcodeWorkflowTests: WorkflowUITestCase {
    func testScanAKnownBarcodeAndLogIt() throws {
        let barcode = "2912345678901"
        let yogurt = TestFood(name: "Test Yogurt", calories: 120, protein: 10, carbs: 8, fat: 6, fiber: 2, barcode: barcode)
        try launch(foods: [yogurt], scannedBarcode: barcode)
        awaitToday()
        awaitDayTotals(.zero)

        openLogFood()
        tap(button(labeled: "Scan Barcode"), "Scan Barcode in Log food")
        tap(element("stepper.plus"), "More on the servings")
        let (logButton, meal) = logToButton()
        logButton.tap()
        waitUntilGone(logButton, "the scanned food's log form")
        closeLogFood()

        waitFor(mealOnToday(meal, containing: yogurt.name), "\(yogurt.name) under \(meal) on Today")
        awaitDayTotals(yogurt.totals(1.5))
    }
}
