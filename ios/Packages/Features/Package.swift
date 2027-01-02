// swift-tools-version:5.9
import PackageDescription

/// Feature modules for the Consumer iOS application (mirroring Android `:feature:*`).
let package = Package(
    name: "MyBicoccaFeatures",
    platforms: [.iOS(.v15), .macOS(.v12)],
    products: [
        .library(name: "FeatureShell", targets: ["FeatureShell"]),
    ],
    dependencies: [
        .package(path: "../Core"),
        .package(path: "../../DataApi"),
    ],
    targets: [
        .target(
            name: "FeatureShell",
            dependencies: [
                .product(name: "CoreCommon", package: "Core"),
                .product(name: "CoreDomain", package: "Core"),
                .product(name: "CoreUI", package: "Core"),
                .product(name: "DataApi", package: "DataApi"),
            ]
        ),
    ]
)
