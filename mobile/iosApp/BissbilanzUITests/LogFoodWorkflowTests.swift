import XCTest

/// Log food from search into a chosen meal, then edit and delete the entry; Today's figures
/// follow each step.
final class LogFoodWorkflowTests: WorkflowUITestCase {
    func testLogEditAndDeleteAnEntry() throws {
        let oats = TestFood(name: "Test Oats", calories: 380, protein: 14, carbs: 60, fat: 8, fiber: 10)
        try launch(foods: [oats])
        awaitToday()
        awaitDayTotals(.zero)

        openLogFood()
        chooseMeal("Dinner")
        logFromSearch(oats, servings: 2)
        closeLogFood()

        waitFor(mealOnToday("Dinner", containing: oats.name), "\(oats.name) under Dinner on Today")
        awaitDayTotals(oats.totals(2))

        tap(mealOnToday("Dinner", containing: oats.name), "the Dinner rows")
        tap(dayLogRow(oats.name, calories: oats.calories * 2), "the day log row of 2 servings")
        tap(element("stepper.plus"), "More on the entry's servings")
        tap(button(labeled: "Save"), "Save on the entry")
        waitFor(dayLogRow(oats.name, calories: oats.calories * 2.5), "the day log row of 2.5 servings")
        back()
        awaitDayTotals(oats.totals(2.5))

        tap(mealOnToday("Dinner", containing: oats.name), "the Dinner rows")
        let row = dayLogRow(oats.name, calories: oats.calories * 2.5)
        waitFor(row, "the day log row of 2.5 servings")
        row.swipeLeft()
        let delete = button(labeled: "Delete")
        if delete.waitForExistence(timeout: 3) {
            delete.tap()
        }
        waitUntilGone(row, "the deleted row")
        back()

        waitUntilGone(element("today.meal.dinner"), "the Dinner rows on Today")
        awaitDayTotals(.zero)
    }
}
