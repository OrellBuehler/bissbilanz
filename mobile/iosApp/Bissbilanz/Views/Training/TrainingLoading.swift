import SwiftUI

extension View {
    /// Reads the workouts and the exercises from this device, for every screen that shows them.
    func loadsTraining() -> some View {
        modifier(TrainingLoading())
    }
}

private struct TrainingLoading: ViewModifier {
    @Environment(TrainingRepository.self) private var trainingRepository

    func body(content: Content) -> some View {
        content.task { await trainingRepository.prepare(language: L10n.currentLocale.rawValue) }
    }
}
