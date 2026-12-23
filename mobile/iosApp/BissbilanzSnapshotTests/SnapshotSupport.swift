@testable import Bissbilanz
import SnapshotTesting
import SwiftUI
import Testing
import UIKit

/// Every snapshot test, one at a time: they share the pinned clock, the app
/// language and the test host's scene.
@MainActor
@Suite(.serialized)
struct SnapshotTests {}

/// The simulator, clock, time zone and locale the reference images come from.
/// `scripts/ios/snapshot-tests.sh` runs on exactly this; anywhere else the
/// tests fail with what differs instead of comparing against images they
/// cannot match.
enum SnapshotEnvironment {
    static let deviceName = "iPhone 17"
    static let systemVersion = "27.0"
    static let timeZone = "Europe/Zurich"
    static let region = "CH"
    static let language = "en"
    /// Wednesday 10 June 2026, 12:30 in Zurich. Far from any real run, so a
    /// screen that still reads the real clock shows up as a changed image.
    static let now = Date(timeIntervalSince1970: 1_781_087_400)

    @MainActor
    static func require() throws {
        let device = ProcessInfo.processInfo.environment["SIMULATOR_DEVICE_NAME"] ?? "a device that is no simulator"
        let version = UIDevice.current.systemVersion
        var differences: [String] = []
        if device != deviceName {
            differences.append("device \(device)")
        }
        if version.split(separator: ".").prefix(2).joined(separator: ".") != systemVersion {
            differences.append("iOS \(version)")
        }
        if TimeZone.current.identifier != timeZone {
            differences.append("time zone \(TimeZone.current.identifier)")
        }
        if Locale.current.region?.identifier != region {
            differences.append("region \(Locale.current.region?.identifier ?? "none")")
        }
        if Locale.preferredLanguages.first?.hasPrefix(language) != true {
            differences.append("language \(Locale.preferredLanguages.first ?? "none")")
        }
        if !differences.isEmpty {
            throw SnapshotEnvironmentMismatch(differences: differences)
        }
    }
}

struct SnapshotEnvironmentMismatch: Error, CustomStringConvertible {
    let differences: [String]

    var description: String {
        "The reference images were recorded on an \(SnapshotEnvironment.deviceName) simulator with iOS "
            + "\(SnapshotEnvironment.systemVersion) in \(SnapshotEnvironment.timeZone), language "
            + "\(SnapshotEnvironment.language), region \(SnapshotEnvironment.region); this run differs: "
            + "\(differences.joined(separator: ", ")). Run scripts/ios/snapshot-tests.sh, which sets all of "
            + "these (see mobile/iosApp/CLAUDE.md)."
    }
}

enum SnapshotRenderError: Error, CustomStringConvertible {
    case noScene
    case notDrawn
    case unsettled(draws: Int, kept: String?)
    case cutOff(points: Int)

    var description: String {
        switch self {
        case .noScene: "The test host has no window scene to draw in."
        case .notDrawn: "The window could not be drawn."
        case let .unsettled(draws, kept):
            "The screen was still changing after \(draws) draws."
                + (kept.map { " The last two different ones are in \($0)." } ?? "")
        case let .cutOff(points):
            "A scroll view still hides \(points) points after the window grew to fit the screen: "
                + "a nested scroll view of fixed height, or content that grows with the window."
        }
    }
}

extension UIUserInterfaceStyle {
    var snapshotName: String {
        self == .dark ? "dark" : "light"
    }
}

/// Draws views the way the device shows them: in a window of the test host's
/// scene, with the real safe areas for a screen, then draws again until three
/// draws in a row are identical (loads from the store). UIKit animations are
/// off meanwhile: a sheet's spring moves by less than a pixel at its end, which
/// two draws can miss.
@MainActor
enum SnapshotRenderer {
    /// Half the device's 3x: plenty to see a regression, a third of the bytes.
    static let scale: CGFloat = 2
    /// The pinned iPhone's width in points.
    static let width: CGFloat = 402
    /// How many draws a screen gets to come to rest, about 15 seconds of
    /// watching it. Counted in draws, not seconds: while the app keeps the main
    /// thread busy (loading Insights held it for 6 to 7 seconds on CI) nothing
    /// can be drawn, and that time is not a screen that keeps changing.
    private static let drawLimit = 40
    private static let pause = Duration.milliseconds(300)
    /// How tall a whole screen may grow, and in how many steps.
    private static let wholeHeightLimit: CGFloat = 10000
    private static let growLimit = 8

    /// The screen of the pinned iPhone, safe areas included. `whole` grows the
    /// window until no scroll view can scroll any more, so the image holds
    /// everything the screen shows, and fails if one still cuts content off.
    /// The render server refuses windows that tall, so a whole screen is drawn
    /// from its layers on the CPU (Ledger has no blur or glass it would miss).
    /// `after` holds the first draw back, for a screen that waits before it asks.
    static func screen(
        _ view: some View,
        style: UIUserInterfaceStyle,
        whole: Bool = false,
        after delay: Duration = .zero
    ) async throws -> UIImage {
        let scene = try windowScene()
        let controller = UIHostingController(rootView: view)
        let size = scene.screen.bounds.size
        return try await draw(controller, in: scene, size: size, style: style, whole: whole, after: delay)
    }

    /// A block of views at the screen's width, as tall as it needs, without
    /// safe areas.
    static func block(_ view: some View, style: UIUserInterfaceStyle) async throws -> UIImage {
        let scene = try windowScene()
        let controller = UIHostingController(rootView: view)
        controller.safeAreaRegions = []
        controller.overrideUserInterfaceStyle = style
        let fitted = controller.sizeThatFits(in: CGSize(width: width, height: .greatestFiniteMagnitude))
        let size = CGSize(width: width, height: fitted.height.rounded(.up))
        return try await draw(controller, in: scene, size: size, style: style, whole: false)
    }

    private static func windowScene() throws -> UIWindowScene {
        guard let scene = UIApplication.shared.connectedScenes.compactMap({ $0 as? UIWindowScene }).first else {
            throw SnapshotRenderError.noScene
        }
        return scene
    }

    private static func draw(
        _ controller: UIViewController,
        in scene: UIWindowScene,
        size: CGSize,
        style: UIUserInterfaceStyle,
        whole: Bool,
        after delay: Duration = .zero
    ) async throws -> UIImage {
        let animationsWereEnabled = UIView.areAnimationsEnabled
        UIView.setAnimationsEnabled(false)
        defer { UIView.setAnimationsEnabled(animationsWereEnabled) }
        let window = UIWindow(windowScene: scene)
        window.frame = CGRect(origin: .zero, size: size)
        window.windowLevel = .alert + 1
        window.overrideUserInterfaceStyle = style
        window.traitOverrides.preferredContentSizeCategory = .large
        window.backgroundColor = .ledger(LedgerPalette.ground)
        window.rootViewController = controller
        window.isHidden = false
        defer {
            controller.presentedViewController?.dismiss(animated: false)
            window.isHidden = true
            window.rootViewController = nil
        }
        try await Task.sleep(for: delay)
        var image = try await settledImage(of: window, fromLayers: whole)
        guard whole else { return image }
        for _ in 0 ..< growLimit {
            let hidden = hiddenHeight(in: window)
            guard hidden > 0.5, window.bounds.height < wholeHeightLimit else { break }
            window.frame.size.height = min(window.bounds.height + hidden.rounded(.up), wholeHeightLimit)
            window.layoutIfNeeded()
            image = try await settledImage(of: window, fromLayers: true)
        }
        let hidden = hiddenHeight(in: window)
        if hidden > 0.5 {
            throw SnapshotRenderError.cutOff(points: Int(hidden.rounded(.up)))
        }
        return image
    }

    /// How far the most cut-off vertical scroll view under `view` can still
    /// scroll. Sideways scrollers (tabs, chips) do not count.
    private static func hiddenHeight(in view: UIView) -> CGFloat {
        var hidden: CGFloat = 0
        if let scroll = view as? UIScrollView, scroll.isScrollEnabled, !(scroll is UITextView),
           scroll.contentSize.width <= scroll.bounds.width + 0.5
        {
            let inset = scroll.adjustedContentInset
            hidden = scroll.contentSize.height + inset.top + inset.bottom - scroll.bounds.height
        }
        return view.subviews.reduce(hidden) { max($0, hiddenHeight(in: $1)) }
    }

    private static func settledImage(of window: UIWindow, fromLayers: Bool) async throws -> UIImage {
        let format = UIGraphicsImageRendererFormat()
        format.scale = scale
        format.opaque = true
        format.preferredRange = .standard
        let renderer = UIGraphicsImageRenderer(bounds: window.bounds, format: format)
        var previous: (image: UIImage, data: Data)?
        var changedFrom: UIImage?
        var unchanged = 0
        var busiest = try await busyWhileSleeping(for: .milliseconds(500))
        var slowestDraw = Duration.zero
        for _ in 0 ..< drawLimit {
            var drawn = false
            let drawStart = ContinuousClock.now
            let image = renderer.image { context in
                if fromLayers {
                    window.layoutIfNeeded()
                    window.layer.render(in: context.cgContext)
                    drawn = true
                } else {
                    drawn = window.drawHierarchy(in: window.bounds, afterScreenUpdates: true)
                }
            }
            guard drawn, let data = image.pngData() else {
                throw SnapshotRenderError.notDrawn
            }
            slowestDraw = max(slowestDraw, ContinuousClock.now - drawStart)
            if data == previous?.data {
                unchanged += 1
            } else {
                unchanged = 0
                changedFrom = previous?.image
            }
            if unchanged == 2 {
                reportSlow(busiest: busiest, slowestDraw: slowestDraw)
                return image
            }
            previous = (image, data)
            let busy = try await busyWhileSleeping(for: pause)
            busiest = max(busiest, busy)
        }
        reportSlow(busiest: busiest, slowestDraw: slowestDraw)
        let kept = keep([changedFrom, previous?.image].compactMap { $0 })
        throw SnapshotRenderError.unsettled(draws: drawLimit, kept: kept)
    }

    /// Sleeps, and answers how much longer the main thread took to come back:
    /// the time the app kept it busy.
    private static func busyWhileSleeping(for duration: Duration) async throws -> Duration {
        let start = ContinuousClock.now
        try await Task.sleep(for: duration)
        return ContinuousClock.now - start - duration
    }

    /// A main thread the app keeps busy for seconds, or a draw that takes that
    /// long, is what makes a screen slow to come to rest, so the log says so.
    private static func reportSlow(busiest: Duration, slowestDraw: Duration) {
        guard busiest > .seconds(1) || slowestDraw > .seconds(1) else { return }
        let name = Test.current?.name ?? "A snapshot"
        print("\(name): main thread busy for up to \(seconds(busiest)) s, slowest draw \(seconds(slowestDraw)) s")
    }

    private static func seconds(_ duration: Duration) -> String {
        let value = Double(duration.components.seconds) + Double(duration.components.attoseconds) / 1e18
        return String(format: "%.1f", value)
    }

    /// Writes the last two different draws of a screen that did not come to
    /// rest next to the failure images CI uploads, and says where.
    private static func keep(_ images: [UIImage]) -> String? {
        guard let folder = ProcessInfo.processInfo.environment["SNAPSHOT_ARTIFACTS"], !images.isEmpty else {
            return nil
        }
        let directory = URL(fileURLWithPath: folder, isDirectory: true).appendingPathComponent("unsettled")
        let name = (Test.current?.name ?? "screen").replacingOccurrences(of: "()", with: "")
        do {
            try FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true)
            for (index, image) in images.enumerated() {
                guard let data = image.pngData() else { throw SnapshotRenderError.notDrawn }
                try data.write(to: directory.appendingPathComponent("\(name)-\(index + 1).png"))
            }
        } catch {
            Issue.record(error, "Could not keep the draws of the screen that kept changing")
            return nil
        }
        return directory.path
    }
}

/// Compares against the reference image next to the calling test file
/// (`__Snapshots__/<file>/<test>.<name>.png`). Every pixel has to match within
/// a colour difference of 2 (CIE ΔE), which absorbs GPU rounding but not a
/// moved, recoloured or changed glyph.
@MainActor
func assertImageSnapshot(
    _ image: UIImage,
    named name: String,
    fileID: StaticString = #fileID,
    filePath: StaticString = #filePath,
    testName: String = #function,
    line: UInt = #line,
    column: UInt = #column
) {
    assertSnapshot(
        of: image,
        as: .image(precision: 1, perceptualPrecision: 0.98, scale: SnapshotRenderer.scale),
        named: name,
        fileID: fileID,
        file: filePath,
        testName: testName,
        line: line,
        column: column
    )
}
