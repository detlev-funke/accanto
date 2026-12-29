// swift-tools-version:5.10
// The connection logic on its own, so that its tests run without an Xcode project and without an iPhone. The app compiles the same files directly.
import PackageDescription

let package = Package(
  name: "AccantoLink",
  platforms: [.iOS(.v16), .macOS(.v13)],
  targets: [.target(name: "AccantoLink"), .testTarget(name: "AccantoLinkTests", dependencies: ["AccantoLink"])]
)
