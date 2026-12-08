@testable import Bissbilanz
import Foundation
import Testing

@Suite("Nutrient reference values")
@MainActor
struct NutrientReferenceTests {
    private final class BundleToken {}

    private static func serverPreferences(_ file: String, _ name: String) throws -> Preferences {
        let url = try #require(Bundle(for: BundleToken.self).url(forResource: file, withExtension: "json"))
        let root = try #require(JSONSerialization.jsonObject(with: Data(contentsOf: url)) as? [String: Any])
        let cases = try #require(root["cases"] as? [[String: Any]])
        let match = try #require(cases.first { ($0["name"] as? String) == name })
        let body = try #require(match["body"])
        let data = try JSONSerialization.data(withJSONObject: body)
        return try JSONDecoder().decode(PreferencesResponse.self, from: data).preferences
    }

    @Test("The server's preferences payloads decode with their reference values")
    func serverPayloads() throws {
        let custom = try Self.serverPreferences("sync-response-get-api-preferences", "custom")
        #expect(NutrientReferenceSet(stored: custom.nutrientReferenceSet) == .custom)
        #expect(custom.customNutrientReferences == ["iron": 15, "vitaminD": 20])

        let future = try Self.serverPreferences("sync-response-get-api-preferences", "custom_future")
        #expect(NutrientReferenceSet(stored: future.nutrientReferenceSet) == .us)
        #expect(NutrientReferenceValues.usable(future.customNutrientReferences) == ["iron": 15, "vitaminD": 20])
        #expect(future.biologicalSex == "female")

        let sparse = try Self.serverPreferences("sync-response-get-api-preferences", "custom_sparse")
        #expect(sparse.nutrientReferenceSet == nil)
        #expect(sparse.customNutrientReferences == nil)

        let patched = try Self.serverPreferences("sync-response-patch-api-preferences", "update")
        #expect(NutrientReferenceSet(stored: patched.nutrientReferenceSet) == .ch)
    }

    @Test("The basis names where each reference comes from")
    func basis() {
        let custom = NutrientReferenceBasis(set: "custom", custom: ["sodium": 1500, "iron": 0], sex: "male")
        #expect(custom.set == .custom)
        #expect(custom.sex == "male")
        #expect(custom.source(of: "sodium") == .custom)
        #expect(custom.source(of: "iron") == .us)

        let swiss = NutrientReferenceBasis(set: "ch", custom: ["sodium": 1500], sex: nil)
        #expect(swiss.set == .ch)
        #expect(swiss.source(of: "iron") == .ch)
        #expect(swiss.source(of: "sodium") == .ch)
        #expect(swiss.source(of: "chromium") == .us)

        let other = NutrientReferenceBasis(set: "", custom: nil, sex: nil)
        #expect(other.set == .us)
        #expect(other.source(of: "iron") == .us)
        #expect(NutrientReferenceBasis().set == .us)
    }

    @Test("The editor lists every nutrient with its fallback, unit and upper limit")
    func fields() throws {
        let fields = NutrientReferenceValues.fields(sex: "female")
        #expect(fields.count == NutrientReferenceValues.total)
        #expect(Set(fields.map(\.key)).count == fields.count)

        let vitaminC = try #require(fields.first { $0.key == "vitaminC" })
        #expect(vitaminC.unit == "mg")
        #expect(vitaminC.fallback == 75)
        #expect(vitaminC.max == 9000)
        #expect(vitaminC.per1000Kcal == nil)

        let fiber = try #require(fields.first { $0.key == "fiber" })
        #expect(fiber.per1000Kcal == 14)

        #expect(NutrientReferenceValues.fields(sex: nil).first { $0.key == "iron" }?.fallback == 18)
        #expect(NutrientReferenceValues.fields(sex: nil).first { $0.key == "sodium" }?.fallback == 2300)
        #expect(NutrientReferenceValues.display(2.4 * 100) == "240")
    }

    @Test("Only usable custom values count")
    func usable() {
        let usable = NutrientReferenceValues.usable(
            ["sodium": 1500, "iron": 0, "zinc": -2, "vitaminC": 9001, "unknownKey": 5, "vitaminD": 1500]
        )
        #expect(usable == ["sodium": 1500, "vitaminD": 1500])
        #expect(NutrientReferenceValues.usable(nil).isEmpty)
    }

    @Test("The draft starts from the usable saved values and copies or clears them")
    func draftCopyAndClear() {
        var draft = NutrientReferenceDraft(saved: ["iron": 18, "zinc": -1])
        #expect(draft.texts == ["iron": "18"])

        draft.copy(from: .ch, sex: "female")
        #expect(draft.text("iron") == "16")
        #expect(draft.text("sodium") == "2000")
        #expect(draft.texts.count == NutrientReferenceValues.total)

        draft.copy(from: .us, sex: "female")
        #expect(draft.text("iron") == "18")
        #expect(draft.payload(sex: "female") == nil)

        draft.clear()
        #expect(draft.texts.isEmpty)
        #expect(draft.text("iron") == "")
    }

    @Test("The draft finds the first amount the server would refuse")
    func draftValidation() {
        let fields = NutrientReferenceValues.fields(sex: nil)

        let valid = NutrientReferenceDraft(texts: ["iron": "18", "zinc": "", "copper": "0,5"])
        #expect(valid.invalidField(in: fields) == nil)
        #expect(NutrientReferenceDraft(texts: ["iron": "abc"]).invalidField(in: fields)?.key == "iron")
        #expect(NutrientReferenceDraft(texts: ["iron": "0"]).invalidField(in: fields)?.key == "iron")
        #expect(NutrientReferenceDraft(texts: ["iron": "-4"]).invalidField(in: fields)?.key == "iron")
        #expect(NutrientReferenceDraft(texts: ["vitaminC": "9001"]).invalidField(in: fields)?.key == "vitaminC")
        #expect(NutrientReferenceDraft(texts: ["vitaminC": "9000"]).invalidField(in: fields) == nil)
        #expect(
            NutrientReferenceDraft(texts: ["sodium": "x", "vitaminA": "0"]).invalidField(in: fields)?.key == "vitaminA"
        )
    }

    @Test("Save sends the values that differ from the US fallback, or null")
    func draftPayload() {
        let draft = NutrientReferenceDraft(texts: ["iron": "8", "zinc": "12", "copper": "0,5", "vitaminD": " "])
        #expect(draft.values == ["iron": 8, "zinc": 12, "copper": 0.5])
        #expect(draft.payload(sex: "male") == ["zinc": 12, "copper": 0.5])
        #expect(draft.payload(sex: "female") == ["iron": 8, "zinc": 12, "copper": 0.5])
        #expect(NutrientReferenceDraft(texts: ["iron": "18"]).payload(sex: nil) == nil)
        #expect(NutrientReferenceDraft().payload(sex: nil) == nil)
    }

    @Test("Save keeps the saved values of nutrients this build does not know; Clear all drops them")
    func draftKeepsUnknownKeys() throws {
        let future = try Self.serverPreferences("sync-response-get-api-preferences", "custom_future")
        var draft = NutrientReferenceDraft(saved: future.customNutrientReferences)
        #expect(draft.texts == ["iron": "15", "vitaminD": "20"])
        #expect(draft.unknown == ["zzFutureKey": 1])
        #expect(draft.payload(sex: "female") == ["iron": 15, "vitaminD": 20, "zzFutureKey": 1])

        draft.texts["iron"] = ""
        #expect(draft.payload(sex: "female") == ["vitaminD": 20, "zzFutureKey": 1])

        draft.copy(from: .us, sex: "female")
        #expect(draft.payload(sex: "female") == ["zzFutureKey": 1])
        #expect(NutrientReferenceValues.payload(draft.values, sex: "female") == nil)

        draft.clear()
        #expect(draft.unknown.isEmpty)
        #expect(draft.payload(sex: "female") == nil)
    }
}
