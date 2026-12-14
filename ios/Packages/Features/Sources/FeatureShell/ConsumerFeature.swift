import CoreCommon
import CoreDomain

/// Top-level feature catalog for the Consumer app (students and future professor workflows).
public enum ConsumerFeature: String, CaseIterable, Sendable {
    case auth
    case calendar
    case career
    case elearning
    case library
    case map
    case mensa
    case attendance
    case profile
    case search
    case settings
    case onboarding
}
