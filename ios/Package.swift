// swift-tools-version: 5.9
import PackageDescription

let package = Package(
    name: "NoahGeometry",
    targets: [
        .target(name: "NoahGeometry", path: "Geometry"),
        .testTarget(name: "GeometryTests", dependencies: ["NoahGeometry"], path: "Tests")
    ]
)
