// swift-tools-version:5.10
// Die Verbindungslogik für sich, damit ihre Tests ohne Xcode-Projekt und ohne iPhone laufen. Die App übersetzt dieselben Dateien direkt mit.
import PackageDescription

let package = Package(
  name: "AccantoLink",
  platforms: [.iOS(.v16), .macOS(.v13)],
  targets: [.target(name: "AccantoLink"), .testTarget(name: "AccantoLinkTests", dependencies: ["AccantoLink"])]
)
