import ActivityKit
import AudioToolbox
import Capacitor
import CoreHaptics
import UIKit
import UserNotifications

class MatchViewController: CAPBridgeViewController {
    override func capacitorDidLoad() {
        super.capacitorDidLoad()
        bridge?.registerPluginInstance(TouchlinePlugin())
    }
}

@objc(TouchlinePlugin)
public class TouchlinePlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "TouchlinePlugin"
    public let jsName = "Touchline"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name:"exchange", returnType:CAPPluginReturnPromise),
        CAPPluginMethod(name:"haptic", returnType:CAPPluginReturnPromise)
    ]
    // One long-lived Core Haptics engine (Capacitor's Haptics.vibrate builds a new engine per call and falls back to a
    // fixed system buzz that ignores the requested duration). Foreground only: iOS never plays Core Haptics from a
    // locked or backgrounded app, and nothing plays if the owner has switched System Haptics off.
    private var engine: CHHapticEngine?
    private func readyEngine() -> CHHapticEngine? {
        guard CHHapticEngine.capabilitiesForHardware().supportsHaptics else { return nil }
        do {
            if engine == nil {
                let e = try CHHapticEngine()
                e.isAutoShutdownEnabled = true
                e.resetHandler = { [weak self] in try? self?.engine?.start() }
                engine = e
            }
            try engine?.start()
            return engine
        } catch { engine = nil; return nil }
    }
    private func pulse(_ at: TimeInterval, _ length: TimeInterval) -> CHHapticEvent {
        CHHapticEvent(eventType:.hapticContinuous, parameters:[
            CHHapticEventParameter(parameterID:.hapticIntensity, value:1.0),
            CHHapticEventParameter(parameterID:.hapticSharpness, value:0.9)], relativeTime:at, duration:length)
    }
    private func events(_ name: String) -> [CHHapticEvent] {
        switch name {
        case "confirm": return [CHHapticEvent(eventType:.hapticTransient, parameters:[
            CHHapticEventParameter(parameterID:.hapticIntensity, value:0.6),
            CHHapticEventParameter(parameterID:.hapticSharpness, value:0.6)], relativeTime:0)]
        case "double": return [pulse(0, 0.16), pulse(0.30, 0.16)]
        case "urgent": return [pulse(0, 0.14), pulse(0.26, 0.14), pulse(0.52, 0.30)]
        case "final", "reminder": return [pulse(0, 0.5)]
        default: return [pulse(0, 0.22)]            // "pulse": strong single pulse
        }
    }
    @objc func haptic(_ call: CAPPluginCall) {
        let name = call.getString("pattern") ?? "pulse"
        DispatchQueue.main.async {
            guard UIApplication.shared.applicationState == .active else { call.resolve(["played": false, "reason": "inactive"]); return }
            if let e = self.readyEngine(), let p = try? CHHapticPattern(events:self.events(name), parameters:[]),
               let player = try? e.makePlayer(with:p), (try? player.start(atTime:CHHapticTimeImmediate)) != nil {
                call.resolve(["played": true, "engine": "coreHaptics"])
            } else {
                AudioServicesPlaySystemSound(kSystemSoundID_Vibrate)     // devices without a haptic engine (iPad, Simulator)
                call.resolve(["played": true, "engine": "systemVibrate"])
            }
        }
    }
    public override func load() {
        NotificationCenter.default.addObserver(self, selector:#selector(actionsReady),
                                               name:Notification.Name("touchline.actions"), object:nil)
    }
    @objc private func actionsReady() {
        bridge?.triggerWindowJSEvent(eventName:"touchlineActions")
    }
    @objc func exchange(_ call: CAPPluginCall) {
        Task { @MainActor in
            guard #available(iOS 17.0, *) else { call.resolve(); return }
            let manager = MatchCoordinator.shared
            if call.getBool("end") == true {
                await manager.finish()
                call.resolve()
                return
            }
            guard let raw = call.getString("state"),
                  let s = try? JSONDecoder().decode(MatchActivity.ContentState.self, from:Data(raw.utf8))
            else { call.reject("Invalid match snapshot"); return }
            let actions = await manager.receive(s)
            call.resolve(["actions": actions])
        }
    }
}

@available(iOS 17.0, *)
@MainActor
final class MatchCoordinator {
    static let shared = MatchCoordinator()
    typealias State = MatchActivity.ContentState
    private let defaults = UserDefaults.standard
    private let key = "touchline.buffer.v1"
    private let alerts = UNUserNotificationCenter.current()
    private let knownOffsets = [10,20,30,40,50,55,60]
    private var alertIDs: [String] { knownOffsets.map { "conversion.\($0)" } }
    private var queue: [[String:Any]] {
        get { defaults.array(forKey:key) as? [[String:Any]] ?? [] }
        set { defaults.set(newValue,forKey:key) }
    }
    func finish() async {
        queue = []
        alerts.removePendingNotificationRequests(withIdentifiers:alertIDs)
        alerts.removeDeliveredNotifications(withIdentifiers:alertIDs)
        for a in Activity<MatchActivity>.activities { await a.end(nil,dismissalPolicy:.immediate) }
    }
    func receive(_ input:State) async -> [[String:Any]] {
        var s = input
        if s.phase == "fulltime" || s.phase == "ready" { await finish(); return [] }
        let ack = Set(s.ack)
        queue = queue.filter { $0["match"] as? String == s.id && !ack.contains($0["id"] as? String ?? "") }
        if !queue.isEmpty { return queue }
        s.ack = []
        reminders(s)
        guard ActivityAuthorizationInfo().areActivitiesEnabled else { return [] }
        for a in Activity<MatchActivity>.activities where a.attributes.id != s.id {
            await a.end(nil,dismissalPolicy:.immediate)
        }
        let content = ActivityContent(state:s, staleDate:Date().addingTimeInterval(10800))
        if let a = Activity<MatchActivity>.activities.first(where: { $0.attributes.id == s.id }) {
            await a.update(content)
        } else if UIApplication.shared.applicationState == .active {
            do { _ = try Activity.request(attributes:MatchActivity(id:s.id),content:content,pushType:nil) }
            catch { NSLog("Unable to start match Live Activity") }
        }
        return queue
    }
    private var busy = false
    private var lastTry: [String: Double] = [:]
    func tap(_ match:String, _ kind:String, _ target:String) async {
        guard !busy, let a = Activity<MatchActivity>.activities.first(where: {
            $0.attributes.id == match && $0.activityState == .active
        }) else { return }
        busy = true
        defer { busy = false }
        var s = a.content.state
        guard s.running || s.phase == "paused" else { return }
        let now = Date().timeIntervalSince1970 * 1000, id = UUID().uuidString
        let ts = s.clock + (s.running ? max(0, now - s.time) : 0)
        // Expiry is a reminder, not an outcome. A still-displayed result or Later
        // must reach its original try even after the countdown reaches zero.
        var side = target
        if kind == "try" {
            let running = s.running
            s.pending.removeAll { running ? ($0.end > 0 && $0.end <= now) : $0.left <= 0 }
            guard side == "for" || side == "against", s.current == nil else { return }
            if let last = lastTry[side], now - last < 2000 { return }          // an accidental double tap is one try
            lastTry[side] = now
            if side == "for" { s.left += 5 } else { s.right += 5 }
            s.pending.append(.init(id:id, side:side, time:now, left:60000, end:s.running ? now + 60000 : 0))
        } else {
            // Conversions are addressed to ONE try by id. A tap whose try is no longer open does nothing.
            guard ["made","missed","later"].contains(kind), let i = s.pending.firstIndex(where: { $0.id == target }) else { return }
            let p = s.pending.remove(at: i)
            side = p.side
            if kind == "made" { if side == "for" { s.left += 2 } else { s.right += 2 } }
        }
        queue.append(["id":id,"match":match,"time":now,"ts":ts,"kind":kind,"side":side,"target":target])
        reminders(s)
        await a.update(ActivityContent(state:s,staleDate:Date().addingTimeInterval(10800)))
        NotificationCenter.default.post(name:Notification.Name("touchline.actions"), object:nil)
    }
    /// Locked-phone reminders for the newest open conversion. They are ordinary local notifications: iOS decides sound and
    /// vibration (Silent mode, Focus and notification settings all apply) and nothing is promised while the phone is locked.
    /// Scheduled only while the match clock runs (the window is playing time) and at most one set exists at a time, so a
    /// resolved or paused conversion leaves nothing behind. In the foreground iOS shows no banner, so the in-app haptics are not doubled.
    private func reminders(_ s:State) {
        alerts.removePendingNotificationRequests(withIdentifiers:alertIDs)
        alerts.removeDeliveredNotifications(withIdentifiers:alertIDs)
        guard s.alerts, s.running, let p = s.current, p.end > 0 else { return }
        let team = p.side == "for" ? s.home : s.away
        for offset in s.reminders where knownOffsets.contains(offset) {
            let delay = p.end / 1000 - Double(60 - offset) - Date().timeIntervalSince1970
            guard delay >= 1 else { continue }
            let content = UNMutableNotificationContent()
            content.title = offset >= 60 ? "Conversion time elapsed" : "Conversion · \(60 - offset)s left"
            content.body = "Record the kick for " + team
            content.sound = .default
            content.threadIdentifier = "conversion"
            let trigger = UNTimeIntervalNotificationTrigger(timeInterval:delay,repeats:false)
            alerts.add(UNNotificationRequest(identifier:"conversion.\(offset)",content:content,trigger:trigger),withCompletionHandler:nil)
        }
    }
}
