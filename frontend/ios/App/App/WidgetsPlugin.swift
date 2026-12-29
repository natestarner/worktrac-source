import Capacitor
import Foundation
import WidgetKit

/// Hands the "This week" widget what it shows (lib/native/widgets.js). The page decides every number; this only
/// stores them where the widget can read them, and asks iOS to draw it again.
@objc(WidgetsPlugin)
public class WidgetsPlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "WidgetsPlugin"
    public let jsName = "Widgets"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "setWeeks", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "clear", returnType: CAPPluginReturnPromise)
    ]

    @objc func setWeeks(_ call: CAPPluginCall) {
        do {
            let file = try JSONDecoder().decode(WeekFile.self, from: Data((call.getString("weeks") ?? "").utf8))
            if WeekStore.read() != file {
                try WeekStore.write(file)
                WidgetCenter.shared.reloadTimelines(ofKind: WeekStore.widgetKind)
            }
            call.resolve()
        } catch {
            call.reject("Could not save the week for the widget", nil, error)
        }
    }

    @objc func clear(_ call: CAPPluginCall) {
        WeekStore.clear()
        WidgetCenter.shared.reloadTimelines(ofKind: WeekStore.widgetKind)
        call.resolve()
    }
}
