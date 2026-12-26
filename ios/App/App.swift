import UIKit

@main final class App: UIResponder, UIApplicationDelegate {
  func application(_ app: UIApplication, didFinishLaunchingWithOptions options: [UIApplication.LaunchOptionsKey: Any]?) -> Bool {
    Notes.begin() // muss stehen, bevor der Start fertig ist: Sonst ginge das Antippen einer Meldung verloren
    #if DEBUG
    Probe.begin()
    #endif
    return true
  }
}

/// Das Fenster; in Info.plist als einziges eingetragen.
final class Scene: UIResponder, UIWindowSceneDelegate {
  var window: UIWindow?
  func scene(_ scene: UIScene, willConnectTo session: UISceneSession, options: UIScene.ConnectionOptions) {
    guard let scene = scene as? UIWindowScene else { return }
    let w = UIWindow(windowScene: scene)
    w.rootViewController = Page()
    w.overrideUserInterfaceStyle = Look.current.style // vor dem ersten Bild
    w.makeKeyAndVisible()
    window = w
  }
  func sceneWillEnterForeground(_ scene: UIScene) { Shell.shared.visible(true) }
  func sceneDidEnterBackground(_ scene: UIScene) { Shell.shared.visible(false) }
}

/// Hell oder dunkel: wie das iPhone oder in Accanto gewählt (src/ui/look.js)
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
