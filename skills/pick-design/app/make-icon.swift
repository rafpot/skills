import AppKit
import Foundation

guard CommandLine.arguments.count == 2 else {
    fputs("Usage: make-icon.swift <output.iconset>\n", stderr)
    exit(1)
}

let outDir = URL(fileURLWithPath: CommandLine.arguments[1], isDirectory: true)
try FileManager.default.createDirectory(at: outDir, withIntermediateDirectories: true)

func renderIcon(px: Int) -> Data {
    let size = CGFloat(px)
    guard let rep = NSBitmapImageRep(
        bitmapDataPlanes: nil,
        pixelsWide: px,
        pixelsHigh: px,
        bitsPerSample: 8,
        samplesPerPixel: 4,
        hasAlpha: true,
        isPlanar: false,
        colorSpaceName: .deviceRGB,
        bytesPerRow: 0,
        bitsPerPixel: 0
    ) else {
        fatalError("Could not allocate bitmap rep")
    }
    rep.size = NSSize(width: size, height: size)

    NSGraphicsContext.saveGraphicsState()
    guard let ctx = NSGraphicsContext(bitmapImageRep: rep) else {
        fatalError("Could not create graphics context")
    }
    NSGraphicsContext.current = ctx
    let cg = ctx.cgContext
    cg.setShouldAntialias(true)
    cg.interpolationQuality = .high

    // macOS icon safe inset (~9.5% margin around squircle)
    let inset = size * 0.095
    let tileRect = CGRect(x: inset, y: inset, width: size - inset * 2, height: size - inset * 2)
    let tileRadius = tileRect.width * 0.225

    // Background tile: calm near-black with subtle vertical tonal lift
    let bgPath = CGPath(roundedRect: tileRect, cornerWidth: tileRadius, cornerHeight: tileRadius, transform: nil)
    cg.saveGState()
    cg.addPath(bgPath)
    cg.clip()

    let colors = [
        CGColor(srgbRed: 0.14, green: 0.14, blue: 0.15, alpha: 1.0),
        CGColor(srgbRed: 0.08, green: 0.08, blue: 0.09, alpha: 1.0),
    ] as CFArray
    if let grad = CGGradient(colorsSpace: CGColorSpaceCreateDeviceRGB(), colors: colors, locations: [0.0, 1.0]) {
        cg.drawLinearGradient(
            grad,
            start: CGPoint(x: tileRect.midX, y: tileRect.maxY),
            end: CGPoint(x: tileRect.midX, y: tileRect.minY),
            options: []
        )
    }
    cg.restoreGState()

    // Subtle hairline border around tile
    cg.addPath(bgPath)
    cg.setStrokeColor(CGColor(srgbRed: 1.0, green: 1.0, blue: 1.0, alpha: 0.14))
    cg.setLineWidth(max(1.0, size * 0.012))
    cg.strokePath()

    // Two side-by-side design frames inside the tile
    let padX = tileRect.width * 0.13
    let gap = tileRect.width * 0.075
    let cardW = (tileRect.width - padX * 2 - gap) / 2.0
    let cardH = tileRect.height * 0.54
    let cardY = tileRect.midY - cardH / 2.0
    let cardR = max(2.0, size * 0.042)

    let leftRect = CGRect(x: tileRect.minX + padX, y: cardY, width: cardW, height: cardH)
    let rightRect = CGRect(x: leftRect.maxX + gap, y: cardY, width: cardW, height: cardH)

    // Left frame (unselected option)
    let leftPath = CGPath(roundedRect: leftRect, cornerWidth: cardR, cornerHeight: cardR, transform: nil)
    cg.addPath(leftPath)
    cg.setFillColor(CGColor(srgbRed: 0.88, green: 0.88, blue: 0.90, alpha: 0.92))
    cg.fillPath()

    // Subtle content bars on left frame
    if px >= 32 {
        let barInset = cardW * 0.16
        let barH = max(1.5, cardH * 0.075)
        cg.setFillColor(CGColor(srgbRed: 0.56, green: 0.56, blue: 0.60, alpha: 0.85))
        cg.fill(CGRect(x: leftRect.minX + barInset, y: leftRect.maxY - cardH * 0.28, width: cardW * 0.48, height: barH))
        cg.setFillColor(CGColor(srgbRed: 0.70, green: 0.70, blue: 0.74, alpha: 0.85))
        cg.fill(CGRect(x: leftRect.minX + barInset, y: leftRect.maxY - cardH * 0.44, width: cardW * 0.68, height: barH))
        cg.fill(CGRect(x: leftRect.minX + barInset, y: leftRect.maxY - cardH * 0.58, width: cardW * 0.56, height: barH))
    }

    // Right frame (chosen option — crisp white + blue selection outline)
    let rightPath = CGPath(roundedRect: rightRect, cornerWidth: cardR, cornerHeight: cardR, transform: nil)
    cg.addPath(rightPath)
    cg.setFillColor(CGColor(srgbRed: 0.99, green: 0.99, blue: 1.0, alpha: 1.0))
    cg.fillPath()

    if px >= 32 {
        let barInset = cardW * 0.16
        let barH = max(1.5, cardH * 0.075)
        cg.setFillColor(CGColor(srgbRed: 0.16, green: 0.17, blue: 0.20, alpha: 0.85))
        cg.fill(CGRect(x: rightRect.minX + barInset, y: rightRect.maxY - cardH * 0.28, width: cardW * 0.52, height: barH))
        cg.setFillColor(CGColor(srgbRed: 0.60, green: 0.64, blue: 0.72, alpha: 0.85))
        cg.fill(CGRect(x: rightRect.minX + barInset, y: rightRect.maxY - cardH * 0.44, width: cardW * 0.68, height: barH))
        cg.fill(CGRect(x: rightRect.minX + barInset, y: rightRect.maxY - cardH * 0.58, width: cardW * 0.44, height: barH))
    }

    let accentBlue = CGColor(srgbRed: 0.23, green: 0.51, blue: 0.96, alpha: 1.0)
    cg.addPath(rightPath)
    cg.setStrokeColor(accentBlue)
    cg.setLineWidth(max(1.5, size * 0.032))
    cg.strokePath()

    // Small check badge on bottom-right corner of chosen frame
    let badgeD = max(5.0, size * 0.185)
    let badgeRect = CGRect(
        x: rightRect.maxX - badgeD * 0.68,
        y: rightRect.minY - badgeD * 0.28,
        width: badgeD,
        height: badgeD
    )
    cg.setFillColor(accentBlue)
    cg.fillEllipse(in: badgeRect)

    if px >= 32 {
        cg.setStrokeColor(CGColor(srgbRed: 1, green: 1, blue: 1, alpha: 1))
        cg.setLineWidth(max(1.5, badgeD * 0.14))
        cg.setLineCap(.round)
        cg.setLineJoin(.round)
        cg.beginPath()
        cg.move(to: CGPoint(x: badgeRect.minX + badgeD * 0.27, y: badgeRect.midY + badgeD * 0.01))
        cg.addLine(to: CGPoint(x: badgeRect.minX + badgeD * 0.44, y: badgeRect.minY + badgeD * 0.30))
        cg.addLine(to: CGPoint(x: badgeRect.maxX - badgeD * 0.25, y: badgeRect.maxY - badgeD * 0.31))
        cg.strokePath()
    }

    NSGraphicsContext.restoreGraphicsState()

    guard let png = rep.representation(using: .png, properties: [:]) else {
        fatalError("Could not encode PNG")
    }
    return png
}

let entries: [(String, Int)] = [
    ("icon_16x16.png", 16),
    ("icon_16x16@2x.png", 32),
    ("icon_32x32.png", 32),
    ("icon_32x32@2x.png", 64),
    ("icon_128x128.png", 128),
    ("icon_128x128@2x.png", 256),
    ("icon_256x256.png", 256),
    ("icon_256x256@2x.png", 512),
    ("icon_512x512.png", 512),
    ("icon_512x512@2x.png", 1024),
]

for (name, px) in entries {
    let data = renderIcon(px: px)
    try data.write(to: outDir.appendingPathComponent(name))
}
