import Foundation
import ActivityKit
import AppIntents

@available(iOS 17.0, *)
struct MatchActivity: ActivityAttributes {
    let id: String
    /// A conversion still inside its 60 seconds of PLAYING time. `end` is the wall-clock deadline while the match clock is
    /// running (0 when paused); `left` is the time remaining when the snapshot was taken. Both come from the app's engine,
    /// so the Lock Screen countdown and the in-app countdown can never disagree.
    struct Pending: Codable, Hashable {
        var id, side: String
        var time, left, end: Double
    }
    struct ContentState: Codable, Hashable {
        var id, home, away, phase, cardLabel: String
        var left, right, half, cards: Int
        var time, clock, display, card: Double
        var down, alerts: Bool
        var pending: [Pending]
        var reminders: [Int]
        var ack: [String]
        /// The newest conversion that is still open (older ones never block a new score).
        var current: Pending? { pending.max(by: { $0.time < $1.time }) }
        var running: Bool { phase == "running" }
        var anchor: Date { Date(timeIntervalSince1970: time / 1000) }
    }
}

// LiveActivityIntent executes in the containing app process, including when
// the web view is suspended. Never put player names or account data here.
@available(iOS 17.0, *)
struct MatchTap: LiveActivityIntent {
    static var title: LocalizedStringResource = "Record match score"
    static var openAppWhenRun = false
    static var isDiscoverable = false
    @Parameter(title: "Match") var match: String
    @Parameter(title: "Action") var kind: String
    @Parameter(title: "Team or try") var target: String
    init() {}
    init(_ match: String, _ kind: String, _ target: String) {
        self.match = match
        self.kind = kind
        self.target = target
    }
    @MainActor func perform() async throws -> some IntentResult {
        #if !WIDGET
        await MatchCoordinator.shared.tap(match, kind, target)
        #endif
        return .result()
    }
}
