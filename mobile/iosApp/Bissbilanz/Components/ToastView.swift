import SwiftUI

struct ToastModifier: ViewModifier {
    @Binding var message: String?
    var duration: TimeInterval = 2.0

    @Environment(\.accessibilityReduceMotion) private var reduceMotion

    func body(content: Content) -> some View {
        content
            .overlay(alignment: .bottom) {
                if let message {
                    Text(message)
                        .ledgerType(.labelMedium)
                        .foregroundStyle(Ledger.onInk)
                        .multilineTextAlignment(.center)
                        .padding(.horizontal, 16)
                        .padding(.vertical, 12)
                        .background(Ledger.ink, in: RoundedRectangle(cornerRadius: Ledger.Radius.control, style: .continuous))
                        .padding(.horizontal, Ledger.Metric.screenPadding)
                        .padding(.bottom, 80)
                        .transition(.move(edge: .bottom).combined(with: .opacity))
                        .onAppear {
                            Task {
                                try? await Task.sleep(for: .seconds(duration))
                                withAnimation(reduceMotion ? nil : .easeOut(duration: 0.3)) { self.message = nil }
                            }
                        }
                }
            }
            .animation(reduceMotion ? nil : .spring(duration: 0.3), value: message)
    }
}

extension View {
    func toast(message: Binding<String?>, duration: TimeInterval = 2.0) -> some View {
        modifier(ToastModifier(message: message, duration: duration))
    }
}
