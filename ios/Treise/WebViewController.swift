import SafariServices
import UIKit
import WebKit

/// Hosts the Treise web app. The page's data (workouts, settings) lives in the web view's persistent
/// store on this iPhone. `HealthKitBridge` is registered before the page loads, so the page sees
/// `webkit.messageHandlers.treiseHealth` and treats itself as the iOS app (`isIosApp`).
final class WebViewController: UIViewController {
    /// The web app. Navigation to other hosts (links, the privacy policy's external links) opens in Safari.
    static let appURL: URL = {
        #if DEBUG
        // Debug builds can open a local dev server: `SIMCTL_CHILD_TREISE_URL=http://localhost:5203/ xcrun simctl launch …`.
        if let override = ProcessInfo.processInfo.environment["TREISE_URL"], let url = URL(string: override) {
            return url
        }
        #endif
        return URL(string: "https://treise.vercel.app/")!
    }()
    /// Hosts that stay inside the app: Treise itself and WHOOP's sign-in, which returns to Treise.
    private static let inAppHosts = ["treise.vercel.app", "whoop.com"] + [appURL.host?.lowercased()].compactMap { $0 }

    private var webView: WKWebView!
    private var healthBridge: HealthKitBridge?
    private let offlineView = UIStackView()
    private let backButton = UIButton(configuration: .filled())

    override func loadView() {
        let config = WKWebViewConfiguration()
        config.websiteDataStore = .default()
        config.allowsInlineMediaPlayback = true
        // iOS runs the page's service worker (which reopens Treise without a connection) only in a web view
        // limited to the domains in Info.plist's WKAppBoundDomains. A local test page is not one of them.
        let boundDomains = Bundle.main.object(forInfoDictionaryKey: "WKAppBoundDomains") as? [String] ?? []
        config.limitsNavigationsToAppBoundDomains = boundDomains.contains(Self.appURL.host ?? "")
        let controller = WKUserContentController()
        config.userContentController = controller
        // Lets the page tell the iOS app apart from Safari (alongside the treiseHealth handler).
        config.applicationNameForUserAgent = "TreiseiOS/1"

        let webView = WKWebView(frame: .zero, configuration: config)
        webView.navigationDelegate = self
        webView.uiDelegate = self
        webView.allowsBackForwardNavigationGestures = false
        webView.scrollView.contentInsetAdjustmentBehavior = .never
        webView.isOpaque = false
        webView.backgroundColor = UIColor(named: "LaunchBackground")
        webView.scrollView.backgroundColor = webView.backgroundColor
        webView.translatesAutoresizingMaskIntoConstraints = false
        self.webView = webView

        let bridge = HealthKitBridge(webView: webView)
        controller.add(WeakScriptMessageHandler(bridge), name: HealthKitBridge.handlerName)
        healthBridge = bridge

        // The page starts below the status bar, so no screen or sheet draws under the clock; it runs to
        // the bottom edge and pads its own tab bar for the home indicator (env(safe-area-inset-bottom)).
        let container = UIView()
        container.backgroundColor = webView.backgroundColor
        container.addSubview(webView)
        NSLayoutConstraint.activate([
            webView.topAnchor.constraint(equalTo: container.safeAreaLayoutGuide.topAnchor),
            webView.leadingAnchor.constraint(equalTo: container.leadingAnchor),
            webView.trailingAnchor.constraint(equalTo: container.trailingAnchor),
            webView.bottomAnchor.constraint(equalTo: container.bottomAnchor),
        ])
        view = container
    }

    override func viewDidLoad() {
        super.viewDidLoad()
        buildOfflineView()
        buildBackButton()
        NotificationBridge.shared.openPath = { [weak self] path in
            guard let self, let url = URL(string: path, relativeTo: Self.appURL) else { return }
            self.webView.load(URLRequest(url: url))
        }
        // Back online or back in the app after a failed first load: try again by itself.
        NotificationCenter.default.addObserver(self, selector: #selector(retryIfOffline), name: UIApplication.didBecomeActiveNotification, object: nil)
        loadApp()
    }

    private func buildOfflineView() {
        let label = UILabel()
        label.text = "Treise needs a connection the first time it opens."
        label.numberOfLines = 0
        label.textAlignment = .center
        label.textColor = .secondaryLabel
        label.font = .preferredFont(forTextStyle: .body)
        label.adjustsFontForContentSizeCategory = true
        var style = UIButton.Configuration.gray()
        style.title = "Try again"
        style.cornerStyle = .large
        style.buttonSize = .large
        style.baseForegroundColor = .label
        let button = UIButton(configuration: style, primaryAction: UIAction { [weak self] _ in self?.loadApp() })
        offlineView.axis = .vertical
        offlineView.alignment = .center
        offlineView.spacing = 16
        offlineView.addArrangedSubview(label)
        offlineView.addArrangedSubview(button)
        offlineView.isHidden = true
        offlineView.translatesAutoresizingMaskIntoConstraints = false
        view.addSubview(offlineView)
        NSLayoutConstraint.activate([
            offlineView.leadingAnchor.constraint(equalTo: view.layoutMarginsGuide.leadingAnchor),
            offlineView.trailingAnchor.constraint(equalTo: view.layoutMarginsGuide.trailingAnchor),
            offlineView.centerYAnchor.constraint(equalTo: view.centerYAnchor),
        ])
    }

    /// The way back from Whoop's sign-in page, which has none of its own.
    private func buildBackButton() {
        var style = UIButton.Configuration.filled()
        style.title = "Back to Treise"
        style.cornerStyle = .large
        style.buttonSize = .large
        style.baseBackgroundColor = UIColor(named: "LaunchBackground")
        style.baseForegroundColor = .white
        backButton.configuration = style
        backButton.addAction(UIAction { [weak self] _ in self?.loadApp() }, for: .touchUpInside)
        backButton.isHidden = true
        backButton.translatesAutoresizingMaskIntoConstraints = false
        view.addSubview(backButton)
        NSLayoutConstraint.activate([
            backButton.centerXAnchor.constraint(equalTo: view.centerXAnchor),
            backButton.bottomAnchor.constraint(equalTo: view.safeAreaLayoutGuide.bottomAnchor, constant: -16),
        ])
    }

    /// Another site's page expects white behind it; Treise draws its own dark background.
    private func showAsOwnPage(_ own: Bool) {
        webView.isOpaque = !own
        webView.backgroundColor = own ? UIColor(named: "LaunchBackground") : .white
        webView.scrollView.backgroundColor = webView.backgroundColor
        backButton.isHidden = own
    }

    private func loadApp() {
        webView.load(URLRequest(url: Self.appURL))
    }

    @objc private func retryIfOffline() {
        if !offlineView.isHidden { loadApp() }
    }

    override var preferredStatusBarStyle: UIStatusBarStyle { .lightContent }

    private func isInAppHost(_ url: URL) -> Bool {
        guard let host = url.host?.lowercased() else { return false }
        return Self.inAppHosts.contains { host == $0 || host.hasSuffix("." + $0) }
    }

    private func openOutside(_ url: URL) {
        if url.scheme == "http" || url.scheme == "https" {
            present(SFSafariViewController(url: url), animated: true)
        } else {
            UIApplication.shared.open(url)
        }
    }

    /// Shares a downloaded file (the backup export) through the share sheet, so it can go to Files.
    fileprivate func share(fileAt url: URL) {
        let sheet = UIActivityViewController(activityItems: [url], applicationActivities: nil)
        sheet.popoverPresentationController?.sourceView = view
        present(sheet, animated: true)
    }
}

extension WebViewController: WKNavigationDelegate {
    func webView(
        _ webView: WKWebView,
        decidePolicyFor navigationAction: WKNavigationAction,
        decisionHandler: @escaping (WKNavigationActionPolicy) -> Void
    ) {
        if navigationAction.shouldPerformDownload {
            decisionHandler(.download)
            return
        }
        guard let url = navigationAction.request.url else {
            decisionHandler(.cancel)
            return
        }
        if url.scheme == "blob" || url.scheme == "data" || url.scheme == "about" {
            decisionHandler(.allow)
            return
        }
        if navigationAction.targetFrame?.isMainFrame != false, !isInAppHost(url) {
            openOutside(url)
            decisionHandler(.cancel)
            return
        }
        decisionHandler(.allow)
    }

    func webView(
        _ webView: WKWebView,
        decidePolicyFor navigationResponse: WKNavigationResponse,
        decisionHandler: @escaping (WKNavigationResponsePolicy) -> Void
    ) {
        decisionHandler(navigationResponse.canShowMIMEType ? .allow : .download)
    }

    func webView(_ webView: WKWebView, navigationAction: WKNavigationAction, didBecome download: WKDownload) {
        download.delegate = self
    }

    func webView(_ webView: WKWebView, navigationResponse: WKNavigationResponse, didBecome download: WKDownload) {
        download.delegate = self
    }

    func webView(_ webView: WKWebView, didCommit navigation: WKNavigation!) {
        showAsOwnPage(webView.url?.host == Self.appURL.host)
    }

    func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
        offlineView.isHidden = true
        healthBridge?.notifyPageReady()
    }

    func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error) {
        // A load replaced by another (or turned into a download) is not a failure.
        let code = (error as NSError).code
        if code == NSURLErrorCancelled || code == 102 { return }
        // Only over an empty page: a link that fails later leaves the app as it is.
        offlineView.isHidden = webView.url?.host != nil && webView.backForwardList.currentItem != nil
    }

    func webViewWebContentProcessDidTerminate(_ webView: WKWebView) {
        webView.reload()
    }
}

extension WebViewController: WKUIDelegate {
    /// `target="_blank"` links: Treise pages load here, anything else opens in Safari.
    func webView(
        _ webView: WKWebView,
        createWebViewWith configuration: WKWebViewConfiguration,
        for navigationAction: WKNavigationAction,
        windowFeatures: WKWindowFeatures
    ) -> WKWebView? {
        if let url = navigationAction.request.url {
            if isInAppHost(url) {
                webView.load(navigationAction.request)
            } else {
                openOutside(url)
            }
        }
        return nil
    }

    func webView(
        _ webView: WKWebView,
        runJavaScriptAlertPanelWithMessage message: String,
        initiatedByFrame frame: WKFrameInfo,
        completionHandler: @escaping () -> Void
    ) {
        let alert = UIAlertController(title: nil, message: message, preferredStyle: .alert)
        alert.addAction(UIAlertAction(title: "OK", style: .default) { _ in completionHandler() })
        present(alert, animated: true)
    }

    func webView(
        _ webView: WKWebView,
        runJavaScriptConfirmPanelWithMessage message: String,
        initiatedByFrame frame: WKFrameInfo,
        completionHandler: @escaping (Bool) -> Void
    ) {
        let alert = UIAlertController(title: nil, message: message, preferredStyle: .alert)
        alert.addAction(UIAlertAction(title: "Cancel", style: .cancel) { _ in completionHandler(false) })
        alert.addAction(UIAlertAction(title: "OK", style: .default) { _ in completionHandler(true) })
        present(alert, animated: true)
    }
}

extension WebViewController: WKDownloadDelegate {
    func download(
        _ download: WKDownload,
        decideDestinationUsing response: URLResponse,
        suggestedFilename: String,
        completionHandler: @escaping (URL?) -> Void
    ) {
        let folder = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString, isDirectory: true)
        try? FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
        let destination = folder.appendingPathComponent(suggestedFilename.isEmpty ? "treise-backup.json" : suggestedFilename)
        pendingDownloads[ObjectIdentifier(download)] = destination
        completionHandler(destination)
    }

    func downloadDidFinish(_ download: WKDownload) {
        guard let url = pendingDownloads.removeValue(forKey: ObjectIdentifier(download)) else { return }
        share(fileAt: url)
    }

    func download(_ download: WKDownload, didFailWithError error: Error, resumeData: Data?) {
        pendingDownloads.removeValue(forKey: ObjectIdentifier(download))
    }
}

/// Where each download is being saved, until it finishes.
private var pendingDownloads: [ObjectIdentifier: URL] = [:]

/// `WKUserContentController` keeps its handlers alive; this keeps the bridge from holding the web view in a cycle.
final class WeakScriptMessageHandler: NSObject, WKScriptMessageHandler {
    private weak var target: WKScriptMessageHandler?

    init(_ target: WKScriptMessageHandler) {
        self.target = target
    }

    func userContentController(_ userContentController: WKUserContentController, didReceive message: WKScriptMessage) {
        target?.userContentController(userContentController, didReceive: message)
    }
}
