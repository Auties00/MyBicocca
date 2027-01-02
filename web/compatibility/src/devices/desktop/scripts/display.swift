// The main display's modes and its current one, as JSON. Given a size in points, it first sets the usable mode of that
// size with the most pixels, and says CGCompleteDisplayConfiguration's result (`set`; none where no usable mode has it).
import CoreGraphics
import Foundation

struct Size: Encodable {
	let width: Int
	let height: Int
}
struct Mode: Encodable {
	let points: Size
	let pixels: Size
	let refresh: Double
	let usable: Bool
	init(_ m: CGDisplayMode) {
		points = Size(width: m.width, height: m.height)
		pixels = Size(width: m.pixelWidth, height: m.pixelHeight)
		refresh = m.refreshRate
		usable = m.isUsableForDesktopGUI()
	}
}
struct Said: Encodable {
	let modes: [Mode]
	var set: Int32?
	var current: Mode?
}

let display = CGMainDisplayID()
let options = [kCGDisplayShowDuplicateLowResolutionModes: kCFBooleanTrue] as CFDictionary
let modes = (CGDisplayCopyAllDisplayModes(display, options) as? [CGDisplayMode]) ?? []
var said = Said(modes: modes.map { Mode($0) })
let args = CommandLine.arguments
if args.count >= 3, let w = Int(args[1]), let h = Int(args[2]) {
	let fitting = modes.filter { $0.width == w && $0.height == h && $0.isUsableForDesktopGUI() }
	if let mode = fitting.max(by: { $0.pixelWidth < $1.pixelWidth }) {
		var config: CGDisplayConfigRef?
		CGBeginDisplayConfiguration(&config)
		CGConfigureDisplayWithDisplayMode(config, display, mode, nil)
		said.set = CGCompleteDisplayConfiguration(config, .permanently).rawValue
	}
}
said.current = CGDisplayCopyDisplayMode(display).map { Mode($0) }
let json = try JSONEncoder().encode(said)
FileHandle.standardOutput.write(json)
