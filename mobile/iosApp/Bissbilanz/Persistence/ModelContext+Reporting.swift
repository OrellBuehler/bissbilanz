import Foundation
import SwiftData

extension ModelContext {
    @discardableResult
    func saveReportingFailure(_ operation: String) -> Bool {
        do {
            try save()
            return true
        } catch {
            ErrorReporter.capture(error, context: ["operation": operation, "reason": ErrorReporter.reason(for: error)])
            return false
        }
    }
}
