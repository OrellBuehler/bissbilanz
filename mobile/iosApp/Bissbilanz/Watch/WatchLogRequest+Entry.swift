import Foundation

extension WatchLogRequest {
    /// The phone's write for a log from the watch, with the time the watch
    /// logged it; an older watch build sends none, and `EntryRepository`
    /// stamps the time it arrives.
    var entryCreate: EntryCreate {
        EntryCreate(
            foodId: foodId,
            recipeId: recipeId,
            mealType: mealType,
            servings: servings,
            date: date,
            quickName: quickName,
            quickCalories: quickCalories,
            quickProtein: quickProtein,
            quickCarbs: quickCarbs,
            quickFat: quickFat,
            quickFiber: quickFiber,
            eatenAt: eatenAt
        )
    }
}
