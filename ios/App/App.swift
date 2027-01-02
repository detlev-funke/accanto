import UIKit

@main final class App: UIResponder, UIApplicationDelegate {
  func application(_ app: UIApplication, didFinishLaunchingWithOptions options: [UIApplication.LaunchOptionsKey: Any]?) -> Bool {
    Notes.begin() // must be in place before launch finishes: otherwise a tap on a notification would be lost
    #if DEBUG
    Probe.begin()
    #endif
    return true
  }
}

/// The window; the only one listed in Info.plist.
final class Scene: UIResponder, UIWindowSceneDelegate {
  var window: UIWindow?
  func scene(_ scene: UIScene, willConnectTo session: UISceneSession, options: UIScene.ConnectionOptions) {
    guard let scene = scene as? UIWindowScene else { return }
    let w = UIWindow(windowScene: scene)
    w.rootViewController = Page()
    w.overrideUserInterfaceStyle = Look.current.style // before the first frame
    w.makeKeyAndVisible()
    window = w
  }
  func sceneWillEnterForeground(_ scene: UIScene) { Shell.shared.visible(true); Unlock.show() }
  func sceneDidEnterBackground(_ scene: UIScene) { Shell.shared.visible(false); Unlock.hide(window) }
}

/// Light or dark: like the iPhone or as chosen in Accanto (src/ui/look.js)
@MainActor enum Look: String {
  case auto, light, dark
  private static let key = "ansicht"
  static var current: Look {
    get { UserDefaults.standard.string(forKey: key).flatMap(Look.init) ?? .auto }
    set {
      if newValue == current { return }
      UserDefaults.standard.set(newValue.rawValue, forKey: key)
      for case let s as UIWindowScene in UIApplication.shared.connectedScenes { s.windows.forEach { $0.overrideUserInterfaceStyle = newValue.style } }
    }
  }
  var style: UIUserInterfaceStyle { switch self { case .auto: .unspecified; case .light: .light; case .dark: .dark } }
}

final class Page: UIViewController {
  override func viewDidLoad() {
    super.viewDidLoad()
    view.backgroundColor = UIColor(named: "Paper")
    let web = Shell.shared.web!
    web.frame = view.bounds
    web.autoresizingMask = [.flexibleWidth, .flexibleHeight]
    view.addSubview(web)
    Shell.shared.window = self
  }
  override func viewDidLayoutSubviews() {
    super.viewDidLayoutSubviews()
    if let o = view.window?.windowScene?.interfaceOrientation { Shell.shared.place.turned(o) }
  }
}
