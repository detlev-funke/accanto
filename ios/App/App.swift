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
    w.makeKeyAndVisible()
    window = w
  }
  func sceneWillEnterForeground(_ scene: UIScene) { Shell.shared.visible(true) }
  func sceneDidEnterBackground(_ scene: UIScene) { Shell.shared.visible(false) }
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
