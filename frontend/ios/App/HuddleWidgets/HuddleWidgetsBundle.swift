import SwiftUI
import WidgetKit

// Huddle's widget extension: the Live Activity, the Home Screen and Lock Screen widgets, and the Control
// Center buttons. The gallery lists them in this order.
@main
struct HuddleWidgetsBundle: WidgetBundle {
    var body: some Widget {
        if #available(iOS 17.0, *) {
            ThisWeekWidget()
        }
        StartRoutineWidget()
        OpenHuddleWidget()
        HuddleLiveActivity()
        if #available(iOS 18.0, *) {
            StartRoutineControl()
            OpenHuddleControl()
        }
    }
}
