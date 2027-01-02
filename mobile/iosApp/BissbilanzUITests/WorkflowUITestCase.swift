import Foundation
import XCTest

/// A whole user workflow tapped through the app. Every test launches a fresh Debug build in
/// Local mode on an in-memory store holding only the foods it passes (`UITestLaunch` in the
/// app), so no test sees another's data and no server is involved. Elements are found by the
/// accessibility identifiers the app sets (`tab.*`, `macroColumn.*`, `today.meal.*`,
/// `stepper*`, `foodSearch.field`, `fasting.*`) or by their English labels, the app being
/// launched in English.
@MainActor
class WorkflowUITestCase: XCTestCase {
    let app = XCUIApplication()

    nonisolated static let timeout: TimeInterval = 20

    /// Launches the app without animations (`-ui_test_animations off`): once the keyboard has been up,
    /// the simulator sometimes never reports them as finished and every later step waits a minute.
    /// Classes that never open the keyboard turn it off, to go through the transitions users see.
    class var launchesWithoutAnimations: Bool {
        true
    }

    override func setUp() async throws {
        continueAfterFailure = false
    }

    // MARK: Launch

    func launch(fresh: Bool = false, foods: [TestFood] = [], scannedBarcode: String? = nil) throws {
        app.launchArguments = ["-ui_test_mode", fresh ? "fresh" : "local", "-app_locale", "en"]
        if Self.launchesWithoutAnimations {
            app.launchArguments += ["-ui_test_animations", "off"]
        }
        let records = try JSONSerialization.data(withJSONObject: foods.map(\.record))
        app.launchEnvironment["UI_TEST_FOODS"] = String(decoding: records, as: UTF8.self)
        if let scannedBarcode {
            app.launchEnvironment["UI_TEST_SCANNED_BARCODE"] = scannedBarcode
        }
        app.launch()
    }

    // MARK: Finding and waiting

    /// The first element carrying the accessibility identifier [identifier], whatever its type.
    func element(_ identifier: String) -> XCUIElement {
        app.descendants(matching: .any).matching(identifier: identifier).firstMatch
    }

    func element(matching predicate: NSPredicate) -> XCUIElement {
        app.descendants(matching: .any).matching(predicate).firstMatch
    }

    func button(labelStartingWith prefix: String) -> XCUIElement {
        app.buttons.matching(NSPredicate(format: "label BEGINSWITH %@", prefix)).firstMatch
    }

    func button(labeled label: String) -> XCUIElement {
        app.buttons.matching(NSPredicate(format: "label == %@", label)).firstMatch
    }

    @discardableResult
    func waitFor(
        _ element: XCUIElement,
        _ description: String,
        timeout: TimeInterval = WorkflowUITestCase.timeout,
        file: StaticString = #filePath,
        line: UInt = #line
    ) -> XCUIElement {
        if !element.waitForExistence(timeout: timeout) {
            fail("\(description) to appear", timeout: timeout, file: file, line: line)
        }
        return element
    }

    func waitUntilGone(
        _ element: XCUIElement,
        _ description: String,
        timeout: TimeInterval = WorkflowUITestCase.timeout,
        file: StaticString = #filePath,
        line: UInt = #line
    ) {
        if !element.waitForNonExistence(timeout: timeout) {
            fail("\(description) to go away", timeout: timeout, file: file, line: line)
        }
    }

    func tap(_ element: XCUIElement, _ description: String, file: StaticString = #filePath, line: UInt = #line) {
        waitFor(element, description, file: file, line: line)
        element.tap()
    }

    /// Taps [element] until [result] shows, three times at most. The simulator sometimes loses a tap:
    /// in the recording the button is pressed, but its action never runs.
    func tap(
        _ element: XCUIElement,
        _ description: String,
        toShow result: XCUIElement,
        _ resultDescription: String,
        file: StaticString = #filePath,
        line: UInt = #line
    ) {
        for _ in 0 ..< 3 {
            tap(element, description, file: file, line: line)
            if result.waitForExistence(timeout: 5) { return }
        }
        fail("\(resultDescription) to appear", timeout: 15, file: file, line: line)
    }

    /// Swipes up until [element] can be tapped, for rows further down a long screen. A row under
    /// the tab bar counts as hittable, but the tap lands on the bar and switches the tab.
    func scrollTo(_ element: XCUIElement, _ description: String, file: StaticString = #filePath, line: UInt = #line) {
        var swipes = 0
        while !isTappable(element), swipes < 10 {
            app.swipeUp()
            swipes += 1
        }
        if !isTappable(element) {
            fail("\(description) to scroll into view", timeout: 0, file: file, line: line)
        }
    }

    /// Swipes [row] to the left and taps [action] under it; a full swipe runs the action by itself
    /// and takes the row away. The simulator sometimes loses a swipe (in the recording the row
    /// does not move at all), so a row that shows no action is swiped again, three times at most.
    func swipe(_ row: XCUIElement, andTap action: XCUIElement) {
        for _ in 0 ..< 3 where row.exists {
            row.swipeLeft()
            if action.waitForExistence(timeout: 3) {
                action.tap()
                return
            }
        }
    }

    private func isTappable(_ element: XCUIElement) -> Bool {
        guard element.exists, element.isHittable else { return false }
        let tab = self.element("tab.home")
        guard tab.exists, tab.isHittable else { return true }
        return element.frame.maxY <= tab.frame.minY
    }

    private func fail(_ what: String, timeout: TimeInterval, file: StaticString, line: UInt) {
        XCTFail("Waited \(Int(timeout)) s for \(what). Screen:\n\(app.debugDescription)", file: file, line: line)
    }

    // MARK: Typing

    func type(_ text: String, into field: XCUIElement, _ description: String, file: StaticString = #filePath, line: UInt = #line) {
        focus(field, description, file: file, line: line)
        field.typeText(text)
    }

    /// Replaces what [field] holds with [text]. A tap leaves the caret of a right-aligned number
    /// before the old text as often as after it, a second tap included, so a double tap on the
    /// focused field selects the old value (a number is one word) and the first delete removes it;
    /// the rest clear it should the caret sit after it instead. An empty field reports its
    /// placeholder as its value; deleting that many characters from it changes nothing.
    func replace(_ field: XCUIElement, with text: String, _ description: String, file: StaticString = #filePath, line: UInt = #line) {
        focus(field, at: CGVector(dx: 0.95, dy: 0.5), description, file: file, line: line)
        field.coordinate(withNormalizedOffset: CGVector(dx: 0.95, dy: 0.5)).doubleTap()
        let old = field.value as? String ?? ""
        field.typeText(String(repeating: XCUIKeyboardKey.delete.rawValue, count: old.count) + text)
        XCTAssertEqual(field.value as? String, text, "\(description) should hold \(text)", file: file, line: line)
    }

    /// Taps [field] once it is clear of the keyboard and of the form's bottom action bar, then
    /// waits for it to take the keyboard focus. Both cover the lower part of a form while
    /// XCUITest still counts what lies under them as visible, and a tap there lands on the bar.
    func focus(
        _ field: XCUIElement,
        at offset: CGVector = CGVector(dx: 0.5, dy: 0.5),
        _ description: String,
        file: StaticString = #filePath,
        line: UInt = #line
    ) {
        waitFor(field, description, file: file, line: line)
        dismissKeyboard()
        reveal(field)
        field.coordinate(withNormalizedOffset: offset).tap()
        awaitFocus(field, description, file: file, line: line)
    }

    /// Waits until [field] has the keyboard focus.
    func awaitFocus(_ field: XCUIElement, _ description: String, file: StaticString = #filePath, line: UInt = #line) {
        let focused = XCTNSPredicateExpectation(predicate: NSPredicate(format: "hasKeyboardFocus == true"), object: field)
        if XCTWaiter().wait(for: [focused], timeout: Self.timeout) != .completed {
            fail("\(description) to take the keyboard focus", timeout: Self.timeout, file: file, line: line)
        }
    }

    /// Ends editing through the Done button the app's forms put above the keyboard.
    func dismissKeyboard() {
        let done = button(labeled: "Done")
        guard done.exists else { return }
        done.tap()
        waitUntilGone(done, "the keyboard's Done button")
    }

    /// Closes the keyboard of a search field with its Search key. The tab bar is hidden while the
    /// keyboard is up, and a field left focused takes the keyboard back when a sheet over it closes.
    func submitSearch() {
        app.typeText("\n")
        waitUntilGone(app.keyboards.firstMatch, "the keyboard")
    }

    /// Drags the form until [element] sits in the upper half of the window, above where a bottom
    /// action bar or the keyboard could cover it. The finger holds a plain text of the form: the
    /// content moves with the finger, so a control under it takes the release as a tap (a drag
    /// from the screen gutter opened the photo picker), and a drag that starts on a text field
    /// does not scroll the form at all.
    func reveal(_ element: XCUIElement) {
        let window = app.windows.firstMatch.frame
        for _ in 0 ..< 4 where element.frame.midY > window.minY + window.height * 0.45 {
            dismissKeyboard()
            guard let handle = dragHandle(for: element, in: window) else { return }
            let distance = min(
                element.frame.midY - (window.minY + window.height * 0.3),
                handle.y - (window.minY + window.height * 0.1),
                window.height * 0.4
            )
            let start = app.coordinate(withNormalizedOffset: .zero).withOffset(CGVector(dx: handle.x, dy: handle.y))
            start.press(
                forDuration: 0.1,
                thenDragTo: start.withOffset(CGVector(dx: 0, dy: -distance)),
                withVelocity: .slow,
                thenHoldForDuration: 0.3
            )
        }
    }

    /// The centre of the lowest static text in the scrolling container that holds [element], with
    /// no control around it and clear of the bottom fifth of the window, where a form's action bar
    /// sits. One snapshot of the tree, so a screen under a sheet does not count.
    private func dragHandle(for element: XCUIElement, in window: CGRect) -> CGPoint? {
        let screen: any XCUIElementSnapshot
        let target: any XCUIElementSnapshot
        do {
            screen = try app.snapshot()
            target = try element.snapshot()
        } catch {
            XCTFail("Could not read the screen to drag \(element) into view: \(error)")
            return nil
        }
        guard let container = scrollContainer(holding: target, in: screen, enclosing: nil) else { return nil }
        let band = (window.minY + window.height * 0.15) ... (window.minY + window.height * 0.8)
        return plainTexts(in: container)
            .filter { band.contains($0.minY) && band.contains($0.maxY) }
            .max { $0.midY < $1.midY }
            .map { CGPoint(x: $0.midX, y: $0.midY) }
    }

    private func scrollContainer(
        holding target: any XCUIElementSnapshot,
        in node: any XCUIElementSnapshot,
        enclosing: (any XCUIElementSnapshot)?
    ) -> (any XCUIElementSnapshot)? {
        if node.elementType == target.elementType, node.frame == target.frame,
           node.identifier == target.identifier, node.label == target.label {
            return enclosing
        }
        let nearest: (any XCUIElementSnapshot)? = Self.scrolls(node.elementType) ? node : enclosing
        for child in node.children {
            if let found = scrollContainer(holding: target, in: child, enclosing: nearest) {
                return found
            }
        }
        return nil
    }

    /// The frames of the static texts under [node] that no control contains.
    private func plainTexts(in node: any XCUIElementSnapshot) -> [CGRect] {
        node.children.flatMap { child -> [CGRect] in
            if Self.isControl(child.elementType) { return [] }
            if child.elementType == .staticText { return [child.frame] }
            return plainTexts(in: child)
        }
    }

    nonisolated private static func scrolls(_ type: XCUIElement.ElementType) -> Bool {
        switch type {
        case .scrollView, .collectionView, .table: true
        default: false
        }
    }

    nonisolated private static func isControl(_ type: XCUIElement.ElementType) -> Bool {
        switch type {
        case .button, .link, .switch, .textField, .secureTextField, .textView, .searchField, .slider,
             .stepper, .menuButton, .popUpButton, .segmentedControl, .picker, .datePicker:
            true
        default:
            false
        }
    }

    // MARK: Navigation

    func openTab(_ id: String) {
        tap(element("tab.\(id)"), "the \(id) tab")
    }

    func awaitToday() {
        waitFor(element("tab.home"), "the tab bar")
        waitFor(element(matching: NSPredicate(format: "label CONTAINS %@", " eaten")), "Today's headline")
    }

    /// From the More tab, the screen whose row reads [label]. More is a list, so a row further
    /// down only exists once it is scrolled near.
    func openFromMore(_ label: String) {
        openTab("settings")
        let row = app.buttons.matching(NSPredicate(format: "label == %@ OR label BEGINSWITH %@", label, "\(label),")).firstMatch
        scrollTo(row, "the \(label) row in More")
        row.tap()
    }

    /// Pops the pushed screen and waits until it is gone, so what follows reads the screen under it.
    func back() {
        let backButton = app.navigationBars.buttons["BackButton"]
        tap(backButton, "the back button")
        waitUntilGone(backButton, "the back button")
    }

    // MARK: Foods

    /// Creates [food] through the Foods tab's create menu, leaving the serving at its 100 g default.
    func createFood(_ food: TestFood) {
        openTab("foods")
        tap(button(labeled: "Create"), "the Foods create menu")
        tap(button(labeled: "Create Food"), "Create Food in the menu")
        type(food.name, into: app.textFields["Name"], "the food's name field")
        fillMacros(food, replacing: false)
        saveFoodForm()
    }

    /// Saves the open food form. The number pad of its last field stays up and can cover the lower
    /// half of Save, so it is closed first.
    func saveFoodForm() {
        dismissKeyboard()
        tap(button(labeled: "Save"), "Save on the food form")
        waitUntilGone(app.textFields["Calories (kcal)"], "the food form")
    }

    func fillMacros(_ food: TestFood, replacing: Bool) {
        let fields = [
            ("Calories (kcal)", food.calories),
            ("Protein (g)", food.protein),
            ("Carbs (g)", food.carbs),
            ("Fat (g)", food.fat),
            ("Fiber (g)", food.fiber),
        ]
        for (label, value) in fields {
            let field = app.textFields[label]
            if replacing {
                replace(field, with: number(value), "the \(label) field")
            } else {
                type(number(value), into: field, "the \(label) field")
            }
        }
    }

    // MARK: Log food

    func openLogFood() {
        tap(element("tab.logFood"), "the Log food button")
        waitFor(app.textFields["foodSearch.field"], "the Log food search field")
    }

    /// Switches the open Log food sheet to [meal] through the meal menu of its header.
    func chooseMeal(_ meal: String) {
        tap(element(matching: NSPredicate(format: "label == %@", "Meal")), "the meal menu")
        tap(button(labeled: meal), "\(meal) in the meal menu")
        waitFor(element(matching: NSPredicate(format: "label == %@ AND value == %@", "Meal", meal)), "the meal menu to read \(meal)")
    }

    /// Finds [food] under All foods, opens its row, steps to [servings] and adds them.
    func logFromSearch(_ food: TestFood, servings: Double) {
        type(food.name, into: app.textFields["foodSearch.field"], "the Log food search field")
        tap(button(labeled: "All foods"), "the All foods tab")
        tap(button(labelStartingWith: "\(food.name), "), "the row of \(food.name)")
        // The Add button names the amount, so it only matches once the stepper reads the servings.
        func addButton(_ servings: Double) -> XCUIElement {
            button(labeled: "Add \(number(food.servingSize * servings)) g")
        }
        for next in stride(from: 1.25, through: servings, by: 0.25) {
            tap(
                element("stepper.plus"), "More on the row's servings",
                toShow: addButton(next), "Add for \(next) servings"
            )
        }
        tap(addButton(servings), "Add for \(number(servings)) servings")
    }

    /// One tap on More beside the servings field of a form, which takes it to [servings].
    func stepServings(to servings: Double, file: StaticString = #filePath, line: UInt = #line) {
        let stepped = NSPredicate(format: "label == %@ AND value == %@", "Servings", number(servings))
        tap(
            element("stepper.plus"), "More on the servings",
            toShow: element(matching: stepped), "the servings of \(number(servings))",
            file: file, line: line
        )
    }

    func closeLogFood() {
        tap(button(labeled: "Close"), "Close on Log food")
        waitUntilGone(app.textFields["foodSearch.field"], "the Log food sheet")
    }

    /// The "Log to <meal>" button of a log form, and the meal it names.
    func logToButton() -> (button: XCUIElement, meal: String) {
        let logButton = waitFor(button(labelStartingWith: "Log to "), "the Log to button")
        return (logButton, String(logButton.label.dropFirst("Log to ".count)))
    }

    // MARK: Today

    /// Waits for Today's headline and macro columns to show [expected], each rounded the way the
    /// app rounds. Today keeps its scroll position under a pushed screen, and its header is only in
    /// the element tree near the top, so it is scrolled back there first.
    func awaitDayTotals(_ expected: Totals, file: StaticString = #filePath, line: UInt = #line) {
        let header = element("macroColumn.protein")
        for _ in 0 ..< 5 where !header.exists {
            app.swipeDown()
        }
        let eaten = NSPredicate(format: "label MATCHES %@", "(?s)(.*[^0-9])?\(whole(expected.calories)) eaten.*")
        waitFor(element(matching: eaten), "Today to read \(whole(expected.calories)) eaten", file: file, line: line)
        let columns = [
            ("protein", expected.protein),
            ("carbs", expected.carbs),
            ("fat", expected.fat),
            ("fiber", expected.fiber),
        ]
        for (id, value) in columns {
            let column = NSPredicate(format: "identifier == %@ AND value BEGINSWITH %@", "macroColumn.\(id)", "\(whole(value)) of ")
            waitFor(element(matching: column), "Today's \(id) column to read \(whole(value))", file: file, line: line)
        }
    }

    /// Today's rows of [meal]. Their identifier carries the meal's canonical, lowercase key.
    func mealOnToday(_ meal: String, containing name: String) -> XCUIElement {
        element(matching: NSPredicate(format: "identifier == %@ AND label CONTAINS %@", "today.meal.\(meal.lowercased())", name))
    }

    /// A row of the day log: its label starts with the entry's name and names its calories.
    func dayLogRow(_ name: String, calories: Double) -> XCUIElement {
        app.buttons.matching(NSPredicate(
            format: "label BEGINSWITH %@ AND label CONTAINS %@",
            "\(name), ",
            ", \(whole(calories)) calories,"
        )).firstMatch
    }

    // MARK: Numbers

    /// A figure as the app shows it: rounded to a whole number.
    func whole(_ value: Double) -> String {
        String(Int(value.rounded()))
    }

    /// An amount as typed into a field or shown on a button: whole numbers bare, else one decimal.
    func number(_ value: Double) -> String {
        value == value.rounded() ? String(Int(value)) : String(format: "%.1f", value)
    }
}

struct TestFood {
    let name: String
    var servingSize: Double = 100
    let calories: Double
    let protein: Double
    let carbs: Double
    let fat: Double
    let fiber: Double
    var barcode: String?

    func totals(_ servings: Double) -> Totals {
        Totals(
            calories: calories * servings,
            protein: protein * servings,
            carbs: carbs * servings,
            fat: fat * servings,
            fiber: fiber * servings
        )
    }

    /// The food as the app stores it, for `UI_TEST_FOODS`.
    var record: [String: Any] {
        var record: [String: Any] = [:]
        record["id"] = "ui-test-\(name.lowercased().replacingOccurrences(of: " ", with: "-"))"
        record["userId"] = "local"
        record["name"] = name
        record["servingSize"] = servingSize
        record["servingUnit"] = "g"
        record["calories"] = calories
        record["protein"] = protein
        record["carbs"] = carbs
        record["fat"] = fat
        record["fiber"] = fiber
        record["isFavorite"] = false
        if let barcode {
            record["barcode"] = barcode
        }
        return record
    }
}

struct Totals {
    var calories: Double
    var protein: Double
    var carbs: Double
    var fat: Double
    var fiber: Double

    static let zero = Totals(calories: 0, protein: 0, carbs: 0, fat: 0, fiber: 0)

    static func + (lhs: Totals, rhs: Totals) -> Totals {
        Totals(
            calories: lhs.calories + rhs.calories,
            protein: lhs.protein + rhs.protein,
            carbs: lhs.carbs + rhs.carbs,
            fat: lhs.fat + rhs.fat,
            fiber: lhs.fiber + rhs.fiber
        )
    }

    static func / (lhs: Totals, divisor: Double) -> Totals {
        Totals(
            calories: lhs.calories / divisor,
            protein: lhs.protein / divisor,
            carbs: lhs.carbs / divisor,
            fat: lhs.fat / divisor,
            fiber: lhs.fiber / divisor
        )
    }
}
