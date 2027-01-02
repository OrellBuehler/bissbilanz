import Foundation
import HealthKit
import UIKit

/// Runs the Apple Health import when Health gets new data, also while the app
/// is closed: iOS then wakes it in the background, which takes the HealthKit
/// background delivery entitlement. So a weigh-in or the day's activity reaches
/// the widgets, the watch and the other devices without the app being opened.
/// A locked iPhone keeps Health encrypted, so what arrives meanwhile is read
/// after the next unlock.
@MainActor
enum HealthBackgroundDelivery {
    private static let store = HKHealthStore()
    private static var observers: [String: (type: HKSampleType, query: HKObserverQuery)] = [:]
    /// The observers set up at launch that have not reported yet.
    private static var starting: Set<String> = []
    private static var onNewData: (@MainActor () async -> Void)?
    private static var run: Task<Void, Never>?
    private static var needsRun = false

    /// Has to run on every launch: iOS only hands data to an app that set its
    /// observers up again.
    static func start(onNewData: @escaping @MainActor () async -> Void) {
        self.onNewData = onNewData
        update()
        starting = Set(observers.keys)
    }

    /// Follows the import switches. Called again when one of them changes.
    static func update() {
        guard onNewData != nil, HKHealthStore.isHealthDataAvailable() else { return }
        let defaults = UserDefaults.standard
        let wanted = deliveries(
            weight: defaults.bool(forKey: HealthKitService.syncEnabledKey),
            sleep: defaults.bool(forKey: HealthKitService.readSleepEnabledKey),
            activity: defaults.bool(forKey: HealthKitService.readActivityEnabledKey) ? HealthKitService.activityScope : nil
        )
        let wantedIds = Set(wanted.map(\.type.identifier))
        for (identifier, observer) in observers where !wantedIds.contains(identifier) {
            observers[identifier] = nil
            store.stop(observer.query)
            setDelivery(of: observer.type, frequency: nil)
        }
        for delivery in wanted where observers[delivery.type.identifier] == nil {
            let query = observe(delivery.type)
            observers[delivery.type.identifier] = (delivery.type, query)
            store.execute(query)
            setDelivery(of: delivery.type, frequency: delivery.frequency)
        }
    }

    /// The types the imports read and how soon iOS should hand them over. Active
    /// energy changes every few minutes, so once an hour is enough.
    nonisolated static func deliveries(
        weight: Bool,
        sleep: Bool,
        activity: HealthActivityScope?
    ) -> [(type: HKSampleType, frequency: HKUpdateFrequency)] {
        var result: [(type: HKSampleType, frequency: HKUpdateFrequency)] = []
        if weight {
            result.append((HKQuantityType(.bodyMass), .immediate))
        }
        if sleep {
            result.append((HKCategoryType(.sleepAnalysis), .immediate))
        }
        switch activity {
        case .workouts: result.append((HKObjectType.workoutType(), .immediate))
        case .allActivity: result.append((HKQuantityType(.activeEnergyBurned), .hourly))
        case nil: break
        }
        return result
    }

    private static func observe(_ type: HKSampleType) -> HKObserverQuery {
        let identifier = type.identifier
        // `@Sendable` keeps the handler off the main actor: HealthKit calls it
        // on a queue of its own.
        return HKObserverQuery(sampleType: type, predicate: nil) { @Sendable _, completion, error in
            let done = UncheckedSendable(completion)
            Task { @MainActor in
                await received(identifier, error: error)
                // Tells iOS the data was taken; without it, it stops waking the app.
                done.value()
            }
        }
    }

    private static func received(_ identifier: String, error: (any Error)?) async {
        if let error {
            observers[identifier] = nil
            // A switch restored from a backup, without the permission it needs:
            // the import asks for it when it is switched on again.
            if (error as? HKError)?.code != .errorAuthorizationNotDetermined {
                HealthKitService.reportFailure("HealthKit observer failed", error)
            }
            return
        }
        // Every observer reports once when it starts. With the app on its way to
        // the screen that is nothing new: the activation imports anyway.
        if starting.remove(identifier) != nil, UIApplication.shared.applicationState != .background { return }
        await importNewData()
    }

    /// One run for everything that arrives together, and another one for what
    /// arrives during it.
    private static func importNewData() async {
        needsRun = true
        if run == nil {
            run = Task {
                while needsRun {
                    needsRun = false
                    await onNewData?()
                }
                run = nil
            }
        }
        await run?.value
    }

    private static func setDelivery(of type: HKSampleType, frequency: HKUpdateFrequency?) {
        Task {
            do {
                if let frequency {
                    try await store.enableBackgroundDelivery(for: type, frequency: frequency)
                } else {
                    try await store.disableBackgroundDelivery(for: type)
                }
            } catch {
                HealthKitService.reportFailure("HealthKit background delivery could not be changed", error)
            }
        }
    }

    /// HealthKit's completion closure is not marked `Sendable`. It is only ever
    /// called once, from the main actor.
    private struct UncheckedSendable<Value>: @unchecked Sendable {
        let value: Value
        init(_ value: Value) {
            self.value = value
        }
    }
}
