import SwiftUI
import WatchKit

/// The Watch's colours, from the app's dark theme on true black, and the few shapes every screen shares.
extension Color {
    static let ink = Color(hex: "#f7f3ec")
    static let muted = Color(hex: "#b3aca0")
    static let surface = Color(hex: "#24201d")
    static let quiet = Color(hex: "#1d1a18")
    static let raised = Color(hex: "#322c28")
    static let editing = Color(hex: "#3a261d")
    static let accent = Color(hex: "#d4673e")
    static let title = Color(hex: "#e07a52")
    static let resting = Color(hex: "#86a1b4")
    static let ready = Color(hex: "#f0a27f")
    static let heart = Color(hex: "#ef8a70")
    static let good = Color(hex: "#7ccba0")
    static let paper = Color(hex: "#f5ecdd")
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
    var height: CGFloat = Fit.button
    var size: Font.TextStyle = .body
    /// Quiet, but it ends something.
    var warm = false

    func makeBody(configuration: Configuration) -> some View {
        configuration.label
            .font(.system(size, design: .default, weight: .bold))
            .lineLimit(1)
            .minimumScaleFactor(0.7)
            .frame(maxWidth: .infinity, minHeight: height)
            .padding(.horizontal, 6)
            .foregroundStyle(primary ? Color.white : warm ? Color.ready : Color.ink)
            .background(primary ? Color.accent : warm ? Color.editing : Color.raised, in: Capsule())
            .opacity(configuration.isPressed ? 0.7 : 1)
    }
}

/// The wrist is down. The simulator can't be asked for it, so the pictures say so themselves.
func isDim(_ reduced: Bool) -> Bool {
    #if DEBUG
    return reduced || Demo.isDimmed
    #else
    return reduced
    #endif
}

extension View {
    /// What a double tap of the fingers presses, on the Watches that have it. One to a screen.
    @ViewBuilder
    func doubleTap(_ on: Bool = true) -> some View {
        if #available(watchOS 11.0, *) { handGestureShortcut(.primaryAction, isEnabled: on) } else { self }
    }
}

struct Tight: LabelStyle {
    func makeBody(configuration: Configuration) -> some View {
        HStack(spacing: 4) {
            configuration.icon
            configuration.title
        }
    }
}

/// How far the last row of buttons stays from the edge, so the ring around the screen never touches it. The bigger
/// Watches have rounder corners.
enum Fit {
    static let isSmall = WKInterfaceDevice.current().screenBounds.width < 180
    static let side: CGFloat = isSmall ? 11 : 15
    static let bottom: CGFloat = isSmall ? 12 : 18
    static let button: CGFloat = isSmall ? 40 : 44
}

/// Every screen that scrolls: its name at the left, where reading starts, then rows close together. A List sets
/// its own gaps, too wide for a wrist.
struct Page<Content: View>: View {
    var title: String?
    @ViewBuilder let content: () -> Content

    var body: some View {
        ScrollView {
            LazyVStack(alignment: .leading, spacing: 5) {
                if let title = title { Title(title) }
                content()
            }
            .padding(.horizontal, Fit.isSmall ? 2 : 5)
            .padding(.bottom, 10)
        }
        .navigationBarTitleDisplayMode(.inline)
    }
}

struct Title: View {
    let text: String
    init(_ text: String) { self.text = text }

    var body: some View {
        Text(text)
            .font(.title3.weight(.bold))
            .foregroundStyle(Color.title)
            .lineLimit(2)
            .minimumScaleFactor(0.8)
            .padding(.horizontal, 6)
            .accessibilityAddTraits(.isHeader)
    }
}

/// Over a group of rows.
struct Heading: View {
    let text: String
    init(_ text: String) { self.text = text }

    var body: some View {
        Text(text)
            .font(.footnote.weight(.semibold))
            .foregroundStyle(Color.muted)
            .padding(.horizontal, 8)
            .padding(.top, 6)
            .accessibilityAddTraits(.isHeader)
    }
}

/// A row to tap.
struct Card: ButtonStyle {
    var color = Color.surface
    var isRound = false

    func makeBody(configuration: Configuration) -> some View {
        configuration.label
            .frame(maxWidth: .infinity, minHeight: 32, alignment: .leading)
            .padding(.vertical, 6)
            .padding(.horizontal, isRound ? 14 : 10)
            .background(color, in: RoundedRectangle(cornerRadius: isRound ? 24 : 17))
            .contentShape(Rectangle())
            .scaleEffect(configuration.isPressed ? 0.97 : 1)
            .opacity(configuration.isPressed ? 0.7 : 1)
    }
}

/// Something to read, on a card.
struct Note: View {
    let title: String
    let text: String

    var body: some View {
        VStack(alignment: .leading, spacing: 2) {
            Text(title).font(.footnote).foregroundStyle(Color.muted)
            Text(text).font(.body)
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .padding(.vertical, 8)
        .padding(.horizontal, 10)
        .background(Color.surface, in: RoundedRectangle(cornerRadius: 17))
        .accessibilityElement(children: .combine)
    }
}

/// An exercise's drawing, from the Watch app's own PNGs: watchOS can't open the iPhone's WebP files
/// (scripts/watch-exercise-images.py).
struct Thumb: View {
    let image: String?
    var size: CGFloat = 38
    var radius: CGFloat = 11

    private static let held = NSCache<NSString, UIImage>()

    var body: some View {
        RoundedRectangle(cornerRadius: radius)
            .fill(Color.paper)
            .frame(width: size, height: size)
            .overlay {
                if let drawing = Self.drawing(image) {
                    Image(uiImage: drawing).resizable().scaledToFit()
                } else {
                    Image(systemName: "dumbbell.fill").font(.system(size: size * 0.4)).foregroundStyle(Color.accent)
                }
            }
            .clipShape(RoundedRectangle(cornerRadius: radius))
            .accessibilityHidden(true)
    }

    private static func drawing(_ key: String?) -> UIImage? {
        guard let key = key else { return nil }
        if let image = held.object(forKey: key as NSString) { return image }
        // Newer than this app has: the dumbbell.
        guard let path = Bundle.main.path(forResource: key, ofType: "png", inDirectory: "exercise-images"),
              let image = UIImage(contentsOfFile: path) else { return nil }
        held.setObject(image, forKey: key as NSString)
        return image
    }
}

struct ExerciseRow: View {
    let image: String?
    let name: String
    let detail: String?
    let isDone: Bool
    /// Today's sets, in the workout's list: as many lines as they take, so none is cut off.
    var sets: [String] = []
    var setsSpoken: String?
    @Environment(\.dynamicTypeSize) private var textSize

    var body: some View {
        HStack(spacing: 8) {
            Thumb(image: image).padding(.leading, -4)
            VStack(alignment: .leading, spacing: 0) {
                HStack(alignment: .firstTextBaseline, spacing: 4) {
                    Text(name).font(.callout.weight(.semibold)).lineLimit(2).minimumScaleFactor(0.85)
                    // Beside the name, so the sets under it have the whole width: two to a line on the small Watch.
                    if !sets.isEmpty {
                        Spacer(minLength: 0)
                        if isDone { check }
                    }
                }
                if !sets.isEmpty {
                    Group {
                        if textSize.isAccessibilitySize {
                            // Text this large: one set to a line, made smaller before it would break in the middle of a number.
                            VStack(alignment: .leading, spacing: 0) {
                                ForEach(sets.indices, id: \.self) { Text(sets[$0]).lineLimit(1).minimumScaleFactor(0.5) }
                            }
                        } else {
                            Text(sets.joined(separator: "  ")).fixedSize(horizontal: false, vertical: true)
                        }
                    }
                    .font(.footnote.monospacedDigit())
                    .accessibilityElement(children: .ignore)
                    .accessibilityLabel(setsSpoken ?? sets.joined(separator: ", "))
                }
                if let detail = detail, !detail.isEmpty { Text(detail).font(.footnote).foregroundStyle(Color.muted).lineLimit(1).minimumScaleFactor(0.8) }
            }
            if sets.isEmpty {
                Spacer(minLength: 0)
                if isDone { check }
            }
        }
        .accessibilityElement(children: .combine)
    }

    private var check: some View {
        Image(systemName: "checkmark").font(.footnote.weight(.bold)).foregroundStyle(Color.good).accessibilityLabel("Done")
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
            let width: CGFloat = dimmed ? 3 : 6, inset = width / 2 + 2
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
        .allowsHitTesting(false) // it passes right beside Back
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
