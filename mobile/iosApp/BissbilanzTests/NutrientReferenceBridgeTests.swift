@testable import Bissbilanz
import Foundation
import shared
import Testing

@Suite("Nutrient reference values through the shared Kotlin")
@MainActor
struct NutrientReferenceBridgeTests {
    @Test("Reference values match the shared fixtures")
    func sharedFixture() throws {
        let failures = try SharedFixtures.check("nutrient-references") { fixtureCase in
            let input = fixtureCase.input
            switch fixtureCase.fn {
            case "nutrientReference":
                guard let key = input["nutrientKey"] as? String,
                      let entry = NutrientReferenceValues.table(
                          set: input["set"] as? String,
                          custom: Self.numbers(input["custom"])
                      ).first(where: { $0.nutrientKey == key })
                else {
                    throw SharedFixtureError.malformed("\(fixtureCase.label): unknown nutrient")
                }
                let assessment = NutrientReferenceKt.assessAdequacy(
                    entry: entry,
                    intake: SharedFixtures.number(input["intake"]) ?? 0,
                    sex: input["sex"] as? String,
                    avgCalories: SharedFixtures.number(input["avgCalories"]).map { KotlinDouble(double: $0) }
                )
                var json: [String: Any] = [:]
                json["source"] = entry.source
                json["type"] = assessment.type
                json["target"] = assessment.target
                json["targetLow"] = assessment.targetLow
                json["targetHigh"] = assessment.targetHigh
                json["verdict"] = assessment.verdict
                return json
            case "nutrientReferenceSet":
                return NutrientReferenceSet(stored: input["value"] as? String).rawValue
            case "referenceValues":
                guard let set = (input["set"] as? String).flatMap(NutrientReferenceSet.init(rawValue:)) else {
                    throw SharedFixtureError.malformed("\(fixtureCase.label): unknown set")
                }
                return NutrientReferenceValues.referenceValues(set: set, sex: input["sex"] as? String) as [String: Any]
            case "customReferencesPayload":
                let values = Self.numbers(input["values"]) ?? [:]
                guard let payload = NutrientReferenceValues.payload(values, sex: input["sex"] as? String) else {
                    return NSNull()
                }
                return payload as [String: Any]
            case "sodiumCeilingMg":
                return NutrientReferenceValues.sodiumCeilingMg(
                    set: input["set"] as? String,
                    custom: Self.numbers(input["custom"])
                )
            default:
                throw SharedFixtureError.malformed("no Swift harness for fn \(fixtureCase.fn)")
            }
        }
        let fixture = try SharedFixtures.load("nutrient-references")
        #expect(!fixture.cases.isEmpty, "swift is missing from the fixture's implementations")
        #expect(failures.isEmpty, "\(failures.joined(separator: "\n"))")
    }

    private static func numbers(_ raw: Any?) -> [String: Double]? {
        guard let object = raw as? [String: Any] else { return nil }
        return object.compactMapValues { SharedFixtures.number($0) }
    }

    @Test("The insights compute against the active reference set")
    func insightsUseTheActiveSet() throws {
        let harness = try RepositoryHarness(mode: .local)
        try harness.context.insert(LocalEntry(entry: harness.entry(id: "e1", date: "2026-06-01"), date: "2026-06-01"))
        try harness.context.save()

        func bundle(_ set: String?, _ custom: [String: Double]?) throws -> InsightsBundle {
            try #require(LocalInsights.compute(
                context: harness.context,
                startDate: "2026-05-03",
                endDate: "2026-06-01",
                biologicalSex: "female",
                nutrientReferenceSet: set,
                customNutrientReferences: custom,
                timeZoneId: "Europe/Zurich"
            ))
        }
        func source(_ bundle: InsightsBundle, _ key: String) -> String? {
            bundle.nutrientAdequacy.first { $0.rda.nutrientKey == key }?.rda.source
        }

        let us = try bundle(nil, nil)
        #expect(us.sodiumWeight.ceilingMg == 2300)
        #expect(source(us, "vitaminC") == "us")

        let swiss = try bundle("ch", nil)
        #expect(swiss.sodiumWeight.ceilingMg == 2000)
        #expect(source(swiss, "vitaminC") == "ch")

        let custom = try bundle("custom", ["sodium": 1500, "vitaminC": -1])
        #expect(custom.sodiumWeight.ceilingMg == 1500)
        #expect(source(custom, "sodium") == "custom")
        #expect(source(custom, "vitaminC") == "us")

        let unknown = try bundle("CH", ["sodium": 1500])
        #expect(unknown.sodiumWeight.ceilingMg == 2300)
    }

    @Test("Nutrient adequacy is judged for the bundle's sex, both sexes while it is unset")
    func adequacyFollowsTheSex() throws {
        let harness = try RepositoryHarness(mode: .local)
        try harness.context.insert(LocalEntry(entry: harness.entry(id: "e1", date: "2026-06-01"), date: "2026-06-01"))
        try harness.context.save()

        func vitaminC(_ sex: String?) throws -> (InsightsBundle, AdequacyAssessment) {
            let bundle = try #require(LocalInsights.compute(
                context: harness.context,
                startDate: "2026-05-03",
                endDate: "2026-06-01",
                biologicalSex: sex,
                nutrientReferenceSet: nil,
                customNutrientReferences: nil,
                timeZoneId: "Europe/Zurich"
            ))
            let item = try #require(bundle.nutrientAdequacy.first { $0.rda.nutrientKey == "vitaminC" })
            return (bundle, item.assessment)
        }

        let (female, femaleC) = try vitaminC("female")
        #expect(female.biologicalSex == "female")
        #expect(femaleC.target == 75)
        #expect(femaleC.targetLow == femaleC.targetHigh)

        let (unset, unsetC) = try vitaminC(nil)
        #expect(unset.biologicalSex == nil)
        #expect(unsetC.targetLow == 75)
        #expect(unsetC.targetHigh == 90)

        let (other, _) = try vitaminC("x")
        #expect(other.biologicalSex == nil)
    }

    @Test("A supplement's nutrients reach the insights as a lower bound, without counting as a food")
    func supplementsCount() throws {
        let harness = try RepositoryHarness(mode: .local)
        let capsules = try JSONPatch.decode(Supplement.self, from: [
            "id": "s1",
            "userId": "u1",
            "name": "Omega 3",
            "scheduleType": "daily",
            "isActive": true,
            "sortOrder": 0,
            "ingredients": [
                [
                    "id": "i1",
                    "supplementId": "s1",
                    "foodId": "capsules",
                    "servings": 1,
                    "sortOrder": 0,
                    "food": [
                        "id": "capsules",
                        "name": "Omega 3",
                        "kind": "supplement",
                        "servingSize": 1,
                        "servingUnit": "piece",
                        "calories": 0,
                        "protein": 0,
                        "carbs": 0,
                        "fat": 0,
                        "fiber": 0,
                        "omega3": 0.6,
                    ],
                ],
            ],
        ])
        harness.context.insert(LocalSupplement(supplement: capsules))
        try harness.context.insert(LocalFood(food: harness.food(id: "oats", name: "Oats")))
        for day in 10 ... 19 {
            let date = "2026-06-\(day)"
            try harness.context.insert(
                LocalEntry(entry: harness.entry(id: "o\(day)", date: date, foodId: "oats"), date: date)
            )
            var taken = try harness.entry(id: "c\(day)", date: date, foodId: "capsules")
            taken.supplementId = "s1"
            harness.context.insert(LocalEntry(entry: taken, date: date))
        }
        try harness.context.save()

        let bundle = try #require(LocalInsights.compute(
            context: harness.context,
            startDate: "2026-06-10",
            endDate: "2026-06-19",
            biologicalSex: nil,
            timeZoneId: "Europe/Zurich"
        ))
        let omega3 = try #require(bundle.nutrientAdequacy.first { $0.rda.nutrientKey == "omega3" })
        #expect(omega3.lowerBound)
        #expect(abs(omega3.avgIntake - 0.6) < 1e-9)
        #expect(omega3.coveredDays == 10)
        #expect(bundle.foodDiversity.avgUniquePerWeek == 1)
    }

    @Test("The set-your-sex note shows while either omega row depends on the sex")
    func omegaSexNote() throws {
        func omega(_ sex: String?, _ custom: [String: Double]?) throws -> (AdequacyAssessment, AdequacyAssessment) {
            let table = NutrientReferenceValues.table(set: "custom", custom: custom)
            func assess(_ key: String, _ intake: Double) throws -> AdequacyAssessment {
                let entry = try #require(table.first { $0.nutrientKey == key })
                return NutrientReferenceKt.assessAdequacy(
                    entry: entry,
                    intake: intake,
                    sex: sex,
                    avgCalories: KotlinDouble(double: 2000)
                )
            }
            return try (assess("omega3", 1.5), assess("omega6", 14))
        }

        let us = try omega(nil, nil)
        #expect(NutrientAdequacyText.dependsOnSex(us.0, us.1))

        let customOmega3 = try omega(nil, ["omega3": 2])
        #expect(!NutrientAdequacyText.dependsOnSex(customOmega3.0))
        #expect(NutrientAdequacyText.dependsOnSex(customOmega3.0, customOmega3.1))

        let female = try omega("female", ["omega3": 2])
        #expect(!NutrientAdequacyText.dependsOnSex(female.0, female.1))
        let bothCustom = try omega(nil, ["omega3": 2, "omega6": 14])
        #expect(!NutrientAdequacyText.dependsOnSex(bothCustom.0, bothCustom.1))
        #expect(!NutrientAdequacyText.dependsOnSex(nil, nil))
    }
}
