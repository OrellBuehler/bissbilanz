import Foundation

/// Tells a server that is down or busy from one that refuses a request.
enum Outage {
    private static let statuses: Set<Int> = [401, 408, 425, 426, 429, 502, 503, 504]

    /// No answer, or one that says the server is down or busy, wants the user
    /// to sign in again or the app to be updated: the same request can go
    /// through later, however long that takes.
    static func isOutage(_ error: Error) -> Bool {
        switch error {
        case is CancellationError, is URLError, is AiTaskRequestInProgress:
            return true
        case let failure as ChatFailure:
            switch failure {
            case let .rejected(rejection): return statuses.contains(rejection.status)
            case let .transport(apiError): return isOutage(apiError)
            }
        case let failure as AiTaskReplyFailure:
            return isOutage(failure)
        case let apiError as APIError:
            if case .networkError = apiError { return true }
            return status(of: apiError).map(statuses.contains) ?? false
        default:
            return false
        }
    }

    private static func isOutage(_ failure: AiTaskReplyFailure) -> Bool {
        switch failure {
        case .network, .unauthorized, .updateRequired, .tooManyRequests, .requestInProgress: true
        case let .failed(status): statuses.contains(status)
        case .taskNotFound, .blocked, .keyReused, .invalid, .rejected: false
        }
    }

    static func status(of error: Error) -> Int? {
        switch error {
        case let apiError as APIError: status(of: apiError)
        case let ChatFailure.rejected(rejection): rejection.status
        case let ChatFailure.transport(apiError): status(of: apiError)
        default: nil
        }
    }

    /// The HTTP status behind an error of the API client, when it has one.
    private static func status(of error: APIError) -> Int? {
        switch error {
        case .unauthorized: 401
        case .notFound: 404
        case .gone: 410
        case .badRequest: 400
        case .conflict: 409
        case .updateRequired: 426
        case let .serverError(code, _): code
        case .networkError, .decodingError: nil
        }
    }

    /// How long the server asked not to try again, when it said.
    static func retryAfter(of error: Error) -> TimeInterval? {
        switch error {
        case let pending as AiTaskRequestInProgress:
            return pending.retryAfter
        case let failure as ChatFailure:
            return failure.rejection?.retryAfter
        case let failure as AiTaskReplyFailure:
            if case let .requestInProgress(delay) = failure { return delay }
            return failure.retryAfter
        default:
            return nil
        }
    }
}
