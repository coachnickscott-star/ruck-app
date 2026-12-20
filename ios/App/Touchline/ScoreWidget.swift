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
                if s.pending.isEmpty { LiveTime(state:s).frame(width:58) }
                else { Text("Kick?").foregroundStyle(.orange) }
            } minimal: {
                Text("\(s.left)–\(s.right)").minimumScaleFactor(0.6)
            }
        }
    }
}

struct LiveTime: View {
    let state: MatchActivity.ContentState
    var body: some View {
        let origin = state.anchor.addingTimeInterval((state.down ? 1 : -1) * state.display / 1000)
        if state.running {
            Text(origin, style:.timer).monospacedDigit().multilineTextAlignment(.center)
        } else {
            let t = Int(abs(state.display) / 1000)
            Text(String(format:"%02d:%02d", t/60, t%60)).monospacedDigit()
        }
    }
}

struct MatchPanel: View {
    let state: MatchActivity.ContentState
    var body: some View {
        let s = state
        VStack(spacing: 7) {
            HStack {
                Text(s.home).frame(maxWidth:.infinity,alignment:.leading)
                Text("\(s.left) – \(s.right)").font(.title2.bold()).monospacedDigit()
                Text(s.away).frame(maxWidth:.infinity,alignment:.trailing)
            }.font(.subheadline.bold()).lineLimit(1).minimumScaleFactor(0.7)
            HStack {
                Text(s.running ? (s.half == 1 ? "1st half" : "2nd half") : (s.phase == "halftime" ? "Half time" : "Paused"))
                LiveTime(state:s).frame(width:72)
                if s.card > 0 {
                    Text("🟨 " + s.cardLabel).lineLimit(1)
                    if s.running {
                        Text(timerInterval:s.anchor...s.anchor.addingTimeInterval(s.card/1000),countsDown:true).frame(width:55)
                    }
                }
                if s.scorers > 0 { Text("Scorer ×\(s.scorers)").foregroundStyle(.orange) }
            }.font(.caption)
            if s.running || s.phase == "paused" {
                HStack {
                    if let p = s.pending.first {
                        Text("Kick · " + (p.side == "for" ? s.home : s.away)).lineLimit(1)
                        action("Made", "made", p.id)
                        action("Missed", "missed", p.id)
                    } else {
                        action("+ Try", "try", "for")
                        action("+ Try", "try", "against")
                    }
                }.buttonStyle(.borderedProminent).tint(.blue)
            }
        }.foregroundStyle(.white).padding(12)
    }
    func action(_ text:String, _ kind:String, _ target:String) -> some View {
        Button(intent:MatchTap(state.id,kind,target)) {
            Text(text).font(.subheadline.bold()).frame(maxWidth:.infinity,minHeight:30)
        }.accessibilityLabel(kind == "try" ? "Try for " + (target == "for" ? state.home : state.away) : text)
    }
}
