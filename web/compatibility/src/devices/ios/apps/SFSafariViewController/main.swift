// The in-app browser test app for SFSafariViewController, the sheet apps open links in: Safari's own
// view, bars included, run by Safari's view service. It shows the page given as `-url <address>` at
// launch, or `ci-sfsafariviewcontroller://open?url=<address>` afterwards. Built by apps/build.sh.
import SafariServices
import UIKit

final class HostController: UIViewController, SFSafariViewControllerDelegate {
	private var pending: URL?

	override func viewDidLoad() {
		super.viewDidLoad()
		view.backgroundColor = .systemBackground
	}

	override func viewDidAppear(_ animated: Bool) {
		super.viewDidAppear(animated)
		if let url = pending {
			pending = nil
			show(url)
		}
	}

	/** Shows the page in a new SFSafariViewController, closing the one before. */
	func open(_ url: URL) {
		guard viewIfLoaded?.window != nil else {
			pending = url
			return
		}
		if let shown = presentedViewController {
			shown.dismiss(animated: false) { self.show(url) }
		} else {
			show(url)
		}
	}

	private func show(_ url: URL) {
		let configuration = SFSafariViewController.Configuration()
		configuration.entersReaderIfAvailable = false
		configuration.barCollapsingEnabled = true
		let safari = SFSafariViewController(url: url, configuration: configuration)
		safari.delegate = self
		safari.dismissButtonStyle = .close
		safari.modalPresentationStyle = .fullScreen
		present(safari, animated: false)
	}
}

func address(in url: URL) -> URL? {
	guard let query = URLComponents(url: url, resolvingAgainstBaseURL: false)?.queryItems?.first(where: { $0.name == "url" })?.value else { return nil }
	return URL(string: query)
}

@objc(SceneDelegate)
final class SceneDelegate: UIResponder, UIWindowSceneDelegate {
	var window: UIWindow?
	let controller = HostController()

	func scene(_ scene: UIScene, willConnectTo session: UISceneSession, options: UIScene.ConnectionOptions) {
		guard let scene = scene as? UIWindowScene else { return }
		let window = UIWindow(windowScene: scene)
		window.rootViewController = controller
		window.makeKeyAndVisible()
		self.window = window
		if let url = options.urlContexts.first.flatMap({ address(in: $0.url) }) {
			controller.open(url)
		} else if let given = UserDefaults.standard.string(forKey: "url"), let url = URL(string: given) {
			controller.open(url)
		}
	}

	func scene(_ scene: UIScene, openURLContexts contexts: Set<UIOpenURLContext>) {
		if let url = contexts.first.flatMap({ address(in: $0.url) }) { controller.open(url) }
	}
}

@objc(AppDelegate)
final class AppDelegate: UIResponder, UIApplicationDelegate {
	func application(_ application: UIApplication, configurationForConnecting session: UISceneSession, options: UIScene.ConnectionOptions) -> UISceneConfiguration {
		let configuration = UISceneConfiguration(name: "Default", sessionRole: session.role)
		configuration.delegateClass = SceneDelegate.self
		return configuration
	}
}

UIApplicationMain(CommandLine.argc, CommandLine.unsafeArgv, nil, NSStringFromClass(AppDelegate.self))
