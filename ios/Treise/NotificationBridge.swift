import UIKit
import UserNotifications

/// Local notifications and haptics for the web app, on the same channel as `HealthKitBridge`.
///
/// The page decides what is said and when (`src/services/nativeReminders.ts`, `src/services/restAlerts.ts`);
/// this schedules it on the iPhone and shows it. Nothing leaves the phone. Messages, as JSON strings:
///   page -> app  {type:'reminder-status'}                          may the app show notifications?
///   app -> page  {type:'reminder-status', granted, denied}
///   page -> app  {type:'notifications'}                            ask (from a tap); after a no, opens iPhone Settings
///   page -> app  {type:'reminder-set', id, at, title, body, path}  show it at `at` (ms); the same id replaces it
///   page -> app  {type:'reminder-cancel', id}
///   page -> app  {type:'haptic', style}                            light, medium, success or warning
/// With the app open, iOS shows no banner: the page's own timer and messages are on screen.
final class NotificationBridge: NSObject {
    static let shared = NotificationBridge()
    static let messageTypes: Set<String> = ["reminder-status", "notifications", "reminder-set", "reminder-cancel", "haptic"]

    /// Sends a message to the page. Set by `HealthKitBridge`, which owns the channel.
    var post: (([String: Any]) -> Void)?
    /// Opens a page of the app when its notification is selected. Set by `WebViewController`.
    var openPath: ((String) -> Void)? {
        didSet {
            guard let path = pendingPath, let openPath else { return }
            pendingPath = nil
            openPath(path)
        }
    }
    /// Selected before the web view existed (the notification started the app).
    private var pendingPath: String?
    private let center = UNUserNotificationCenter.current()

    func start() {
        center.delegate = self
        // Coming back from iPhone Settings: tell the page what was chosen there.
        NotificationCenter.default.addObserver(self, selector: #selector(sendStatus), name: UIApplication.didBecomeActiveNotification, object: nil)
    }

    func handle(type: String, message: [String: Any]) {
        switch type {
        case "reminder-status":
            sendStatus()
        case "notifications":
            askPermission()
        case "reminder-set":
            schedule(message)
        case "reminder-cancel":
            guard let id = message["id"] as? String else { return }
            center.removePendingNotificationRequests(withIdentifiers: [id])
            center.removeDeliveredNotifications(withIdentifiers: [id])
        case "haptic":
            playHaptic(message["style"] as? String)
        default:
            break
        }
    }

    @objc func sendStatus() {
        center.getNotificationSettings { [weak self] settings in
            self?.post?([
                "type": "reminder-status",
                "granted": settings.authorizationStatus == .authorized || settings.authorizationStatus == .provisional,
                "denied": settings.authorizationStatus == .denied
            ])
        }
    }

    private func askPermission() {
        center.getNotificationSettings { [weak self] settings in
            guard let self else { return }
            if settings.authorizationStatus == .denied {
                // iOS asks only once; after a no, the switch is in Settings. `sendStatus` runs on return.
                DispatchQueue.main.async {
                    if let url = URL(string: UIApplication.openNotificationSettingsURLString) { UIApplication.shared.open(url) }
                }
                return
            }
            self.center.requestAuthorization(options: [.alert, .sound]) { _, _ in self.sendStatus() }
        }
    }

    private func schedule(_ message: [String: Any]) {
        guard let id = message["id"] as? String,
              let at = (message["at"] as? NSNumber)?.doubleValue,
              let title = message["title"] as? String else { return }
        let seconds = at / 1000 - Date().timeIntervalSince1970
        guard seconds > 0 else { return }
        let content = UNMutableNotificationContent()
        content.title = title
        content.body = (message["body"] as? String) ?? ""
        content.sound = .default
        if let path = message["path"] as? String { content.userInfo = ["path": path] }
        let trigger = UNTimeIntervalNotificationTrigger(timeInterval: seconds, repeats: false)
        center.add(UNNotificationRequest(identifier: id, content: content, trigger: trigger))
    }

    private func playHaptic(_ style: String?) {
        DispatchQueue.main.async {
            switch style {
            case "success": UINotificationFeedbackGenerator().notificationOccurred(.success)
            case "warning": UINotificationFeedbackGenerator().notificationOccurred(.warning)
            case "medium": UIImpactFeedbackGenerator(style: .medium).impactOccurred()
            default: UIImpactFeedbackGenerator(style: .light).impactOccurred()
            }
        }
    }
}

extension NotificationBridge: UNUserNotificationCenterDelegate {
    func userNotificationCenter(
        _ center: UNUserNotificationCenter,
        didReceive response: UNNotificationResponse,
        withCompletionHandler completionHandler: @escaping () -> Void
    ) {
        if let path = response.notification.request.content.userInfo["path"] as? String, path.hasPrefix("/") {
            if let openPath { openPath(path) } else { pendingPath = path }
        }
        completionHandler()
    }
}
