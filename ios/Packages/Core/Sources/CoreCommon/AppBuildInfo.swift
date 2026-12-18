import Foundation

/// Runtime build metadata supplied by the active app shell (`Apps/Consumer` or `Apps/Admin`).
public struct AppBuildInfo: Sendable {
    public let bundleIdentifier: String
    public let versionName: String
    public let buildNumber: String
    public let isDebug: Bool

    public init(
        bundleIdentifier: String,
        versionName: String,
        buildNumber: String,
        isDebug: Bool
    ) {
        self.bundleIdentifier = bundleIdentifier
        self.versionName = versionName
        self.buildNumber = buildNumber
        self.isDebug = isDebug
    }
}
