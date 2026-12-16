import XCTest

/// Create a food in the app, log it, then edit the food. Editing a food changes the macros
/// shown for entries that use it (docs/ai-chat.md), so Today follows the edit.
final class CreateFoodWorkflowTests: WorkflowUITestCase {
    override class var launchesWithoutAnimations: Bool {
        true
    }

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
        submitSearch()
        let row = waitFor(button(labelStartingWith: "\(granola.name), "), "the row of \(granola.name) in Foods")
        row.press(forDuration: 1.2)
        tap(button(labeled: "Edit Food"), "Edit Food in the row's menu")
        fillMacros(edited, replacing: true)
        saveFoodForm()
        waitFor(button(labelStartingWith: "\(granola.name), \(whole(edited.calories)) calories"), "Foods to list the edited food")

        openTab("home")
        awaitToday()
        awaitDayTotals(edited.totals(1))
    }
}
