// swift-tools-version:5.9
import PackageDescription

/// Admin iOS application shell (telemetry, metrics, announcements, and service health).
let package = Package(
    name: "MyBicoccaAdminApp",
    platforms: [.iOS(.v15), .macOS(.v12)],
    products: [
        .library(name: "MyBicoccaAdminApp", targets: ["MyBicoccaAdminApp"]),
    ],
    dependencies: [
        .package(path: "../../DataApi"),
        .package(path: "../../Packages/Core"),
    ],
    targets: [
        .target(
            name: "MyBicoccaAdminApp",
            dependencies: [
                .product(name: "Telemetry", package: "DataApi"),
                .product(name: "CoreCommon", package: "Core"),
                .product(name: "CoreDomain", package: "Core"),
                .product(name: "CoreUI", package: "Core"),
            ]
        ),
    ]
)
