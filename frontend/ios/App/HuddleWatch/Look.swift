import SwiftUI

/// The Watch's colours, from the app's dark theme on true black, and the few shapes every screen shares.
extension Color {
    static let ink = Color(hex: "#f7f3ec")
    static let muted = Color(hex: "#b3aca0")
    static let surface = Color(hex: "#24201d")
    static let raised = Color(hex: "#322c28")
    static let editing = Color(hex: "#3a261d")
    static let accent = Color(hex: "#d4673e")
    static let title = Color(hex: "#e07a52")
    static let resting = Color(hex: "#86a1b4")
    static let ready = Color(hex: "#f0a27f")
    static let heart = Color(hex: "#ef8a70")
    static let good = Color(hex: "#7ccba0")
    static let track = Color(hex: "#2a2522")

    init(hex: String) {
        let value = UInt32(hex.dropFirst(), radix: 16) ?? 0x888888
        self.init(
            red: Double(value >> 16 & 0xff) / 255, green: Double(value >> 8 & 0xff) / 255, blue: Double(value & 0xff) / 255)
    }
}

/// The app's pill: one filled in the accent per screen, the rest quiet.
struct Pill: ButtonStyle {
    var primary = false
    var height: CGFloat = 44

    func makeBody(configuration: Configuration) -> some View {
        configuration.label
            .font(.system(.body, design: .default, weight: .bold))
            .lineLimit(1)
            .minimumScaleFactor(0.7)
            .frame(maxWidth: .infinity, minHeight: height)
            .padding(.horizontal, 6)
            .foregroundStyle(primary ? Color.white : Color.ink)
            .background(primary ? Color.accent : Color.raised, in: Capsule())
            .opacity(configuration.isPressed ? 0.7 : 1)
    }
}

struct Avatar: View {
    let person: WatchPlan.Person
    var size: CGFloat = 28

    var body: some View {
        Text(person.name.prefix(1).uppercased())
            .font(.system(size: size * 0.5, weight: .bold))
            .foregroundStyle(.white)
            .frame(width: size, height: size)
            .background(Color(hex: person.color), in: Circle())
            .accessibilityLabel(person.name)
    }
}

/// The rest, drawn around the edge of the screen.
struct EdgeRing: View {
    let progress: Double
    let color: Color
    var dimmed = false

    var body: some View {
        GeometryReader { space in
            let width: CGFloat = dimmed ? 3 : 7, inset = width / 2 + 2
            let shape = EdgeShape(radius: space.size.width * 0.21)
            let style = StrokeStyle(lineWidth: width, lineCap: .round)
            // Open at the top right, where watchOS always shows the time.
            let start = shape.pastTime(in: CGSize(width: space.size.width - inset * 2, height: space.size.height - inset * 2))
            ZStack {
                shape.trim(from: start, to: 1).stroke(Color.track, style: style)
                if progress > 0 {
                    shape.trim(from: start, to: start + (1 - start) * min(1, progress)).stroke(color, style: style)
                }
            }
            .padding(inset)
        }
        .ignoresSafeArea()
        .accessibilityHidden(true)
    }
}

/// A rounded rectangle that starts at the top middle, so it fills like a clock.
struct EdgeShape: Shape {
    let radius: CGFloat

    /// How far along the path the top right corner ends.
    func pastTime(in size: CGSize) -> CGFloat {
        let r = min(radius, size.width / 2, size.height / 2)
        let corner = size.width / 2 - r + .pi * r / 2
        return corner / (2 * (size.width + size.height) - 8 * r + 2 * .pi * r)
    }

    func path(in rect: CGRect) -> Path {
        let r = min(radius, rect.width / 2, rect.height / 2)
        var path = Path()
        path.move(to: CGPoint(x: rect.midX, y: rect.minY))
        let corners = [
            CGPoint(x: rect.maxX, y: rect.minY), CGPoint(x: rect.maxX, y: rect.maxY),
            CGPoint(x: rect.minX, y: rect.maxY), CGPoint(x: rect.minX, y: rect.minY)
        ]
        for (i, corner) in corners.enumerated() {
            let after = i < 3 ? corners[i + 1] : CGPoint(x: rect.midX, y: rect.minY)
            path.addArc(tangent1End: corner, tangent2End: after, radius: r)
        }
        path.closeSubpath()
        return path
    }
}
