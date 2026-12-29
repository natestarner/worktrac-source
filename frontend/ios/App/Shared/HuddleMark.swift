import SwiftUI
import WidgetKit

/// Huddle's four circles (public/icon.svg), in shades of one colour on a tinted face or the Lock Screen.
struct HuddleMark: View {
    @Environment(\.widgetRenderingMode) private var mode

    private static let circles: [(x: Double, y: Double, r: Double, color: Color, shade: Double)] = [
        (200, 175, 34, Color(red: 0.91, green: 0.451, blue: 0.29), 1),
        (258, 168, 29, Color(red: 0.949, green: 0.651, blue: 0.353), 0.75),
        (198, 221, 25, Color(red: 0.949, green: 0.929, blue: 0.882), 0.6),
        (250, 219, 19, Color(red: 0.71, green: 0.329, blue: 0.176), 0.45)
    ]

    var body: some View {
        Canvas { context, size in
            // The circles fill x 165 to 287 and y 139 to 246.
            let scale = min(size.width / 122, size.height / 122)
            for one in Self.circles {
                let center = CGPoint(x: size.width / 2 + (one.x - 226) * scale, y: size.height / 2 + (one.y - 192.5) * scale)
                let r = one.r * scale
                let circle = Path(ellipseIn: CGRect(x: center.x - r, y: center.y - r, width: r * 2, height: r * 2))
                context.fill(circle, with: .color(mode == .fullColor ? one.color : .white.opacity(one.shade)))
            }
        }
        .widgetAccentable()
        .accessibilityHidden(true)
    }
}
