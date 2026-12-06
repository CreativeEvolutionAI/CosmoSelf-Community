import AppKit

let size = 1024
let bitmap = NSBitmapImageRep(
    bitmapDataPlanes: nil, pixelsWide: size, pixelsHigh: size, bitsPerSample: 8,
    samplesPerPixel: 4, hasAlpha: true, isPlanar: false, colorSpaceName: .deviceRGB,
    bytesPerRow: 0, bitsPerPixel: 0
)!
let context = NSGraphicsContext(bitmapImageRep: bitmap)!
NSGraphicsContext.saveGraphicsState()
NSGraphicsContext.current = context
context.cgContext.clear(CGRect(x: 0, y: 0, width: size, height: size))

let tile = NSBezierPath(roundedRect: NSRect(x: 92, y: 101, width: 840, height: 840),
                        xRadius: 186, yRadius: 186)
NSGraphicsContext.saveGraphicsState()
let shadow = NSShadow()
shadow.shadowOffset = NSSize(width: 0, height: -15)
shadow.shadowBlurRadius = 35
shadow.shadowColor = NSColor(white: 0.13, alpha: 0.23)
shadow.set()
NSColor.white.setFill()
tile.fill()
NSGraphicsContext.restoreGraphicsState()
NSGradient(starting: .white, ending: NSColor(white: 0.946, alpha: 1))?.draw(in: tile, angle: -90)
NSColor(white: 0.68, alpha: 0.32).setStroke()
tile.lineWidth = 2
tile.stroke()

let ink = NSColor(srgbRed: 0.04, green: 0.045, blue: 0.057, alpha: 1)
let back = NSBezierPath()
back.move(to: NSPoint(x: 327, y: 634))
back.line(to: NSPoint(x: 400, y: 708))
back.curve(to: NSPoint(x: 440, y: 727), controlPoint1: NSPoint(x: 410, y: 720),
           controlPoint2: NSPoint(x: 426, y: 727))
back.line(to: NSPoint(x: 674, y: 727))
back.curve(to: NSPoint(x: 723, y: 678), controlPoint1: NSPoint(x: 704, y: 727),
           controlPoint2: NSPoint(x: 723, y: 707))
back.line(to: NSPoint(x: 723, y: 425))
back.curve(to: NSPoint(x: 702, y: 378), controlPoint1: NSPoint(x: 723, y: 406),
           controlPoint2: NSPoint(x: 715, y: 391))
back.line(to: NSPoint(x: 655, y: 331))
back.lineWidth = 32
back.lineCapStyle = .round
back.lineJoinStyle = .round
ink.setStroke()
back.stroke()

let bookmark = NSBezierPath()
bookmark.move(to: NSPoint(x: 349, y: 659))
bookmark.line(to: NSPoint(x: 618, y: 659))
bookmark.curve(to: NSPoint(x: 663, y: 614), controlPoint1: NSPoint(x: 643, y: 659),
               controlPoint2: NSPoint(x: 663, y: 638))
bookmark.line(to: NSPoint(x: 663, y: 356))
bookmark.curve(to: NSPoint(x: 602, y: 328), controlPoint1: NSPoint(x: 663, y: 324),
               controlPoint2: NSPoint(x: 628, y: 307))
bookmark.line(to: NSPoint(x: 498, y: 411))
bookmark.curve(to: NSPoint(x: 468, y: 411), controlPoint1: NSPoint(x: 490, y: 418),
               controlPoint2: NSPoint(x: 476, y: 418))
bookmark.line(to: NSPoint(x: 365, y: 328))
bookmark.curve(to: NSPoint(x: 304, y: 356), controlPoint1: NSPoint(x: 339, y: 307),
               controlPoint2: NSPoint(x: 304, y: 324))
bookmark.line(to: NSPoint(x: 304, y: 614))
bookmark.curve(to: NSPoint(x: 349, y: 659), controlPoint1: NSPoint(x: 304, y: 638),
               controlPoint2: NSPoint(x: 324, y: 659))
bookmark.close()
bookmark.windingRule = .evenOdd
for centerY in [581, 518, 455] {
    bookmark.appendOval(in: NSRect(x: 463, y: centerY - 20, width: 40, height: 40))
}
ink.setFill()
bookmark.fill()

NSGraphicsContext.restoreGraphicsState()
let output = URL(fileURLWithPath: CommandLine.arguments[1])
try bitmap.representation(using: .png, properties: [:])!.write(to: output)
