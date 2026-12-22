import SwiftUI
import WidgetKit
import ActivityKit

@main
struct ScoreWidget: Widget {
    var body: some WidgetConfiguration {
        ActivityConfiguration(for: MatchActivity.self) { context in
            MatchPanel(state: context.state)
                .activityBackgroundTint(Color(red: 0.04, green: 0.09, blue: 0.16))
                .activitySystemActionForegroundColor(.white)
        } dynamicIsland: { context in
            let s = context.state
            return DynamicIsland {
                DynamicIslandExpandedRegion(.center) { MatchPanel(state: s) }
            } compactLeading: {
                Text("\(s.left)–\(s.right)").monospacedDigit()
            } compactTrailing: {
                // While a conversion is open the island shows its remaining time, not a bare "Kick?".
                if let p = s.current { ConversionTime(state: s, pending: p).frame(width: 44).foregroundStyle(.orange) }
                else { LiveTime(state: s).frame(width: 58) }
            } minimal: {
                if let p = s.current { ConversionTime(state: s, pending: p).minimumScaleFactor(0.5).foregroundStyle(.orange) }
                else { Text("\(s.left)–\(s.right)").minimumScaleFactor(0.6) }
            }
        }
    }
}

/// Match clock. Native time-based rendering: iOS draws the ticking digits, so the app does not update the activity every second.
struct LiveTime: View {
    let state: MatchActivity.ContentState
    var body: some View {
        let origin = state.anchor.addingTimeInterval((state.down ? 1 : -1) * state.display / 1000)
        if state.running {
            Text(origin, style: .timer).monospacedDigit().multilineTextAlignment(.center)
        } else {
            let t = Int(abs(state.display) / 1000)
            Text(String(format: "%02d:%02d", t / 60, t % 60)).monospacedDigit()
        }
    }
}

/// Remaining conversion time. Counts down natively while the match clock runs; frozen (and unchanged) while it is paused.
struct ConversionTime: View {
    let state: MatchActivity.ContentState
    let pending: MatchActivity.Pending
    var body: some View {
        if state.running && pending.end > 0 {
            Text(timerInterval: state.anchor...Date(timeIntervalSince1970: pending.end / 1000), pauseTime: nil, countsDown: true, showsHours: false)
                .monospacedDigit().multilineTextAlignment(.center)
        } else {
            let t = Int((max(0, pending.left) / 1000).rounded(.up))
            Text(String(format: "%02d:%02d", t / 60, t % 60)).monospacedDigit()
        }
    }
}

struct MatchPanel: View {
    let state: MatchActivity.ContentState
    var body: some View {
        let s = state
        VStack(spacing: 6) {
            HStack(alignment: .firstTextBaseline, spacing: 6) {
                Text(s.home).frame(maxWidth: .infinity, alignment: .leading).lineLimit(1).minimumScaleFactor(0.6)
                Text("\(s.left) – \(s.right)").font(.title2.bold()).monospacedDigit().lineLimit(1).fixedSize()
                Text(s.away).frame(maxWidth: .infinity, alignment: .trailing).lineLimit(1).minimumScaleFactor(0.6)
            }.font(.subheadline.bold())
            HStack(spacing: 8) {
                Text(period(s)).lineLimit(1)
                LiveTime(state: s).frame(minWidth: 52)
            }.font(.caption)
            if s.card > 0 {
                HStack(spacing: 6) {
                    Text("YC " + s.cardLabel).lineLimit(1)
                    if s.running { Text(timerInterval: s.anchor...s.anchor.addingTimeInterval(s.card / 1000), pauseTime: nil, countsDown: true, showsHours: false).monospacedDigit() }
                    else { let t = Int((s.card / 1000).rounded(.up)); Text(String(format: "%02d:%02d", t / 60, t % 60)).monospacedDigit() }
                    if s.cards > 1 { Text("+\(s.cards - 1)").foregroundStyle(.secondary) }
                }.font(.caption.bold()).foregroundStyle(.yellow)
            }
            if s.running || s.phase == "paused" {
                if let p = s.current { conversion(s, p) } else {
                    HStack(spacing: 10) {
                        action("+ Try", "Try for " + s.home, "try", "for")
                        action("+ Try", "Try for " + s.away, "try", "against")
                    }.buttonStyle(.borderedProminent).tint(.blue)
                }
            }
        }.foregroundStyle(.white).padding(12)
    }
    func period(_ s: MatchActivity.ContentState) -> String {
        s.running ? (s.half == 1 ? "1st half" : "2nd half") : (s.phase == "halftime" ? "Half time" : "Paused · " + (s.half == 1 ? "1st half" : "2nd half"))
    }
    @ViewBuilder func conversion(_ s: MatchActivity.ContentState, _ p: MatchActivity.Pending) -> some View {
        let team = p.side == "for" ? s.home : s.away
        HStack(spacing: 6) {
            Text(team + " conversion").lineLimit(1).minimumScaleFactor(0.7)
            ConversionTime(state: s, pending: p).foregroundStyle(.orange)
        }.font(.subheadline.bold())
        HStack(spacing: 8) {
            action("Successful", "Successful conversion for " + team, "made", p.id).tint(.green)
            action("Missed", "Missed conversion for " + team, "missed", p.id).tint(.blue)
            action("Later", "Decide later for " + team, "later", p.id).tint(.gray).frame(maxWidth: 76)
        }.buttonStyle(.borderedProminent)
    }
    func action(_ text: String, _ label: String, _ kind: String, _ target: String) -> some View {
        Button(intent: MatchTap(state.id, kind, target)) {
            Text(text).font(.subheadline.bold()).frame(maxWidth: .infinity, minHeight: 32).lineLimit(1).minimumScaleFactor(0.7)
        }.accessibilityLabel(label)
    }
}
