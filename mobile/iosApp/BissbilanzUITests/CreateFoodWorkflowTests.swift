import XCTest

/// Create a food in the app, log it, then edit the food. Editing a food changes the macros
/// shown for entries that use it (docs/ai-chat.md), so Today follows the edit.
final class CreateFoodWorkflowTests: WorkflowUITestCase {
    func testCreateLogAndEditAFood() throws {
        let granola = TestFood(name: "Test Granola", calories: 450, protein: 10, carbs: 64, fat: 16, fiber: 7)
        let edited = TestFood(name: granola.name, calories: 520, protein: 12, carbs: 70, fat: 20, fiber: 9)
        try launch()
        awaitToday()

        createFood(granola)
        openTab("home")
        openLogFood()
        chooseMeal("Lunch")
        logFromSearch(granola, servings: 1)
        closeLogFood()
        waitFor(mealOnToday("Lunch", containing: granola.name), "\(granola.name) under Lunch on Today")
        awaitDayTotals(granola.totals(1))

        openTab("foods")
        type(granola.name, into: app.textFields["foodSearch.field"], "the Foods search field")
        let row = waitFor(button(labelStartingWith: "\(granola.name), "), "the row of \(granola.name) in Foods")
        row.press(forDuration: 1.2)
        tap(button(labeled: "Edit Food"), "Edit Food in the row's menu")
        fillMacros(edited, replacing: true)
        tap(button(labeled: "Save"), "Save on the food form")
        waitUntilGone(app.textFields["Calories (kcal)"], "the food form")
        waitFor(button(labelStartingWith: "\(granola.name), \(whole(edited.calories)) calories"), "Foods to list the edited food")

        openTab("home")
        awaitToday()
        // Today has its figures once its headline shows, so the known bug below costs a short
        // look rather than the full wait.
        let options = XCTExpectedFailure.Options()
        let followsEdit = "Today to read \(whole(edited.calories)) eaten"
        options.issueMatcher = { $0.compactDescription.contains(followsEdit) }
        XCTExpectFailure(
            """
            Known bug: Local mode keeps the macros an entry was logged with. \
            FoodRepository.updateFood rewrites the food but no entry that uses it, so Today \
            keeps the old figures until the user signs in; the upload then hands the entries to \
            the server, which joins them to the edited food, and the numbers change. Android's \
            Local mode stores entries the same way.
            """,
            options: options
        ) {
            awaitDayTotals(edited.totals(1), timeout: 3)
        }
    }
}
