#if canImport(SwiftUI)
import SwiftUI
import CoreUI
import FeatureShell

public struct ConsumerRootView: View {
    public init() {}

    public var body: some View {
        NavigationView {
            List(ConsumerFeature.allCases, id: \.self) { feature in
                Text(feature.rawValue.capitalized)
            }
            .navigationTitle("MyBicocca")
        }
        .accentColor(BicoccaTheme.accentColor)
    }
}
#endif
