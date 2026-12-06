import AppKit
import OSLog
@preconcurrency import WebKit
import UniformTypeIdentifiers

private let bundleID = "local.knowledge.archive"
private let localURL = URL(string: "http://127.0.0.1:8769/")!
private let skyURL = URL(string: "#view=graph", relativeTo: localURL)!.absoluteURL
private let logger = Logger(subsystem: bundleID, category: "desktop")

final class Desktop: NSObject, NSApplicationDelegate, WKNavigationDelegate, WKUIDelegate, WKScriptMessageHandler, WKScriptMessageHandlerWithReply {
    private var window: NSWindow?
    private var web: WKWebView?
    private var launchFailures = 0
    private let zoomSteps: [CGFloat] = [0.6, 0.75, 0.9, 1, 1.1, 1.25, 1.5, 1.75, 2]

    private var english: Bool {
        if let selected = UserDefaults.standard.string(forKey: "ArchiveLanguage") {
            return selected == "en"
        }
        return !Locale.preferredLanguages.first.orEmpty.hasPrefix("zh")
    }

    private func words(_ chinese: String, _ english: String) -> String {
        if self.english { return english }
        if UserDefaults.standard.string(forKey: "ArchiveLanguage") == "zh-Hant" {
            return chinese.applyingTransform(StringTransform("Hans-Hant"), reverse: false) ?? chinese
        }
        return chinese
    }

    private var productName: String { words("CosmoSelf｜我为宇宙", "CosmoSelf") }

    func applicationDidFinishLaunching(_ notification: Notification) {
        NSWorkspace.shared.notificationCenter.addObserver(self, selector: #selector(resumeMap),
            name: NSWorkspace.didWakeNotification, object: nil)
        if let iconName = Bundle.main.object(forInfoDictionaryKey: "CFBundleIconFile") as? String,
           let iconURL = Bundle.main.url(forResource: iconName, withExtension: nil),
           let icon = NSImage(contentsOf: iconURL) {
            NSApp.applicationIconImage = icon
        }
        if ProcessInfo.processInfo.arguments.contains("--background") {
            NSApp.setActivationPolicy(.accessory)
            configureMenu()
            logger.notice("Desktop launched in the background")
            return
        }
        NSApp.setActivationPolicy(.regular)
        configureMenu()
        showWindow()
        NSApp.activate(ignoringOtherApps: true)
    }

    func applicationShouldHandleReopen(_ sender: NSApplication, hasVisibleWindows: Bool) -> Bool {
        NSApp.setActivationPolicy(.regular)
        showWindow()
        NSApp.activate(ignoringOtherApps: true)
        return false
    }

    private func showWindow() {
        if let window {
            if window.isMiniaturized { window.deminiaturize(nil) }
            window.makeKeyAndOrderFront(nil)
            return
        }
        let configuration = WKWebViewConfiguration()
        configuration.applicationNameForUserAgent = "ArchiveDesktop/1.0"
        let opening = WKUserScript(source: "window.cosmosOpeningId = '\(UUID().uuidString)';",
                                   injectionTime: .atDocumentStart, forMainFrameOnly: true)
        configuration.userContentController.addUserScript(opening)
        configuration.userContentController.add(self, name: "clipboard")
        configuration.userContentController.add(self, name: "language")
        configuration.userContentController.add(self, name: "appearance")
        configuration.userContentController.addScriptMessageHandler(self, contentWorld: .page, name: "pickLocalFiles")
        configuration.userContentController.addScriptMessageHandler(self, contentWorld: .page, name: "saveExport")

        let web = WKWebView(frame: .zero, configuration: configuration)
        let savedZoom = CGFloat(UserDefaults.standard.double(forKey: "ArchivePageZoom"))
        if zoomSteps.contains(savedZoom) { web.pageZoom = savedZoom }
        web.navigationDelegate = self
        web.uiDelegate = self
        web.underPageBackgroundColor = .clear
        self.web = web

        let window = NSWindow(contentRect: NSRect(x: 0, y: 0, width: 1360, height: 865),
                              styleMask: [.titled, .closable, .miniaturizable, .resizable],
                              backing: .buffered, defer: false)
        window.title = productName
        window.minSize = NSSize(width: 790, height: 530)
        window.isReleasedWhenClosed = false
        window.tabbingMode = .disallowed
        let material = NSVisualEffectView()
        material.material = .underWindowBackground
        material.blendingMode = .behindWindow
        web.frame = material.bounds
        web.autoresizingMask = [.width, .height]
        material.addSubview(web)
        window.contentView = material
        window.titlebarAppearsTransparent = true
        window.center()
        window.setFrameAutosaveName("ArchiveMainWindow")
        self.window = window
        window.makeKeyAndOrderFront(nil)
        reload()
    }

    func applicationDidBecomeActive(_ notification: Notification) {
        resumeMap()
    }

    @objc private func resumeMap() {
        web?.evaluateJavaScript("window.dispatchEvent(new Event('cosmos-window-resume'))")
    }

    private func configureMenu() {
        let root = NSMenu()
        NSApp.mainMenu = root

        let application = NSMenuItem(title: productName, action: nil, keyEquivalent: "")
        let menu = NSMenu(title: productName)
        let about = menu.addItem(withTitle: words("关于", "About ") + productName, action: #selector(showAbout), keyEquivalent: "")
        about.target = self
        menu.addItem(.separator())
        menu.addItem(withTitle: words("隐藏", "Hide ") + productName, action: #selector(NSApplication.hide(_:)), keyEquivalent: "h")
        menu.addItem(withTitle: words("退出", "Quit ") + productName, action: #selector(NSApplication.terminate(_:)), keyEquivalent: "q")
        application.submenu = menu
        root.addItem(application)

        let edit = NSMenuItem()
        let editMenu = NSMenu(title: words("编辑", "Edit"))
        editMenu.addItem(withTitle: words("撤销", "Undo"), action: Selector(("undo:")), keyEquivalent: "z")
        let redo = editMenu.addItem(withTitle: words("重做", "Redo"), action: Selector(("redo:")), keyEquivalent: "z")
        redo.keyEquivalentModifierMask = [.command, .shift]
        editMenu.addItem(.separator())
        editMenu.addItem(withTitle: words("剪切", "Cut"), action: #selector(NSText.cut(_:)), keyEquivalent: "x")
        editMenu.addItem(withTitle: words("复制", "Copy"), action: #selector(NSText.copy(_:)), keyEquivalent: "c")
        editMenu.addItem(withTitle: words("粘贴", "Paste"), action: #selector(NSText.paste(_:)), keyEquivalent: "v")
        editMenu.addItem(withTitle: words("全选", "Select All"), action: #selector(NSText.selectAll(_:)), keyEquivalent: "a")
        editMenu.addItem(.separator())
        let find = editMenu.addItem(withTitle: words("查找", "Find"), action: #selector(findText), keyEquivalent: "f")
        find.target = self
        edit.submenu = editMenu
        root.addItem(edit)

        let view = NSMenuItem()
        let viewMenu = NSMenu(title: words("视图", "View"))
        let larger = viewMenu.addItem(withTitle: words("放大页面", "Zoom In"), action: #selector(zoomIn), keyEquivalent: "=")
        larger.target = self
        let plus = viewMenu.addItem(withTitle: larger.title, action: #selector(zoomIn), keyEquivalent: "+")
        plus.target = self
        plus.isHidden = true
        plus.allowsKeyEquivalentWhenHidden = true
        let smaller = viewMenu.addItem(withTitle: words("缩小页面", "Zoom Out"), action: #selector(zoomOut), keyEquivalent: "-")
        smaller.target = self
        let reset = viewMenu.addItem(withTitle: words("实际大小", "Actual Size"), action: #selector(actualSize), keyEquivalent: "0")
        reset.target = self
        viewMenu.addItem(.separator())
        let restart = viewMenu.addItem(withTitle: words("刷新当前页面", "Reload Page"), action: #selector(reload), keyEquivalent: "r")
        restart.target = self
        let open = viewMenu.addItem(withTitle: words("在浏览器中打开", "Open in Browser"), action: #selector(openBrowser), keyEquivalent: "")
        open.target = self
        view.submenu = viewMenu
        root.addItem(view)

        let windows = NSMenuItem()
        let windowsMenu = NSMenu(title: words("窗口", "Window"))
        windowsMenu.addItem(withTitle: words("关闭窗口", "Close Window"), action: #selector(NSWindow.performClose(_:)), keyEquivalent: "w")
        windowsMenu.addItem(withTitle: words("最小化", "Minimize"), action: #selector(NSWindow.performMiniaturize(_:)), keyEquivalent: "m")
        windowsMenu.addItem(withTitle: words("缩放窗口", "Zoom Window"), action: #selector(NSWindow.performZoom(_:)), keyEquivalent: "")
        windows.submenu = windowsMenu
        root.addItem(windows)
        NSApp.windowsMenu = windowsMenu
    }

    private func setZoom(_ value: CGFloat?) {
        guard let value, let web else { return }
        web.pageZoom = value
        UserDefaults.standard.set(Double(value), forKey: "ArchivePageZoom")
    }

    @objc private func zoomIn() {
        guard let web else { return }
        setZoom(zoomSteps.first { $0 > web.pageZoom + 0.001 })
    }

    @objc private func zoomOut() {
        guard let web else { return }
        setZoom(zoomSteps.last { $0 < web.pageZoom - 0.001 })
    }

    @objc private func actualSize() { setZoom(1) }

    @objc private func showAbout() {
        NSApp.orderFrontStandardAboutPanel(options: [.applicationName: productName])
    }

    @objc private func findText() {
        web?.evaluateJavaScript("window.archiveFocusFind && window.archiveFocusFind()")
    }

    @objc private func reload() {
        guard let web else { return }
        let address = web.url.flatMap { isLocal($0) ? $0 : nil } ?? skyURL
        web.load(URLRequest(url: address, cachePolicy: .reloadIgnoringLocalCacheData, timeoutInterval: 8))
    }

    @objc private func openBrowser() {
        NSWorkspace.shared.open(web?.url.flatMap { isLocal($0) ? $0 : nil } ?? localURL)
    }

    private func isLocal(_ url: URL) -> Bool {
        url.scheme == "http" && url.host == "127.0.0.1" && url.port == 8769
    }

    func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction,
                 decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
        guard let url = action.request.url else {
            decisionHandler(.cancel)
            return
        }
        if isLocal(url) || url.absoluteString == "about:blank" {
            if action.targetFrame == nil && isLocal(url) { webView.load(URLRequest(url: url)) }
            decisionHandler(.allow)
        } else {
            if action.navigationType == .linkActivated, ["https", "http", "obsidian", "codex"].contains(url.scheme ?? "") {
                NSWorkspace.shared.open(url)
            }
            decisionHandler(.cancel)
        }
    }

    func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
        if let url = webView.url, isLocal(url) {
            launchFailures = 0
            webView.evaluateJavaScript("Boolean(document.querySelector('.shell'))") { result, _ in
                if result as? Bool == true { logger.notice("Workspace loaded in WebKit") }
            }
        }
    }

    func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error) {
        guard (error as NSError).code != NSURLErrorCancelled else { return }
        let delays = [0.4, 0.9, 1.7, 3.0, 4.5]
        if launchFailures < delays.count {
            let delay = delays[launchFailures]
            launchFailures += 1
            DispatchQueue.main.asyncAfter(deadline: .now() + delay) { [weak self] in self?.reload() }
            return
        }
        let title = words("同步服务暂时未连接", "Local service unavailable")
        let hint = words("请在「视图」菜单选择「刷新当前页面」。", "Choose Reload Page from the View menu.")
        webView.loadHTMLString("<meta charset=utf-8><style>body{font:16px -apple-system;padding:60px;background:#f7f7f8;color:#222}</style><h2>\(title)</h2><p>\(hint)</p>", baseURL: nil)
        logger.error("Workspace connection failed: \(String(describing: error), privacy: .private)")
    }

    func webView(_ webView: WKWebView, runJavaScriptConfirmPanelWithMessage message: String,
                 initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping (Bool) -> Void) {
        guard let window else { completionHandler(false); return }
        let alert = NSAlert()
        alert.messageText = message
        alert.addButton(withTitle: words("确认", "Confirm"))
        alert.addButton(withTitle: words("取消", "Cancel"))
        alert.beginSheetModal(for: window) { response in completionHandler(response == .alertFirstButtonReturn) }
    }

    func webView(_ webView: WKWebView, runOpenPanelWith parameters: WKOpenPanelParameters,
                 initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping ([URL]?) -> Void) {
        guard let window else { completionHandler(nil); return }
        let panel = NSOpenPanel()
        panel.allowedContentTypes = [.json]
        panel.allowsMultipleSelection = false
        panel.canChooseDirectories = false
        panel.beginSheetModal(for: window) { response in completionHandler(response == .OK ? panel.urls : nil) }
    }

    func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage) {
        guard message.frameInfo.isMainFrame,
              let url = message.frameInfo.request.url, isLocal(url),
              let text = message.body as? String else { return }
        if message.name == "appearance", ["dark", "light"].contains(text) {
            window?.appearance = NSAppearance(named: text == "dark" ? .darkAqua : .aqua)
            return
        }
        if message.name == "language", ["zh", "zh-Hant", "en"].contains(text),
           UserDefaults.standard.string(forKey: "ArchiveLanguage") != text {
            UserDefaults.standard.set(text, forKey: "ArchiveLanguage")
            window?.title = productName
            configureMenu()
            return
        }
        guard message.name == "clipboard", text.utf8.count <= 32 * 1024 * 1024 else { return }
        NSPasteboard.general.clearContents()
        NSPasteboard.general.setString(text, forType: .string)
    }

    func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage,
                               replyHandler: @escaping (Any?, String?) -> Void) {
        guard message.frameInfo.isMainFrame, let url = message.frameInfo.request.url, isLocal(url), let window else {
            replyHandler(nil, "Local window required")
            return
        }
        if message.name == "pickLocalFiles", let mode = message.body as? String, ["folder", "files", "bind"].contains(mode) {
            let panel = NSOpenPanel()
            panel.canChooseDirectories = mode == "folder"
            panel.canChooseFiles = mode != "folder"
            panel.allowsMultipleSelection = mode == "files"
            panel.beginSheetModal(for: window) { result in
                replyHandler(result == .OK ? panel.urls.map { $0.path } : [], nil)
            }
            return
        }
        guard message.name == "saveExport", let options = message.body as? [String: Any],
              let token = options["token"] as? String, let proposed = options["name"] as? String,
              let body = options["body"] as? [String: Any], let format = body["format"] as? String,
              ["txt", "md", "html", "docx", "pdf"].contains(format),
              let json = try? JSONSerialization.data(withJSONObject: body) else {
            replyHandler(nil, words("导出参数无效", "Invalid export options"))
            return
        }
        let panel = NSSavePanel()
        panel.nameFieldStringValue = (proposed as NSString).lastPathComponent
        panel.canCreateDirectories = true
        if let type = UTType(filenameExtension: format) { panel.allowedContentTypes = [type] }
        let failure = words("导出失败，请重新生成文件。", "Export failed. Try creating the file again.")
        panel.beginSheetModal(for: window) { result in
            guard result == .OK, let destination = panel.url else { replyHandler(false, nil); return }
            var request = URLRequest(url: localURL.appendingPathComponent("api/export"))
            request.httpMethod = "POST"
            request.timeoutInterval = 90
            request.setValue("application/json", forHTTPHeaderField: "Content-Type")
            request.setValue(token, forHTTPHeaderField: "X-Knowledge-Token")
            request.httpBody = json
            URLSession.shared.dataTask(with: request) { data, response, _ in
                var errorText: String?
                if let data, (response as? HTTPURLResponse)?.statusCode == 200 {
                    do { try data.write(to: destination, options: .atomic) } catch { errorText = error.localizedDescription }
                } else {
                    let info = data.flatMap { try? JSONSerialization.jsonObject(with: $0) } as? [String: Any]
                    errorText = info?["error"] as? String ?? failure
                }
                let problem = errorText
                DispatchQueue.main.async { replyHandler(problem == nil ? true : nil, problem) }
            }.resume()
        }
    }
}

private extension Optional where Wrapped == String {
    var orEmpty: String { self ?? "" }
}

let app = NSApplication.shared
let delegate = Desktop()
app.delegate = delegate
app.run()
