import SwiftUI
import UIKit

extension View {
    /// Keeps the screen on while this view is shown (cooking, a running workout).
    func keepsScreenAwake() -> some View {
        modifier(ScreenAwake())
    }
}

private struct ScreenAwake: ViewModifier {
    @State private var isHeld = false
    @State private var wasDisabled = false

    func body(content: Content) -> some View {
        content
            .onAppear(perform: hold)
            .onDisappear(perform: release)
    }

    /// Guarded so an `onAppear` that isn't preceded by an `onDisappear` (a
    /// presentation over this view) can't record our own `true` as the value to
    /// restore, which would leave the screen awake for good.
    private func hold() {
        guard !isHeld else { return }
        wasDisabled = UIApplication.shared.isIdleTimerDisabled
        UIApplication.shared.isIdleTimerDisabled = true
        isHeld = true
    }

    private func release() {
        guard isHeld else { return }
        UIApplication.shared.isIdleTimerDisabled = wasDisabled
        isHeld = false
    }
}
