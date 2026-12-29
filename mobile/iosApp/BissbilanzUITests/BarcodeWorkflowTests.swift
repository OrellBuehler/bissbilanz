import XCTest

/// Scan the barcode of a food already in the store and log it. The simulator has no camera, so the
/// scanner reads the code from `UI_TEST_SCANNED_BARCODE` (see `UITestLaunch` in the app) and runs
/// the same lookup and log step a real scan does.
final class BarcodeWorkflowTests: WorkflowUITestCase {
    override class var launchesWithoutAnimations: Bool {
        false
    }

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

    /// Correct the scanned food from its log form: Edit is one tap away and saving comes back to the
    /// form with the new values. The values are turned into ones per 100 g, so nothing is typed.
    func testCorrectAScannedFoodAndLogIt() throws {
        let barcode = "2912345678925"
        let muesli = TestFood(
            name: "Test Muesli", servingSize: 200, calories: 150, protein: 5, carbs: 20, fat: 4, fiber: 3, barcode: barcode
        )
        try launch(foods: [muesli], scannedBarcode: barcode)
        awaitToday()

        openLogFood()
        tap(button(labeled: "Scan Barcode"), "Scan Barcode in Log food")
        tap(button(labeled: "Edit Food"), "Edit Food on the scanned food's log form")
        let basis = element(matching: NSPredicate(format: "label == %@", "Values per"))
        waitFor(basis, "the Values per menu")
        reveal(basis)
        basis.tap()
        tap(button(labeled: "Per 100 g"), "Per 100 g in the menu")
        saveFoodForm()

        let (logButton, meal) = logToButton()
        logButton.tap()
        waitUntilGone(logButton, "the scanned food's log form")
        closeLogFood()

        waitFor(mealOnToday(meal, containing: muesli.name), "\(muesli.name) under \(meal) on Today")
        awaitDayTotals(muesli.totals(2))
    }

    /// Delete the scanned food on its page: the log form it was opened from goes with it, since
    /// logging or editing there would bring the deleted food back.
    func testDeletingAScannedFoodClosesItsLogForm() throws {
        let barcode = "2912345678932"
        let quark = TestFood(name: "Test Quark", calories: 70, protein: 12, carbs: 4, fat: 0.2, fiber: 0, barcode: barcode)
        try launch(foods: [quark], scannedBarcode: barcode)
        awaitToday()

        openLogFood()
        tap(button(labeled: "Scan Barcode"), "Scan Barcode in Log food")
        tap(button(labeled: "Details"), "Details on the scanned food's log form")
        // The More tab below the sheets has the same label.
        let menu = app.buttons
            .matching(NSPredicate(format: "label == 'More' AND NOT identifier BEGINSWITH 'tab.'")).firstMatch
        tap(menu, "the food page's More menu")
        tap(button(labeled: "Delete"), "Delete in the More menu")
        waitUntilGone(button(labelStartingWith: "Log with details"), "the More menu")
        tap(button(labeled: "Delete"), "Delete in the confirmation")

        // Both the food's page and the log form have a "Log to" button.
        waitUntilGone(button(labelStartingWith: "Log to "), "the deleted food's page and log form")
    }
}
