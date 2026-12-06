import Foundation

func displayName(of bundle: Bundle) -> String {
    let fallback = bundle.bundleURL.deletingPathExtension().lastPathComponent
    let matches = Bundle.preferredLocalizations(from: bundle.localizations, forPreferences: Locale.preferredLanguages)
    guard let language = matches.first, let folder = bundle.url(forResource: language, withExtension: "lproj"),
          let localized = Bundle(url: folder) else { return fallback }
    return localized.localizedString(forKey: "CFBundleDisplayName", value: fallback, table: "InfoPlist")
}

// Older Dock pins can keep both the old URL and a bookmark from an earlier install.
func updatePin(from oldURL: URL, to appURL: URL) throws -> Bool {
    let domain = "com.apple.dock" as CFString
    let key = "persistent-apps" as CFString
    guard let bundle = Bundle(url: appURL), let id = bundle.bundleIdentifier,
          var tiles = CFPreferencesCopyAppValue(key, domain) as? [[String: Any]] else { return false }

    let name = displayName(of: bundle)
    var changed = false
    for index in tiles.indices {
        guard var tile = tiles[index]["tile-data"] as? [String: Any],
              tile["bundle-identifier"] as? String == id,
              var file = tile["file-data"] as? [String: Any],
              let raw = file["_CFURLString"] as? String, let pinned = URL(string: raw), pinned.isFileURL else { continue }
        let path = pinned.standardizedFileURL.path
        if path == oldURL.path {
            file["_CFURLString"] = appURL.absoluteString
            tile["file-data"] = file
            tile["book"] = try appURL.bookmarkData()
        } else if path != appURL.path || tile["file-label"] as? String == name {
            continue
        }
        tile["file-label"] = name
        tiles[index]["tile-data"] = tile
        changed = true
    }
    if changed {
        CFPreferencesSetAppValue(key, tiles as CFArray, domain)
        guard CFPreferencesAppSynchronize(domain) else { throw CocoaError(.fileWriteUnknown) }
    }
    return changed
}

guard CommandLine.arguments.count == 3 else { exit(2) }
let urls = CommandLine.arguments.dropFirst().map { URL(fileURLWithPath: $0, isDirectory: true).standardizedFileURL }
if try updatePin(from: urls[0], to: urls[1]) { print("updated") }
