import ActivityKit
import Capacitor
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
    public let pluginMethods: [CAPPluginMethod] = [CAPPluginMethod(name:"exchange", returnType:CAPPluginReturnPromise)]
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
    private let offsets = [10,20,30,40,50,60]
    private var alertIDs: [String] { offsets.map { "conversion.\($0)" } }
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
        var side = target
        if kind == "try" {
            guard s.pending.isEmpty, side == "for" || side == "against" else { return }
            if side == "for" { s.left += 5; s.scorers += 1 } else { s.right += 5 }
            s.pending.append(.init(id:id,side:side,time:now))
        } else {
            guard kind == "made" || kind == "missed", let p = s.pending.first, p.id == target else { return }
            side = p.side
            s.pending.removeFirst()
            if kind == "made" { if side == "for" { s.left += 2 } else { s.right += 2 } }
        }
        queue.append(["id":id,"match":match,"time":now,"ts":ts,"kind":kind,"side":side,"target":target])
        reminders(s)
        await a.update(ActivityContent(state:s,staleDate:Date().addingTimeInterval(10800)))
        NotificationCenter.default.post(name:Notification.Name("touchline.actions"), object:nil)
    }
    private func reminders(_ s:State) {
        alerts.removePendingNotificationRequests(withIdentifiers:alertIDs)
        alerts.removeDeliveredNotifications(withIdentifiers:alertIDs)
        guard s.alerts, let p = s.pending.max(by: { $0.time < $1.time }) else { return }
        for (index,offset) in offsets.enumerated() {
            let delay = p.time/1000 + Double(offset) - Date().timeIntervalSince1970
            guard delay >= 1 else { continue }
            let content = UNMutableNotificationContent()
            content.title = "Conversion outstanding"
            content.body = "Record the kick for " + (p.side == "for" ? s.home : s.away)
            content.sound = .default
            let trigger = UNTimeIntervalNotificationTrigger(timeInterval:delay,repeats:false)
            alerts.add(UNNotificationRequest(identifier:alertIDs[index],content:content,trigger:trigger),withCompletionHandler:nil)
        }
    }
}
