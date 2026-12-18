// swift-tools-version:5.9
import PackageDescription

/// Consumer iOS application shell (students and future professor workflows).
let package = Package(
    name: "MyBicoccaConsumerApp",
    platforms: [.iOS(.v15), .macOS(.v12)],
    products: [
        .library(name: "MyBicoccaConsumerApp", targets: ["MyBicoccaConsumerApp"]),
    ],
    dependencies: [
        .package(path: "../../DataApi"),
        .package(path: "../../Packages/Core"),
        .package(path: "../../Packages/Features"),
    ],
    targets: [
        .target(
            name: "MyBicoccaConsumerApp",
            dependencies: [
                .product(name: "DataApi", package: "DataApi"),
                .product(name: "CoreCommon", package: "Core"),
                .product(name: "CoreDomain", package: "Core"),
                .product(name: "CoreData", package: "Core"),
                .product(name: "CoreUI", package: "Core"),
                .product(name: "FeatureShell", package: "Features"),
            ]
        ),
    ]
)
