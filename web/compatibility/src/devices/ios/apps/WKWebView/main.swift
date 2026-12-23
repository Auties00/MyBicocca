// The in-app browser test app: one WKWebView over the whole window, as apps that show the web in a
// view of their own have it. It opens the page given as `-url <address>` at launch, or
// `ci-wkwebview://open?url=<address>` afterwards. Built by apps/build.sh, driven through Appium's web
// context (the view is inspectable).
import UIKit
import WebKit

/**
 * A line in `Library/Caches/ci.log` of the app's data container: what the suite keeps when the page
 * never shows (the simulator's own log cannot render an ad hoc app's messages).
 */
func say(_ message: String) {
	let line = "\(Date()) \(message)\n"
	guard let caches = FileManager.default.urls(for: .cachesDirectory, in: .userDomainMask).first else { return }
	let file = caches.appendingPathComponent("ci.log")
	if let handle = try? FileHandle(forWritingTo: file) {
		handle.seekToEndOfFile()
		handle.write(Data(line.utf8))
		handle.closeFile()
	} else {
		try? Data(line.utf8).write(to: file)
	}
}

final class WebViewController: UIViewController, WKUIDelegate, WKNavigationDelegate {
	let web: WKWebView = {
		let configuration = WKWebViewConfiguration()
		configuration.allowsInlineMediaPlayback = true
		configuration.mediaTypesRequiringUserActionForPlayback = []
		let view = WKWebView(frame: .zero, configuration: configuration)
		view.allowsBackForwardNavigationGestures = true
		if #available(iOS 16.4, *) {
			view.isInspectable = true
			say("web view made, inspectable \(view.isInspectable)")
		} else {
			say("web view made, inspectable through get-task-allow")
		}
		return view
	}()

	override func loadView() {
		web.uiDelegate = self
		web.navigationDelegate = self
		view = web
	}

	func open(_ url: URL) {
		say("opening \(url.absoluteString)")
		web.load(URLRequest(url: url))
	}

	func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
		if #available(iOS 16.4, *) {
			say("loaded \(webView.url?.absoluteString ?? "nothing"), inspectable \(webView.isInspectable)")
		} else {
			say("loaded \(webView.url?.absoluteString ?? "nothing")")
		}
	}

	func webView(_ webView: WKWebView, didFail navigation: WKNavigation!, withError error: Error) {
		say("failed \(webView.url?.absoluteString ?? "nothing"): \(error)")
	}

	func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error) {
		say("failed to start \(webView.url?.absoluteString ?? "nothing"): \(error)")
	}

	func webViewWebContentProcessDidTerminate(_ webView: WKWebView) {
		say("web content process ended")
	}

	// A link to a new window opens in this one: the app has a single view.
	func webView(_ webView: WKWebView, createWebViewWith configuration: WKWebViewConfiguration, for action: WKNavigationAction, windowFeatures: WKWindowFeatures) -> WKWebView? {
		if let url = action.request.url { webView.load(URLRequest(url: url)) }
		return nil
	}

	// The page's own alert, confirm and prompt, as UIKit alerts.
	func webView(_ webView: WKWebView, runJavaScriptAlertPanelWithMessage message: String, initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping () -> Void) {
		let alert = UIAlertController(title: nil, message: message, preferredStyle: .alert)
		alert.addAction(UIAlertAction(title: "OK", style: .default) { _ in completionHandler() })
		present(alert, animated: true)
	}

	func webView(_ webView: WKWebView, runJavaScriptConfirmPanelWithMessage message: String, initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping (Bool) -> Void) {
		let alert = UIAlertController(title: nil, message: message, preferredStyle: .alert)
		alert.addAction(UIAlertAction(title: "Cancel", style: .cancel) { _ in completionHandler(false) })
		alert.addAction(UIAlertAction(title: "OK", style: .default) { _ in completionHandler(true) })
		present(alert, animated: true)
	}

	func webView(_ webView: WKWebView, runJavaScriptTextInputPanelWithPrompt prompt: String, defaultText: String?, initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping (String?) -> Void) {
		let alert = UIAlertController(title: nil, message: prompt, preferredStyle: .alert)
		alert.addTextField { $0.text = defaultText }
		alert.addAction(UIAlertAction(title: "Cancel", style: .cancel) { _ in completionHandler(nil) })
		alert.addAction(UIAlertAction(title: "OK", style: .default) { _ in completionHandler(alert.textFields?.first?.text) })
		present(alert, animated: true)
	}
}

/** The address in `<scheme>://open?url=<address>`. */
func address(in url: URL) -> URL? {
	guard let query = URLComponents(url: url, resolvingAgainstBaseURL: false)?.queryItems?.first(where: { $0.name == "url" })?.value else { return nil }
	return URL(string: query)
}

@objc(SceneDelegate)
final class SceneDelegate: UIResponder, UIWindowSceneDelegate {
	var window: UIWindow?
	let controller = WebViewController()

	func scene(_ scene: UIScene, willConnectTo session: UISceneSession, options: UIScene.ConnectionOptions) {
		say("scene connecting, arguments \(CommandLine.arguments)")
		guard let scene = scene as? UIWindowScene else { return }
		let window = UIWindow(windowScene: scene)
		window.rootViewController = controller
		window.makeKeyAndVisible()
		self.window = window
		if let url = options.urlContexts.first.flatMap({ address(in: $0.url) }) {
			controller.open(url)
		} else if let given = UserDefaults.standard.string(forKey: "url"), let url = URL(string: given) {
			controller.open(url)
		} else {
			say("started with no page to open (arguments \(CommandLine.arguments))")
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
