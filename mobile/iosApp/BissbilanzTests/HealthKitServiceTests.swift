@testable import Bissbilanz
import Foundation
import HealthKit
import Testing

@Suite("HealthKit Type Configuration Tests")
struct HealthKitTypeConfigTests {
    @Test("Body mass quantity type exists")
    func bodyMassTypeExists() {
        let type = HKQuantityType.quantityType(forIdentifier: .bodyMass)
        #expect(type != nil)
    }

    @Test("Dietary energy consumed type exists")
    func dietaryEnergyType() {
        let type = HKQuantityType.quantityType(forIdentifier: .dietaryEnergyConsumed)
        #expect(type != nil)
    }

    @Test("Dietary protein type exists")
    func dietaryProteinType() {
        let type = HKQuantityType.quantityType(forIdentifier: .dietaryProtein)
        #expect(type != nil)
    }

    @Test("Dietary carbohydrates type exists")
    func dietaryCarbsType() {
        let type = HKQuantityType.quantityType(forIdentifier: .dietaryCarbohydrates)
        #expect(type != nil)
    }

    @Test("Dietary fat total type exists")
    func dietaryFatType() {
        let type = HKQuantityType.quantityType(forIdentifier: .dietaryFatTotal)
        #expect(type != nil)
    }

    @Test("Dietary fiber type exists")
    func dietaryFiberType() {
        let type = HKQuantityType.quantityType(forIdentifier: .dietaryFiber)
        #expect(type != nil)
    }
}

@Suite("HealthKit Unit Tests")
struct HealthKitUnitTests {
    @Test("Kilogram unit for weight")
    func kilogramUnit() {
        let unit = HKUnit.gramUnit(with: .kilo)
        let quantity = HKQuantity(unit: unit, doubleValue: 75.5)
        #expect(quantity.doubleValue(for: unit) == 75.5)
    }

    @Test("Kilocalorie unit for calories")
    func kilocalorieUnit() {
        let unit = HKUnit.kilocalorie()
        let quantity = HKQuantity(unit: unit, doubleValue: 2000)
        #expect(quantity.doubleValue(for: unit) == 2000)
    }

    @Test("Gram unit for macros")
    func gramUnit() {
        let unit = HKUnit.gram()
        let quantity = HKQuantity(unit: unit, doubleValue: 150)
        #expect(quantity.doubleValue(for: unit) == 150)
    }

    @Test("Weight conversion kg to grams")
    func weightConversion() {
        let kgUnit = HKUnit.gramUnit(with: .kilo)
        let gUnit = HKUnit.gram()
        let quantity = HKQuantity(unit: kgUnit, doubleValue: 75.5)
        #expect(quantity.doubleValue(for: gUnit) == 75500)
    }
}

@Suite("HealthKit Sample Construction Tests")
struct HealthKitSampleTests {
    @Test("Weight sample construction")
    func weightSample() {
        guard let type = HKQuantityType.quantityType(forIdentifier: .bodyMass) else {
            Issue.record("Body mass type not available")
            return
        }
        let quantity = HKQuantity(unit: .gramUnit(with: .kilo), doubleValue: 75.5)
        let date = Date()
        let sample = HKQuantitySample(type: type, quantity: quantity, start: date, end: date)

        #expect(sample.quantityType == type)
        #expect(sample.quantity.doubleValue(for: .gramUnit(with: .kilo)) == 75.5)
        #expect(sample.startDate == date)
        #expect(sample.endDate == date)
    }

    @Test("Nutrition samples construction for non-zero values only")
    func nutritionSamplesFiltering() {
        let pairs: [(HKQuantityTypeIdentifier, Double, HKUnit)] = [
            (.dietaryEnergyConsumed, 2000, .kilocalorie()),
            (.dietaryProtein, 150, .gram()),
            (.dietaryCarbohydrates, 250, .gram()),
            (.dietaryFatTotal, 0, .gram()),
            (.dietaryFiber, 30, .gram()),
        ]

        var samples: [HKQuantitySample] = []
        let date = Date()

        for (identifier, value, unit) in pairs where value > 0 {
            guard let type = HKQuantityType.quantityType(forIdentifier: identifier) else { continue }
            let quantity = HKQuantity(unit: unit, doubleValue: value)
            let sample = HKQuantitySample(type: type, quantity: quantity, start: date, end: date)
            samples.append(sample)
        }

        // Fat was 0, so should be filtered out
        #expect(samples.count == 4)
    }

    @Test("All zero values produce no samples")
    func allZeroNutrition() {
        let pairs: [(HKQuantityTypeIdentifier, Double, HKUnit)] = [
            (.dietaryEnergyConsumed, 0, .kilocalorie()),
            (.dietaryProtein, 0, .gram()),
            (.dietaryCarbohydrates, 0, .gram()),
            (.dietaryFatTotal, 0, .gram()),
            (.dietaryFiber, 0, .gram()),
        ]

        var samples: [HKQuantitySample] = []
        let date = Date()

        for (identifier, value, unit) in pairs where value > 0 {
            guard let type = HKQuantityType.quantityType(forIdentifier: identifier) else { continue }
            let quantity = HKQuantity(unit: unit, doubleValue: value)
            let sample = HKQuantitySample(type: type, quantity: quantity, start: date, end: date)
            samples.append(sample)
        }

        #expect(samples.isEmpty)
    }

    @Test("Negative values are filtered out")
    func negativeValuesFiltered() {
        let pairs: [(HKQuantityTypeIdentifier, Double, HKUnit)] = [
            (.dietaryEnergyConsumed, -100, .kilocalorie()),
            (.dietaryProtein, 50, .gram()),
        ]

        var samples: [HKQuantitySample] = []
        let date = Date()

        for (identifier, value, unit) in pairs where value > 0 {
            guard let type = HKQuantityType.quantityType(forIdentifier: identifier) else { continue }
            let quantity = HKQuantity(unit: unit, doubleValue: value)
            let sample = HKQuantitySample(type: type, quantity: quantity, start: date, end: date)
            samples.append(sample)
        }

        #expect(samples.count == 1)
    }
}

@Suite("HealthKit Sort Descriptor Tests")
struct HealthKitSortTests {
    @Test("Sort descriptor for latest weight query")
    func latestWeightSortDescriptor() {
        let sortDescriptor = NSSortDescriptor(key: HKSampleSortIdentifierStartDate, ascending: false)
        #expect(sortDescriptor.key == HKSampleSortIdentifierStartDate)
        #expect(sortDescriptor.ascending == false)
    }
}

@Suite("Sleep Night Aggregation Tests")
struct SleepNightAggregationTests {
    @Test("Sleep analysis category type exists")
    func sleepAnalysisTypeExists() {
        let type = HKCategoryType.categoryType(forIdentifier: .sleepAnalysis)
        #expect(type != nil)
    }

    /// Local-calendar date builder — `entryDate` is derived in local time.
    private func date(_ day: Int, _ hour: Int, _ minute: Int = 0) -> Date {
        var components = DateComponents()
        components.year = 2026
        components.month = 6
        components.day = day
        components.hour = hour
        components.minute = minute
        return Calendar.current.date(from: components)!
    }

    private func sample(
        from start: Date,
        to end: Date,
        stage: HealthKitService.SleepStage = .asleep
    ) -> HealthKitService.SleepSample {
        HealthKitService.SleepSample(start: start, end: end, stage: stage)
    }

    @Test("One night sums asleep stages and keys by the wake day")
    func singleNightAggregation() throws {
        let samples = [
            sample(from: date(1, 23, 0), to: date(2, 1, 0)),
            sample(from: date(2, 1, 0), to: date(2, 1, 20), stage: .awake),
            sample(from: date(2, 1, 20), to: date(2, 7, 0)),
        ]

        let nights = HealthKitService.nights(from: samples)

        #expect(nights.count == 1)
        let night = try #require(nights.first)
        #expect(night.entryDate == "2026-06-02")
        #expect(night.bedtime == date(1, 23, 0))
        #expect(night.wakeTime == date(2, 7, 0))
        // 23:00–01:00 plus 01:20–07:00 — the awake gap doesn't count.
        #expect(night.asleepMinutes == 460)
        #expect(night.wakeUps == 1)
        // 10 min under the 470 target costs 1.08 duration points, one
        // awakening costs 4, and a lone night can't be scored for bedtime
        // consistency so it keeps all 30: 94.9 → 9.5.
        #expect(night.quality == 9.5)
    }

    @Test("Leftover seconds are dropped, matching how Health shows minutes")
    func durationTruncatesRatherThanRounds() {
        // 7h58m30s asleep. Rounding read as 479 minutes — a minute longer
        // than Health showed for the same night.
        let bedtime = date(1, 23, 0)
        let wakeTime = bedtime.addingTimeInterval(478 * 60 + 30)
        let nights = HealthKitService.nights(from: [sample(from: bedtime, to: wakeTime)])

        #expect(nights.first?.asleepMinutes == 478)
    }

    @Test("Bedtime consistency is scored once the window holds enough nights")
    func bedtimeConsistencyAppliesAcrossNights() {
        // Three nights of equal length and no awakenings, the last one two
        // hours later to bed than the other two.
        let samples = [
            sample(from: date(1, 23, 0), to: date(2, 7, 0)),
            sample(from: date(2, 23, 0), to: date(3, 7, 0)),
            sample(from: date(4, 1, 0), to: date(4, 9, 0)),
        ]

        let nights = HealthKitService.nights(from: samples)

        #expect(nights.count == 3)
        // Every night is the same length and unbroken, so only bedtime
        // consistency separates them: the two habitual nights score alike and
        // the outlier scores below them.
        #expect(nights[0].quality == nights[1].quality)
        #expect(nights[2].quality < nights[0].quality)
    }

    @Test("Overlapping samples from two sources are not double-counted")
    func overlappingSamplesUnioned() {
        // Watch and iPhone both recorded the same hour.
        let samples = [
            sample(from: date(2, 0, 0), to: date(2, 6, 0)),
            sample(from: date(2, 2, 0), to: date(2, 3, 0)),
        ]

        let nights = HealthKitService.nights(from: samples)

        #expect(nights.first?.asleepMinutes == 360)
    }

    @Test("In-bed-only recordings fall back to the in-bed duration")
    func inBedFallback() {
        let samples = [
            sample(from: date(1, 23, 0), to: date(2, 7, 0), stage: .inBed),
        ]

        let nights = HealthKitService.nights(from: samples)

        #expect(nights.count == 1)
        #expect(nights.first?.asleepMinutes == 480)
    }

    @Test("A gap larger than the session threshold splits sessions")
    func gapSplitsSessions() {
        let samples = [
            sample(from: date(1, 23, 0), to: date(2, 7, 0)),
            // Afternoon nap, ends the same day — a separate session.
            sample(from: date(2, 14, 0), to: date(2, 15, 0)),
        ]

        let nights = HealthKitService.nights(from: samples)

        // Both end on day 2 — the longer night wins over the nap.
        #expect(nights.count == 1)
        #expect(nights.first?.asleepMinutes == 480)
        #expect(nights.first?.bedtime == date(1, 23, 0))
    }

    @Test("Micro-naps below the minimum are dropped")
    func microNapsDropped() {
        let samples = [
            sample(from: date(2, 14, 0), to: date(2, 14, 20)),
        ]

        #expect(HealthKitService.nights(from: samples).isEmpty)
    }

    @Test("Consecutive nights produce one entry per wake day")
    func consecutiveNights() {
        let samples = [
            sample(from: date(1, 23, 0), to: date(2, 7, 0)),
            sample(from: date(2, 22, 30), to: date(3, 6, 30)),
        ]

        let nights = HealthKitService.nights(from: samples)

        #expect(nights.map(\.entryDate) == ["2026-06-02", "2026-06-03"])
    }
}

@Suite("Derived Sleep Quality Tests")
struct DerivedSleepQualityTests {
    @Test("An unbroken night at or above the target scores a perfect 10")
    func perfectNight() {
        #expect(HealthKitService.derivedQuality(asleepMinutes: 480, wakeUps: 0) == 10.0)
        // 7h50m is exactly where Apple stops deducting duration points.
        #expect(HealthKitService.derivedQuality(asleepMinutes: 470, wakeUps: 0) == 10.0)
        // Sleeping longer than the target is never penalised.
        #expect(HealthKitService.derivedQuality(asleepMinutes: 700, wakeUps: 0) == 10.0)
    }

    @Test("Duration drives the score — a short night is no longer perfect")
    func shortNightIsNotPerfect() {
        // The old efficiency-only estimate scored this 10.0 because the 100
        // minutes happened to be uninterrupted.
        #expect(HealthKitService.derivedQuality(asleepMinutes: 100, wakeUps: 0) == 6.0)
        // Two hours under the target costs Apple's published 13 points.
        #expect(HealthKitService.derivedQuality(asleepMinutes: 350, wakeUps: 0) == 8.7)
    }

    @Test("Each awakening costs interruption points, which floor at zero")
    func wakeUpPenalty() {
        // 50 duration + 30 consistency + (20 − 2 × 4) = 92 → 9.2
        #expect(HealthKitService.derivedQuality(asleepMinutes: 480, wakeUps: 2) == 9.2)
        // The component bottoms out rather than eating into the others.
        #expect(HealthKitService.derivedQuality(asleepMinutes: 480, wakeUps: 100) == 8.0)
    }

    @Test("Bedtime consistency only costs points past the grace window")
    func bedtimeConsistency() {
        #expect(HealthKitService.derivedQuality(asleepMinutes: 480, wakeUps: 0, bedtimeOffsetMinutes: 20) == 10.0)
        // 20 minutes past the 30-minute grace → 10 points off consistency.
        #expect(HealthKitService.derivedQuality(asleepMinutes: 480, wakeUps: 0, bedtimeOffsetMinutes: 50) == 9.0)
        // Going to bed early is as inconsistent as going to bed late.
        #expect(HealthKitService.derivedQuality(asleepMinutes: 480, wakeUps: 0, bedtimeOffsetMinutes: -50) == 9.0)
        // An hour and a half out wipes the component but no more.
        #expect(HealthKitService.derivedQuality(asleepMinutes: 480, wakeUps: 0, bedtimeOffsetMinutes: 300) == 7.0)
    }

    @Test("A night with nothing going for it never drops below 1")
    func floorAtOne() {
        #expect(HealthKitService.derivedQuality(asleepMinutes: 0, wakeUps: 100, bedtimeOffsetMinutes: 400) == 1.0)
    }

    @Test("A 6h58m night with one awakening lands near Apple's own score")
    func trackscoreReportedByHealth() {
        // The night behind the TestFlight report: Health scored it 88, the
        // old efficiency-only estimate scored it 9.1 off a different metric
        // entirely.
        #expect(HealthKitService.derivedQuality(asleepMinutes: 418, wakeUps: 1) == 9.0)
    }

    @Test("Imported nights carry a derived quality, not a flat placeholder")
    func nightsCarryDerivedQuality() {
        // A clean 8h night with no awakenings clears the duration target.
        let bedtime = Calendar.current.date(from: DateComponents(year: 2026, month: 6, day: 1, hour: 23))!
        let wakeTime = Calendar.current.date(from: DateComponents(year: 2026, month: 6, day: 2, hour: 7))!
        let samples = [HealthKitService.SleepSample(start: bedtime, end: wakeTime, stage: .asleep)]

        let night = HealthKitService.nights(from: samples).first
        #expect(night?.quality == 10.0)
    }
}

@Suite("Health Nutrient Catalog Tests")
struct HealthNutrientCatalogTests {
    @Test("Every catalog entry resolves to a real HealthKit quantity type")
    func identifiersResolve() {
        for nutrient in HealthNutrient.all {
            #expect(nutrient.quantityType != nil, "\(nutrient.key) should map to a HealthKit type")
        }
    }

    @Test("Catalog keys and identifiers are unique")
    func catalogUnique() {
        let keys = HealthNutrient.all.map(\.key)
        let identifiers = HealthNutrient.all.map(\.identifier.rawValue)
        #expect(Set(keys).count == keys.count)
        #expect(Set(identifiers).count == identifiers.count)
    }

    @Test("Catalog covers macros, minerals, vitamins and water")
    func catalogCoverage() {
        let keys = Set(HealthNutrient.all.map(\.key))
        let expected = [
            "calories", "protein", "carbs", "fat", "fiber", "sugar",
            "saturatedFat", "cholesterol", "sodium", "iron", "selenium",
            "vitaminA", "vitaminB12", "vitaminK", "caffeine", "water",
        ]
        for key in expected {
            #expect(keys.contains(key), "\(key) missing from catalog")
        }
    }
}

@Suite("What the meals written to Health hold")
struct HealthMealTests {
    private func totals(_ entries: [Entry], food: Food? = nil, keys: Set<String> = Set(HealthNutrient.all.map(\.key))) -> [String: Double] {
        var sources = HealthNutrition.Sources()
        if let food {
            sources.add(food)
        }
        let meals = HealthNutrition.meals(date: "2026-06-11", entries: entries, sources: sources, keys: keys)
        #expect(meals.count == 1)
        return meals.first?.amounts ?? [:]
    }

    @Test("Each meal keeps the time it was eaten at, and one without a time gets its usual hour")
    func mealTimes() throws {
        let morning = try #require(DateFormatting.date(from: "2026-06-11")).addingTimeInterval(7.5 * 60 * 60)
        let entries = [
            makeNutrientEntry(foodId: nil, servings: 1, quickCalories: 600),
            makeNutrientEntry(
                foodId: nil, servings: 1, quickCalories: 250, mealType: "Breakfast",
                eatenAt: DateFormatting.isoDateTimeString(from: morning)
            ),
        ]

        let meals = HealthNutrition.meals(date: "2026-06-11", entries: entries, sources: HealthNutrition.Sources(), keys: ["calories"])

        #expect(meals == [
            HealthNutrition.Meal(mealType: "Breakfast", start: morning, end: morning, amounts: ["calories": 250]),
            HealthNutrition.Meal(
                mealType: "lunch",
                start: morning.addingTimeInterval(4.5 * 60 * 60),
                end: morning.addingTimeInterval(4.5 * 60 * 60),
                amounts: ["calories": 600]
            ),
        ])
    }

    @Test("Food-backed entries multiply nutrients by servings")
    func foodEntryTotals() {
        let food = makeNutrientFood(id: "f1", calories: 100, protein: 10, magnesium: 50, vitaminC: 20)

        let result = totals([makeNutrientEntry(foodId: "f1", servings: 2)], food: food)

        #expect(result == ["calories": 200, "protein": 20, "magnesium": 100, "vitaminC": 40])
    }

    @Test("Quick entries contribute what they state")
    func quickEntryTotals() {
        let entry = makeNutrientEntry(
            foodId: nil, servings: 2, quickCalories: 250, quickProtein: 30, quickNutrients: ["sodium": 400]
        )

        #expect(totals([entry]) == ["calories": 500, "protein": 60, "sodium": 800])
    }

    @Test("Entries whose food is missing fall back to resolved macros")
    func missingFoodFallsBack() {
        let entry = makeNutrientEntry(foodId: "gone", servings: 2, calories: 100, protein: 5)

        #expect(totals([entry]) == ["calories": 200, "protein": 10])
    }

    @Test("Only requested nutrients are totalled, over every entry")
    func onlyRequestedNutrients() {
        let food = makeNutrientFood(id: "f1", calories: 100, protein: 10, magnesium: 50, vitaminC: 20)
        let entries = [
            makeNutrientEntry(foodId: "f1", servings: 1),
            makeNutrientEntry(foodId: nil, servings: 2, quickCalories: 50, quickProtein: 5),
        ]

        #expect(totals(entries, food: food, keys: ["calories"]) == ["calories": 200])
    }

    @Test("Recipes and supplements count what their foods hold")
    @MainActor
    func recipesAndSupplements() throws {
        let harness = try RepositoryHarness()
        harness.context.insert(LocalFood(food: makeNutrientFood(id: "f1", calories: 100, protein: 10, magnesium: 50)))
        let supplement = try JSONPatch.decode(Supplement.self, from: [
            "id": "s1", "userId": "u1", "name": "Magnesium", "scheduleType": "daily", "isActive": true, "sortOrder": 0,
            "ingredients": [[
                "id": "si1", "supplementId": "s1", "foodId": "tablet", "servings": 1, "sortOrder": 0,
                "food": [
                    "id": "tablet", "name": "Magnesium", "kind": "supplement", "servingSize": 1, "servingUnit": "g",
                    "calories": 0, "protein": 0, "carbs": 0, "fat": 0, "fiber": 0, "magnesium": 300,
                ],
            ]],
        ])
        harness.context.insert(LocalSupplement(supplement: supplement))
        let recipe = try harness.recipe(id: "r1", name: "Soup", ingredientFoodId: "f1")
        let entries = try [
            harness.entry(id: "e1", date: "2026-06-11", recipeId: "r1"),
            harness.entry(id: "e2", date: "2026-06-11", foodId: "tablet"),
        ]

        let sources = harness.entryRepository.healthSources(foodIds: ["tablet"], recipes: [recipe])

        let meals = HealthNutrition.meals(date: "2026-06-11", entries: entries, sources: sources, keys: ["magnesium"])
        #expect(meals.compactMap { $0.amounts["magnesium"] }.reduce(0, +) == 325)
    }
}

@Suite("Apple Health background delivery")
struct HealthBackgroundDeliveryTests {
    @Test("Only the types of the switched-on imports wake the app, active energy once an hour")
    func followsTheSwitches() {
        func delivered(weight: Bool = false, sleep: Bool = false, activity: HealthActivityScope? = nil) -> [String: HKUpdateFrequency] {
            let deliveries = HealthBackgroundDelivery.deliveries(weight: weight, sleep: sleep, activity: activity)
            return Dictionary(uniqueKeysWithValues: deliveries.map { ($0.type.identifier, $0.frequency) })
        }

        #expect(delivered().isEmpty)
        #expect(delivered(weight: true, sleep: true) == [
            HKQuantityTypeIdentifier.bodyMass.rawValue: .immediate,
            HKCategoryTypeIdentifier.sleepAnalysis.rawValue: .immediate,
        ])
        #expect(delivered(activity: .workouts) == [HKObjectType.workoutType().identifier: .immediate])
        #expect(delivered(activity: .allActivity) == [HKQuantityTypeIdentifier.activeEnergyBurned.rawValue: .hourly])
    }
}

@Suite("Water counter write")
struct WaterCounterWriteTests {
    private func rewrites(
        nutrients: [String],
        waterMl: Int?,
        writesCounter: Bool
    ) -> (nutrients: HealthKitService.DietaryRewrite, water: HealthKitService.DietaryRewrite) {
        HealthKitService.dietaryRewrites(
            date: "2026-06-11",
            entries: [makeNutrientEntry(foodId: nil, servings: 1, quickCalories: 250, quickNutrients: ["water": 30])],
            sources: HealthNutrition.Sources(),
            nutrients: HealthNutrient.all.filter { nutrients.contains($0.key) },
            waterMl: waterMl,
            writesWaterCounter: writesCounter
        )
    }

    private func figures(_ rewrite: HealthKitService.DietaryRewrite) -> [String] {
        rewrite.amounts.map { "\($0.key)=\($0.value)" }
    }

    @Test("The counter is written apart from the food totals and beside the water in foods")
    func counterIsApart() {
        let both = rewrites(nutrients: ["calories", "water"], waterMl: 750, writesCounter: true)
        #expect(both.nutrients.types == [.dietaryEnergyConsumed])
        #expect(figures(both.nutrients) == ["calories=250.0"])
        #expect(both.water.types == [.dietaryWater])
        #expect(figures(both.water) == ["water=30.0", "waterCounter=750.0"])
        #expect(both.water.amounts.map(\.mealType) == ["lunch", nil])
    }

    @Test("A cleared counter writes nothing but deletes its sample, and one switched off touches nothing")
    func clearedAndOff() {
        let cleared = rewrites(nutrients: [], waterMl: nil, writesCounter: true).water
        #expect(cleared == HealthKitService.DietaryRewrite(types: [.dietaryWater], amounts: []))
        #expect(rewrites(nutrients: ["calories"], waterMl: 750, writesCounter: false).water.types.isEmpty)
    }

    @Test("A day is only written again when something it holds changed")
    func markerFollowsTheContent() {
        let marker = HealthKitService.nutritionMarker
        let day = rewrites(nutrients: ["calories"], waterMl: 750, writesCounter: true)
        #expect(marker(day.nutrients) == marker(rewrites(nutrients: ["calories"], waterMl: 500, writesCounter: true).nutrients))
        #expect(marker(day.water) != marker(rewrites(nutrients: ["calories"], waterMl: 500, writesCounter: true).water))
        #expect(marker(day.nutrients) != marker(rewrites(nutrients: ["calories", "iron"], waterMl: 750, writesCounter: true).nutrients))
    }
}

// MARK: - Nutrient test helpers

private func makeNutrientFood(
    id: String,
    calories: Double,
    protein: Double,
    magnesium: Double? = nil,
    vitaminC: Double? = nil
) -> Food {
    Food(
        id: id, userId: "u1", name: "Test Food", brand: nil,
        servingSize: 100, servingUnit: .g,
        calories: calories, protein: protein, carbs: 0, fat: 0, fiber: 0,
        saturatedFat: nil, monounsaturatedFat: nil, polyunsaturatedFat: nil,
        transFat: nil, cholesterol: nil, omega3: nil, omega6: nil,
        sugar: nil, addedSugars: nil, sugarAlcohols: nil, starch: nil,
        sodium: nil, potassium: nil, calcium: nil, iron: nil,
        magnesium: magnesium, phosphorus: nil, zinc: nil, copper: nil,
        manganese: nil, selenium: nil, iodine: nil, fluoride: nil,
        chromium: nil, molybdenum: nil, chloride: nil,
        vitaminA: nil, vitaminC: vitaminC, vitaminD: nil, vitaminE: nil,
        vitaminK: nil, vitaminB1: nil, vitaminB2: nil, vitaminB3: nil,
        vitaminB5: nil, vitaminB6: nil, vitaminB7: nil, vitaminB9: nil,
        vitaminB12: nil, caffeine: nil, alcohol: nil, water: nil, salt: nil,
        barcode: nil, isFavorite: false, nutriScore: nil, novaGroup: nil,
        additives: nil, ingredientsText: nil, imageUrl: nil, labels: nil,
        createdAt: nil, updatedAt: nil
    )
}

private func makeNutrientEntry(
    foodId: String?,
    servings: Double,
    calories: Double? = nil,
    protein: Double? = nil,
    quickCalories: Double? = nil,
    quickProtein: Double? = nil,
    quickNutrients: [String: Double]? = nil,
    mealType: String = "lunch",
    eatenAt: String? = nil
) -> Entry {
    Entry(
        id: "e1", mealType: mealType, servings: servings, notes: nil,
        foodId: foodId, recipeId: nil,
        quickName: nil, quickCalories: quickCalories,
        quickProtein: quickProtein, quickCarbs: nil, quickFat: nil, quickFiber: nil, quickNutrients: quickNutrients,
        foodName: nil, calories: calories, protein: protein,
        carbs: nil, fat: nil, fiber: nil,
        servingSize: nil, servingUnit: nil,
        date: "2026-06-11", eatenAt: eatenAt, createdAt: nil, updatedAt: nil
    )
}

@Suite("HealthKit Locked Device Error Tests")
struct HealthKitLockedDeviceErrorTests {
    @Test("Database inaccessible is recognised as expected")
    func databaseInaccessible() {
        let error = NSError(domain: HKError.errorDomain, code: HKError.Code.errorDatabaseInaccessible.rawValue)
        #expect(HealthKitService.isProtectedDataInaccessible(error))
        #expect(HealthKitService.isProtectedDataInaccessible(HKError(.errorDatabaseInaccessible)))
    }

    @Test("Other HealthKit errors are still reported")
    func otherHealthKitError() {
        let error = NSError(domain: HKError.errorDomain, code: HKError.Code.errorAuthorizationDenied.rawValue)
        #expect(!HealthKitService.isProtectedDataInaccessible(error))
    }

    @Test("Same code in another domain is still reported")
    func otherDomain() {
        let error = NSError(domain: NSCocoaErrorDomain, code: HKError.Code.errorDatabaseInaccessible.rawValue)
        #expect(!HealthKitService.isProtectedDataInaccessible(error))
    }
}

@Suite("Activity import")
struct ActivityImportTests {
    private func day(_ date: String, kcal: Int? = nil, source: String? = nil) -> DayProperties {
        DayProperties(date: date, isFastingDay: false, activityCalories: kcal, activityCaloriesSource: source)
    }

    private func changes(
        kcal: [String: Int] = [:],
        withoutWorkout: Set<String> = [],
        stored: [DayProperties] = []
    ) -> [HealthKitImporter.ActivityChange] {
        HealthKitImporter.activityChanges(
            HealthKitImporter.ActivityReadings(kcal: kcal, withoutWorkout: withoutWorkout),
            stored: Dictionary(uniqueKeysWithValues: stored.map { ($0.date, $0) })
        )
    }

    @Test("Days without activity calories are filled, oldest first")
    func fillsEmptyDays() {
        let result = changes(
            kcal: ["2026-06-11": 1058, "2026-06-10": 723],
            stored: [day("2026-06-11")]
        )
        #expect(result == [
            .init(day: "2026-06-10", kcal: 723),
            .init(day: "2026-06-11", kcal: 1058),
        ])
    }

    @Test("An imported day follows Apple Health, an unchanged one is left alone")
    func updatesImportedDays() {
        let result = changes(
            kcal: ["2026-06-10": 723, "2026-06-11": 1058],
            stored: [
                day("2026-06-10", kcal: 723, source: "apple_health"),
                day("2026-06-11", kcal: 723, source: "apple_health"),
            ]
        )
        #expect(result == [.init(day: "2026-06-11", kcal: 1058)])
    }

    @Test("A value from elsewhere is never overwritten or cleared")
    func keepsOtherSources() {
        let result = changes(
            kcal: ["2026-06-08": 900, "2026-06-09": 900, "2026-06-10": 900],
            withoutWorkout: ["2026-06-11"],
            stored: [
                day("2026-06-08", kcal: 400, source: "manual"),
                day("2026-06-09", kcal: 400, source: "health_connect"),
                day("2026-06-10", kcal: 400),
                day("2026-06-11", kcal: 400, source: "manual"),
            ]
        )
        #expect(result.isEmpty)
    }

    @Test("Back on workouts only, a day without one loses its imported total")
    func clearsDaysWithoutWorkout() {
        let result = changes(
            kcal: ["2026-06-10": 723],
            withoutWorkout: ["2026-06-11", "2026-06-12"],
            stored: [
                day("2026-06-10", kcal: 1058, source: "apple_health"),
                day("2026-06-11", kcal: 412, source: "apple_health"),
            ]
        )
        #expect(result == [
            .init(day: "2026-06-10", kcal: 723),
            .init(day: "2026-06-11", kcal: nil),
        ])
    }

    @Test("The scope is stored under a stable name")
    func scopeRawValues() {
        #expect(HealthActivityScope.workouts.rawValue == "workouts")
        #expect(HealthActivityScope.allActivity.rawValue == "all_activity")
    }
}

@Suite("Weight import")
struct WeightImportTests {
    private typealias Reading = HealthImportLedger.Reading

    private func time(_ day: Int, _ hour: Int) throws -> Date {
        try #require(Calendar.current.date(from: DateComponents(year: 2026, month: 6, day: day, hour: hour)))
    }

    private func sample(_ kg: Double, _ day: Int, _ hour: Int) throws -> HealthKitService.WeightSample {
        try HealthKitService.WeightSample(date: time(day, hour), weightKg: kg)
    }

    private func entry(_ kg: Double, _ date: String) -> WeightEntry {
        WeightEntry(
            id: "w-\(date)", userId: "u1", weightKg: kg, entryDate: date,
            loggedAt: nil, notes: nil, createdAt: nil, updatedAt: nil
        )
    }

    @Test("New days take the day's latest reading, oldest day first")
    func importsLatestReading() throws {
        let changes = try HealthKitImporter.weightChanges(
            [sample(80.1, 11, 7), sample(80.456, 10, 20), sample(81, 10, 7)],
            stored: [],
            ledger: [:]
        )
        #expect(try changes == [
            .init(day: "2026-06-10", weightKg: 80.46, readAt: time(10, 20), entryId: nil),
            .init(day: "2026-06-11", weightKg: 80.1, readAt: time(11, 7), entryId: nil),
        ])
    }

    @Test("An entry from elsewhere is left alone")
    func keepsOwnEntries() throws {
        let changes = try HealthKitImporter.weightChanges(
            [sample(80, 10, 7)],
            stored: [entry(79, "2026-06-10")],
            ledger: [:]
        )
        #expect(changes.isEmpty)
    }

    @Test("An untouched import follows a reading that was replaced in Health")
    func correctsReplacedReading() throws {
        let ledger = try ["2026-06-10": Reading(value: "800.0", at: time(10, 7))]
        let changes = try HealthKitImporter.weightChanges(
            [sample(80, 10, 8)],
            stored: [entry(800, "2026-06-10")],
            ledger: ledger
        )
        #expect(try changes == [.init(day: "2026-06-10", weightKg: 80, readAt: time(10, 8), entryId: "w-2026-06-10")])
    }

    @Test("A second reading of the day does not replace the imported one")
    func keepsFirstImport() throws {
        let ledger = try ["2026-06-10": Reading(value: "80.0", at: time(10, 7))]
        let changes = try HealthKitImporter.weightChanges(
            [sample(81, 10, 20), sample(80, 10, 7)],
            stored: [entry(80, "2026-06-10")],
            ledger: ledger
        )
        #expect(changes.isEmpty)
    }

    @Test("An import the user edited stays edited")
    func keepsEditedImport() throws {
        let ledger = try ["2026-06-10": Reading(value: "80.0", at: time(10, 7))]
        let changes = try HealthKitImporter.weightChanges(
            [sample(81, 10, 8)],
            stored: [entry(79.5, "2026-06-10")],
            ledger: ledger
        )
        #expect(changes.isEmpty)
    }

    @Test("A deleted day stays deleted until a later reading")
    func respectsDeletion() throws {
        let ledger = try ["2026-06-10": Reading(at: time(10, 9))]
        #expect(try HealthKitImporter.weightChanges([sample(80, 10, 7)], stored: [], ledger: ledger).isEmpty)
        let later = try HealthKitImporter.weightChanges([sample(80, 10, 7), sample(81, 10, 20)], stored: [], ledger: ledger)
        #expect(later.map(\.weightKg) == [81])
    }
}

@Suite("Sleep import")
struct SleepImportTests {
    private typealias Reading = HealthImportLedger.Reading

    private let day = "2026-06-10"
    private let value = HealthImportLedger.nightValue(
        bedtime: "2026-06-09T21:00:00Z", wakeTime: "2026-06-10T02:00:00Z", minutes: 290, wakeUps: 1
    )

    private func night(wakeTime: String, minutes: Int) throws -> HealthKitService.SleepNight {
        try HealthKitService.SleepNight(
            entryDate: day,
            bedtime: #require(DateFormatting.isoDateTime(from: "2026-06-09T21:00:00Z")),
            wakeTime: #require(DateFormatting.isoDateTime(from: wakeTime)),
            asleepMinutes: minutes,
            wakeUps: 1,
            quality: 7.5
        )
    }

    /// As the server writes it, with milliseconds.
    private func entry(minutes: Int = 290, quality: Double = 6) -> SleepEntry {
        SleepEntry(
            id: "s1", userId: "u1", entryDate: day, durationMinutes: minutes, quality: quality,
            bedtime: "2026-06-09T21:00:00.000Z", wakeTime: "2026-06-10T02:00:00.000Z", wakeUps: 1,
            sleepLatencyMinutes: nil, deepSleepMinutes: nil, lightSleepMinutes: nil, remSleepMinutes: nil,
            source: nil, notes: nil, loggedAt: nil, createdAt: nil, updatedAt: nil
        )
    }

    private func changes(
        stored: [SleepEntry],
        known: HealthImportLedger.Reading?,
        wakeTime: String = "2026-06-10T05:00:00Z",
        minutes: Int = 465
    ) throws -> [HealthKitImporter.SleepChange] {
        try HealthKitImporter.sleepChanges(
            [night(wakeTime: wakeTime, minutes: minutes)],
            stored: stored,
            ledger: known.map { [day: $0] } ?? [:]
        )
    }

    @Test("A new night is imported, a deleted one is not")
    func importsNewNights() throws {
        #expect(try changes(stored: [], known: nil).map(\.entryId) == [nil])
        #expect(try changes(stored: [], known: Reading(at: Date())).isEmpty)
    }

    @Test("An untouched import follows the rest of the night")
    func completesNight() throws {
        let result = try changes(stored: [entry()], known: Reading(value: value, quality: 6, at: Date()))
        #expect(result.map(\.entryId) == ["s1"])
        #expect(result.map(\.keepsQuality) == [false])
    }

    @Test("The user's own rating stays when the night is corrected")
    func keepsOwnQuality() throws {
        let result = try changes(stored: [entry(quality: 9)], known: Reading(value: value, quality: 6, at: Date()))
        #expect(result.map(\.keepsQuality) == [true])
    }

    @Test("An unchanged, an edited and an unknown night are left alone")
    func leavesNightsAlone() throws {
        let known = Reading(value: value, quality: 6, at: Date())
        #expect(try changes(stored: [entry()], known: known, wakeTime: "2026-06-10T02:00:00Z", minutes: 290).isEmpty)
        #expect(try changes(stored: [entry(minutes: 300)], known: known).isEmpty)
        #expect(try changes(stored: [entry()], known: nil).isEmpty)
    }
}

@Suite("Apple Health write-back")
struct HealthWriteBackTests {
    private func change(
        _ value: String?,
        day: String = "2026-06-10",
        isLatest: Bool = true,
        isEdited: Bool = false
    ) -> HealthKitService.WriteBack {
        HealthKitService.WriteBack(day: day, value: value, isLatest: isLatest, isEdited: isEdited, isInHealth: false)
    }

    @Test("The newest day is written once per value")
    func writesNewestOnce() {
        #expect(change("80.0").isNeeded(lastWritten: nil))
        #expect(change("80.0").isNeeded(lastWritten: "2026-06-09:80.0"))
        #expect(change("80.5").isNeeded(lastWritten: "2026-06-10:80.0"))
        #expect(!change("80.0").isNeeded(lastWritten: "2026-06-10:80.0"))
        #expect(!change(nil).isNeeded(lastWritten: nil))
    }

    @Test("A day that became the newest through a deletion is not written")
    func ignoresOlderDays() {
        #expect(!change("80.0").isNeeded(lastWritten: "2026-06-11:deleted"))
        #expect(!change("80.0", isLatest: false).isNeeded(lastWritten: nil))
    }

    @Test("An edited or deleted day is always brought in line")
    func followsEdits() {
        #expect(change("80.0", isLatest: false, isEdited: true).isNeeded(lastWritten: "2026-06-11:81.0"))
        #expect(change(nil, isLatest: false, isEdited: true).isNeeded(lastWritten: "2026-06-10:80.0"))
        #expect(change(nil).marker == "2026-06-10:deleted")
    }
}
