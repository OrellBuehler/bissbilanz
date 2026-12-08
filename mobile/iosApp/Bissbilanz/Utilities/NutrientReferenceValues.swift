import Foundation
import shared

struct NutrientReferenceField: Identifiable, Equatable, Sendable {
    let key: String
    let unit: String
    let fallback: Double
    let per1000Kcal: Double?
    let max: Double

    var id: String { key }
}

struct NutrientReferenceBasis: Equatable, Sendable {
    var set: NutrientReferenceSet = .us
    var sources: [String: NutrientReferenceSet] = [:]
    var sex: String?

    init() {}

    init(set: String?, custom: [String: Double]?, sex: String?) {
        self.set = NutrientReferenceSet(stored: set)
        sources = NutrientReferenceValues.sources(set: set, custom: custom)
        self.sex = sex
    }

    func source(of key: String) -> NutrientReferenceSet {
        sources[key] ?? .us
    }
}

enum NutrientReferenceValues {
    static var total: Int {
        GeneratedAnalyticsConstantsKt.RDA_VALUES.count
    }

    static func display(_ value: Double) -> String {
        MacroFormat.editable((value * 1_000_000).rounded() / 1_000_000)
    }

    static func table(set: String?, custom: [String: Double]?) -> [RdaEntry] {
        NutrientReferenceSetsKt.nutrientReferenceTable(set: set, custom: boxed(custom))
    }

    static func boxed(_ custom: [String: Double]?) -> [String: KotlinDouble]? {
        custom?.mapValues { KotlinDouble(double: $0) }
    }

    static func sources(set: String?, custom: [String: Double]?) -> [String: NutrientReferenceSet] {
        var sources: [String: NutrientReferenceSet] = [:]
        for entry in table(set: set, custom: custom) {
            sources[entry.nutrientKey] = NutrientReferenceSet(stored: entry.source)
        }
        return sources
    }

    static func sodiumCeilingMg(set: String?, custom: [String: Double]?) -> Double {
        NutrientReferenceSetsKt.sodiumCeilingMg(set: set, custom: boxed(custom))
    }

    static func usableValue(_ key: String, _ value: Double) -> Double? {
        NutrientReferenceSetsKt.customReferenceValue(nutrientKey: key, value: KotlinDouble(double: value))?.doubleValue
    }

    static func usable(_ custom: [String: Double]?) -> [String: Double] {
        var usable: [String: Double] = [:]
        for (key, value) in custom ?? [:] {
            if let value = usableValue(key, value) {
                usable[key] = value
            }
        }
        return usable
    }

    static func referenceValues(set: NutrientReferenceSet, sex: String?) -> [String: Double] {
        unboxed(NutrientReferenceSetsKt.referenceValues(set: set.rawValue, sex: sex))
    }

    static func fields(sex: String?) -> [NutrientReferenceField] {
        GeneratedAnalyticsConstantsKt.RDA_VALUES.map { us in
            NutrientReferenceField(
                key: us.nutrientKey,
                unit: us.unit,
                fallback: NutrientReferenceSetsKt.referenceValueFor(entry: us, sex: sex),
                per1000Kcal: us.per1000Kcal?.doubleValue,
                max: NutrientReferenceSetsKt.customReferenceMax(nutrientKey: us.nutrientKey)?.doubleValue ?? 0
            )
        }
    }

    static var keys: Set<String> {
        Set(GeneratedAnalyticsConstantsKt.RDA_VALUES.map(\.nutrientKey))
    }

    static func payload(
        _ values: [String: Double],
        sex: String?,
        unknown: [String: Double] = [:]
    ) -> [String: Double]? {
        var payload = unknown
        for field in fields(sex: sex) {
            guard let value = values[field.key], value != field.fallback else { continue }
            payload[field.key] = value
        }
        return payload.isEmpty ? nil : payload
    }

    private static func unboxed(_ map: [String: KotlinDouble]) -> [String: Double] {
        var values: [String: Double] = [:]
        for (key, value) in map as NSDictionary {
            guard let key = key as? String, let value = value as? NSNumber else { continue }
            values[key] = value.doubleValue
        }
        return values
    }
}

struct NutrientReferenceDraft: Equatable {
    var texts: [String: String]
    var unknown: [String: Double]

    init(texts: [String: String] = [:], unknown: [String: Double] = [:]) {
        self.texts = texts
        self.unknown = unknown
    }

    init(saved: [String: Double]?) {
        texts = NutrientReferenceValues.usable(saved).mapValues { MacroFormat.editable($0) }
        let known = NutrientReferenceValues.keys
        unknown = (saved ?? [:]).filter { !known.contains($0.key) }
    }

    mutating func copy(from set: NutrientReferenceSet, sex: String?) {
        texts = NutrientReferenceValues.referenceValues(set: set, sex: sex).mapValues { MacroFormat.editable($0) }
    }

    mutating func clear() {
        texts = [:]
        unknown = [:]
    }

    func text(_ key: String) -> String {
        texts[key] ?? ""
    }

    var values: [String: Double] {
        texts.compactMapValues { FormNumber.parse($0).number }
    }

    func invalidField(in fields: [NutrientReferenceField]) -> NutrientReferenceField? {
        fields.first { field in
            switch FormNumber.parse(text(field.key)) {
            case .blank: false
            case .invalid: true
            case let .value(value): NutrientReferenceValues.usableValue(field.key, value) == nil
            }
        }
    }

    func payload(sex: String?) -> [String: Double]? {
        NutrientReferenceValues.payload(values, sex: sex, unknown: unknown)
    }

    func following(saved: [String: Double]?, untouched: NutrientReferenceDraft) -> NutrientReferenceDraft? {
        self == untouched ? NutrientReferenceDraft(saved: saved) : nil
    }
}
