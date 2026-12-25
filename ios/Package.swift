// swift-tools-version: 5.9
import PackageDescription

let package = Package(
    name: "NoahGeometry",
    platforms: [.macOS(.v11), .iOS(.v17)],
    targets: [
        .target(name: "NoahGeometry", path: "Geometry"),
        .testTarget(name: "GeometryTests", dependencies: ["NoahGeometry"], path: "Tests")
    ]
)
