import XCTest

/// Rate a food on its page: the stars show while the page stays open, "Remove" takes them away and
/// "Undo" brings them back.
final class RateFoodWorkflowTests: WorkflowUITestCase {
    override class var launchesWithoutAnimations: Bool {
        false
    }

    func testStarsShowAtOnceAndCanBeRemoved() throws {
        let curry = TestFood(name: "Test Curry", calories: 130, protein: 9, carbs: 15, fat: 4, fiber: 2)
        try launch(foods: [curry])
        awaitToday()

        openTab("foods")
        tap(button(labelStartingWith: "\(curry.name), "), "the row of \(curry.name) in Foods")
        tap(button(labeled: "Details"), "Details on the log form")

        let star = element("rating.star.4")
        waitFor(star, "the stars on the food's page")
        scrollTo(star, "the stars")
        star.tap()
        waitFor(app.staticTexts["4 of 5"], "4 of 5 on the open page")

        tap(button(labeled: "Remove rating"), "Remove in the rating's header")
        waitUntilGone(app.staticTexts["4 of 5"], "4 of 5")

        tap(button(labeled: "Undo"), "Undo in the rating's header")
        waitFor(app.staticTexts["4 of 5"], "4 of 5 after Undo")
    }
}
