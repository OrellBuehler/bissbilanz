import shared
import SwiftUI

// Card order per tab, matching Android's `InsightsScreen` exactly — a section the
// user learns to scroll to should be in the same place on either phone.

struct NutritionInsightsTab: View {
    let bundle: InsightsBundle
    /// The selected range; a card says when its data covers a different period.
    let rangeDays: Int
    let references: NutrientReferenceBasis

    var body: some View {
        NOVAScoreCard(result: bundle.nova)
        OmegaRatioCard(result: bundle.omega, references: references)
        DIIScoreCard(result: bundle.dii)
        TEFCard(result: bundle.tef)
        ProteinDistributionCard(result: bundle.proteinDistribution)
        CalorieFrontLoadingCard(result: bundle.frontLoading)
        CalorieCyclingCard(result: bundle.calorieCycling)
        WeekdayWeekendCard(result: bundle.weekdayWeekend, rangeDays: rangeDays)
        MealRegularityCard(result: bundle.mealRegularity)
        FoodDiversityCard(result: bundle.foodDiversity, rangeDays: rangeDays)
    }
}

struct WeightInsightsTab: View {
    let bundle: InsightsBundle
    let rangeDays: Int
    let references: NutrientReferenceBasis

    var body: some View {
        AdaptiveTDEECard(result: bundle.tdee, rangeDays: rangeDays)
        PlateauDetectionCard(result: bundle.plateau, rangeDays: rangeDays)
        WeightForecastCard(result: bundle.weightForecast, tdee: bundle.tdee, rangeDays: rangeDays)
        SodiumWeightCard(result: bundle.sodiumWeight, rangeDays: rangeDays)
        CaloricLagCard(result: bundle.caloricLag, rangeDays: rangeDays)
        MacroImpactCard(correlations: bundle.macroImpact, rangeDays: rangeDays)
        MealTimingWeightCard(summary: bundle.mealTiming)
        NutrientAdequacyCard(
            items: bundle.nutrientAdequacy,
            days: Int(bundle.nutrientAdequacyDays),
            references: references,
            biologicalSex: bundle.biologicalSex
        )
    }
}

struct SleepInsightsTab: View {
    let bundle: InsightsBundle
    let rangeDays: Int

    var body: some View {
        FoodSleepCard(result: bundle.foodSleep, rangeDays: rangeDays)
        NutrientSleepCard(correlations: bundle.nutrientSleep, rangeDays: rangeDays)
        PreSleepWindowCard(summary: bundle.preSleepTiming)
        CaffeineSleepCard(result: bundle.caffeineSleep, rangeDays: rangeDays)
    }
}
