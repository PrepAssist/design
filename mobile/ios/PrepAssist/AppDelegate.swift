import UIKit
#if canImport(FirebaseCore)
import FirebaseCore
#endif

@main
class AppDelegate: UIResponder, UIApplicationDelegate {
  var window: UIWindow?

  func application(
    _ application: UIApplication,
    didFinishLaunchingWithOptions launchOptions: [UIApplication.LaunchOptionsKey: Any]? = nil
  ) -> Bool {
    #if canImport(FirebaseCore)
    if Bundle.main.path(forResource: "GoogleService-Info", ofType: "plist") != nil && FirebaseApp.app() == nil {
      FirebaseApp.configure()
    }
    #endif

    SingularBridge.startSession(launchOptions: launchOptions)

    if let launchUrl = launchOptions?[.url] as? URL {
      ShareIntentModule.handleIncomingURL(launchUrl)
    }

    return true
  }
}
