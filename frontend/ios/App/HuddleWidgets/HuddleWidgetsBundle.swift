import SwiftUI
import WidgetKit

// Huddle's widget extension. Today it holds one thing, the Live Activity; Home Screen widgets and
// Control Center controls would be added here.
@main
struct HuddleWidgetsBundle: WidgetBundle {
    var body: some Widget {
        HuddleLiveActivity()
    }
}
