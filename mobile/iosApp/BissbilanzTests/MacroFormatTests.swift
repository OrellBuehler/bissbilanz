@testable import Bissbilanz
import Foundation
import Testing

@Suite("MacroFormat amounts")
struct MacroFormatTests {
    private let english = Locale(identifier: "en")
    private let german = Locale(identifier: "de")

    @Test("A fractional serving size keeps its fraction instead of truncating to zero")
    func fractionalServingSize() {
        #expect(MacroFormat.nutrient(0.5, locale: english) == "0.5")
        #expect(MacroFormat.nutrient(12.5, locale: english) == "12.5")
    }

    @Test("A whole serving size prints without a decimal")
    func wholeServingSize() {
        #expect(MacroFormat.nutrient(1, locale: english) == "1")
        #expect(MacroFormat.nutrient(250, locale: english) == "250")
    }

    @Test("A fractional total servings count keeps its fraction")
    func fractionalTotalServings() {
        #expect(MacroFormat.servings(0.5, locale: english) == "0.5")
        #expect(MacroFormat.servings(2.5, locale: english) == "2.5")
        #expect(MacroFormat.servings(0.25, locale: english) == "0.25")
    }

    @Test("A whole total servings count prints without a decimal")
    func wholeTotalServings() {
        #expect(MacroFormat.servings(4, locale: english) == "4")
        #expect(MacroFormat.servings(12, locale: english) == "12")
    }

    @Test("German figures take the decimal comma and are never grouped")
    func germanFigures() {
        #expect(MacroFormat.nutrient(17.5, locale: german) == "17,5")
        #expect(MacroFormat.servings(0.25, locale: german) == "0,25")
        #expect(MacroFormat.kg(76.8, locale: german) == "76,8 kg")
        #expect(MacroFormat.nutrient(2001, locale: german) == "2001")
        #expect(MacroFormat.kcal(2001.4) == "2001")
    }

    @Test("Grams keep one decimal under 10 and none from 10, as the web's formatGrams")
    func grams() {
        #expect(MacroFormat.grams(1.187_317_2, locale: english) == "1.2")
        #expect(MacroFormat.grams(1.187_317_2, locale: german) == "1,2")
        #expect(MacroFormat.grams(2, locale: english) == "2")
        #expect(MacroFormat.grams(9.96, locale: english) == "10")
        #expect(MacroFormat.grams(10.4, locale: english) == "10")
        #expect(MacroFormat.grams(23.7, locale: german) == "24")
        #expect(MacroFormat.grams(0.04, locale: english) == "0")
    }
}
