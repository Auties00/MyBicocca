#if canImport(SwiftUI)
import SwiftUI
import CoreUI
import Telemetry

public struct AdminSection: Identifiable, Sendable {
    public let id: String
    public let title: String
    public let subtitle: String

    public init(id: String, title: String, subtitle: String) {
        self.id = id
        self.title = title
        self.subtitle = subtitle
    }
}

public struct AdminRootView: View {
    private let sections: [AdminSection] = [
        AdminSection(
            id: "telemetry",
            title: "Telemetry & Metrics",
            subtitle: "Journey timings, active client versions, and error rates from the relay."
        ),
        AdminSection(
            id: "announcements",
            title: "Announcements & Remote Config",
            subtitle: "Targeted banners, maintenance notices, and feature flags."
        ),
        AdminSection(
            id: "health",
            title: "Service Health",
            subtitle: "Status of ESSE3, Moodle, EasyStaff, Affluences, and Mensa integrations."
        ),
    ]

    public init() {}

    public var body: some View {
        NavigationView {
            List(sections) { section in
                VStack(alignment: .leading, spacing: 4) {
                    Text(section.title)
                        .font(.headline)
                    Text(section.subtitle)
                        .font(.subheadline)
                        .foregroundColor(.secondary)
                }
                .padding(.vertical, 4)
            }
            .navigationTitle("MyBicocca Admin")
        }
        .accentColor(BicoccaTheme.accentColor)
    }
}
#endif
