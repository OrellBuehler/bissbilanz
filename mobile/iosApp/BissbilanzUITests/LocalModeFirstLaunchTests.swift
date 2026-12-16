import XCTest

/// A first launch without an account: the sign-in screen, Continue without account, then a food
/// created and logged on the device alone. Moving that data into an account on sign-in needs the
/// provider's web sign-in and a server, so it is left to the Android suite and the unit tests of
/// the migrator.
final class LocalModeFirstLaunchTests: WorkflowUITestCase {
    override class var launchesWithoutAnimations: Bool {
        true
    }

    func testLogWithoutAnAccount() throws {
        let toast = TestFood(name: "Test Toast", calories: 90, protein: 3, carbs: 15, fat: 1, fiber: 2)
        try launch(fresh: true)

        tap(button(labeled: "Continue without account"), "Continue without account")
        awaitToday()
        awaitDayTotals(.zero)

        createFood(toast)
        openTab("home")
        openLogFood()
        chooseMeal("Snacks")
        logFromSearch(toast, servings: 2)
        closeLogFood()

        waitFor(mealOnToday("Snacks", containing: toast.name), "\(toast.name) under Snacks on Today")
        awaitDayTotals(toast.totals(2))
    }
}
