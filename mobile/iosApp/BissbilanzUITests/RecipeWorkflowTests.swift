import XCTest

/// Build a recipe of two foods for two servings, log one serving from Log food, and find half the
/// recipe's macros on Today.
final class RecipeWorkflowTests: WorkflowUITestCase {
    func testBuildARecipeAndLogOneServing() throws {
        let rice = TestFood(name: "Test Rice", servingSize: 200, calories: 260, protein: 6, carbs: 56, fat: 2, fiber: 2)
        let lentils = TestFood(name: "Test Lentils", calories: 116, protein: 10, carbs: 20, fat: 2, fiber: 8)
        let recipe = "Test Bowl"
        let perServing = (rice.totals(1) + lentils.totals(1)) / 2
        try launch(foods: [rice, lentils])
        awaitToday()

        openTab("foods")
        tap(button(labeled: "Create"), "the Foods create menu")
        tap(button(labeled: "Create Recipe"), "Create Recipe in the menu")
        type(recipe, into: app.textFields["Recipe Name"], "the recipe's name field")
        replace(app.textFields["Total Servings"], with: "2", "the Total Servings field")
        addIngredient(rice)
        addIngredient(lentils)
        tap(button(labeled: "Save"), "Save on the recipe")
        waitUntilGone(app.textFields["Recipe Name"], "the recipe form")

        openTab("home")
        openLogFood()
        type(recipe, into: app.textFields["foodSearch.field"], "the Log food search field")
        tap(button(labeled: "Recipes"), "the Recipes tab")
        tap(button(labeled: "Log \(recipe)"), "Log on the \(recipe) row")
        let (logButton, meal) = logToButton()
        logButton.tap()
        waitUntilGone(logButton, "the recipe's log form")
        closeLogFood()

        waitFor(mealOnToday(meal, containing: recipe), "\(recipe) under \(meal) on Today")
        awaitDayTotals(perServing)
    }

    /// Adds one serving of [food]: the picker pops back to the recipe once a food is picked. The
    /// form is a list, so Add Ingredient only exists once it is scrolled near.
    private func addIngredient(_ food: TestFood) {
        let add = button(labeled: "Add Ingredient")
        dismissKeyboard()
        scrollTo(add, "Add Ingredient")
        reveal(add)
        add.tap()
        let search = app.textFields.matching(NSPredicate(
            format: "identifier == %@ OR placeholderValue == %@",
            "foodPicker.search",
            "Search foods..."
        )).firstMatch
        type(food.name, into: search, "the ingredient search field")
        tap(button(labelStartingWith: "\(food.name), "), "\(food.name) in the ingredient results")
        waitUntilGone(search, "the ingredient picker")
    }
}
