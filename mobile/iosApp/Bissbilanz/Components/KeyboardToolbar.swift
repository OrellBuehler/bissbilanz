import SwiftUI

extension View {
    /// Finishing touches every native data-entry form gets: a "Done" button
    /// above the keyboard (decimal and number pads have no return key, so this
    /// is the only way to dismiss them) plus interactive swipe-to-dismiss while
    /// scrolling the form. Attach to the `Form`, `List`, or `ScrollView` of an
    /// editing sheet, before the `safeAreaInset` of its bottom bar, so Done sits
    /// above that bar. `withIcon` shows a keyboard glyph instead of the word, where
    /// "Done" means something else.
    func keyboardDismissable(withIcon: Bool = false) -> some View {
        modifier(KeyboardDismissal(withIcon: withIcon))
    }
}

/// Done is an inset of the form, not a `.keyboard` toolbar item: from iOS 26
/// that toolbar floats over the form's bottom bar, and its empty part takes the
/// taps meant for the stepper under it.
private struct KeyboardDismissal: ViewModifier {
    let withIcon: Bool

    @State private var isEditing = false

    func body(content: Content) -> some View {
        content
            .scrollDismissesKeyboard(.interactively)
            .background {
                KeyboardObserver(isEditing: $isEditing)
                    .allowsHitTesting(false)
                    .accessibilityHidden(true)
            }
            .safeAreaInset(edge: .bottom, spacing: 0) {
                if isEditing {
                    KeyboardDoneBar(withIcon: withIcon)
                }
            }
    }
}

private struct KeyboardDoneBar: View {
    let withIcon: Bool

    var body: some View {
        HStack {
            Spacer()
            Button {
                UIApplication.shared.sendAction(
                    #selector(UIResponder.resignFirstResponder),
                    to: nil,
                    from: nil,
                    for: nil
                )
            } label: {
                if withIcon {
                    Image(systemName: "keyboard.chevron.compact.down")
                        .accessibilityLabel(L10n.trainingHideKeyboard)
                } else {
                    Text(L10n.done)
                }
            }
            .buttonStyle(.ledgerTertiary)
        }
        .padding(.horizontal, Ledger.Metric.screenPadding)
        .background(Ledger.ground.ignoresSafeArea(edges: .bottom))
        .overlay(alignment: .top) {
            Rectangle()
                .fill(Ledger.hairline)
                .frame(height: Ledger.Metric.hairline)
        }
    }
}

/// Follows the keyboard for the screen it lies in. Every screen in the app
/// hears of the keyboard, the ones under an open sheet too, so it only counts
/// while the field being edited is on this screen.
private struct KeyboardObserver: UIViewRepresentable {
    @Binding var isEditing: Bool

    func makeUIView(context _: Context) -> KeyboardObserverView {
        let view = KeyboardObserverView()
        view.onChange = { isEditing = $0 }
        return view
    }

    func updateUIView(_: KeyboardObserverView, context _: Context) {}
}

private final class KeyboardObserverView: UIView {
    var onChange: (Bool) -> Void = { _ in }

    init() {
        super.init(frame: .zero)
        let center = NotificationCenter.default
        center.addObserver(
            self,
            selector: #selector(keyboardWillShow),
            name: UIResponder.keyboardWillShowNotification,
            object: nil
        )
        center.addObserver(
            self,
            selector: #selector(keyboardWillHide),
            name: UIResponder.keyboardWillHideNotification,
            object: nil
        )
    }

    @available(*, unavailable)
    required init?(coder _: NSCoder) {
        nil
    }

    @objc private func keyboardWillShow() {
        var responder: UIResponder? = self
        while let current = responder, !(current is UIViewController) {
            responder = current.next
        }
        onChange((responder as? UIViewController)?.view.containsFirstResponder ?? false)
    }

    @objc private func keyboardWillHide() {
        onChange(false)
    }
}

private extension UIView {
    var containsFirstResponder: Bool {
        isFirstResponder || subviews.contains { $0.containsFirstResponder }
    }
}
