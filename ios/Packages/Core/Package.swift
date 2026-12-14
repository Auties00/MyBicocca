// swift-tools-version:5.9
import PackageDescription

/// Shared foundational modules consumed by both the Consumer and Admin iOS apps.
let package = Package(
    name: "MyBicoccaCore",
    platforms: [.iOS(.v15), .macOS(.v12)],
    products: [
        .library(name: "CoreCommon", targets: ["CoreCommon"]),
        .library(name: "CoreDomain", targets: ["CoreDomain"]),
        .library(name: "CoreData", targets: ["CoreData"]),
        .library(name: "CoreUI", targets: ["CoreUI"]),
    ],
    dependencies: [
        .package(path: "../../DataApi"),
    ],
    targets: [
        .target(
            name: "CoreCommon",
            dependencies: [
                .product(name: "Telemetry", package: "DataApi"),
            ]
        ),
        .target(
            name: "CoreDomain",
            dependencies: ["CoreCommon"]
        ),
        .target(
            name: "CoreData",
            dependencies: [
                "CoreCommon",
                "CoreDomain",
                .product(name: "DataApi", package: "DataApi"),
            ]
        ),
        .target(
            name: "CoreUI",
            dependencies: ["CoreCommon", "CoreDomain"]
        ),
    ]
)
