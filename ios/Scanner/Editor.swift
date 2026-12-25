import SwiftUI
import WebKit

struct EditorRequest: Identifiable {
    let id = UUID()
    let draft: ScanDraft?
}

struct Editor: View {
    let request: EditorRequest
    @Environment(\.dismiss) private var dismiss
    @State private var failed = false
    @State private var reload = UUID()

    var body: some View {
        if failed {
            VStack(spacing: 16) {
                Text("편집기를 열 수 없어요.")
                Button("다시 열기") { reload = UUID(); failed = false }
                Button("스캐너로 돌아가기") { dismiss() }
            }
        } else {
            EditorWebView(draft: request.draft, failed: $failed, close: { dismiss() }).id(reload)
        }
    }
}

private struct EditorWebView: UIViewRepresentable {
    let draft: ScanDraft?
    @Binding var failed: Bool
    let close: () -> Void
    static let entry = URL(string: "noahbom://editor/index.html")!

    func makeCoordinator() -> Coordinator { Coordinator(self) }

    func makeUIView(context: Context) -> WKWebView {
        let config = WKWebViewConfiguration()
        config.setURLSchemeHandler(context.coordinator, forURLScheme: "noahbom")
        config.userContentController.addScriptMessageHandler(context.coordinator, contentWorld: .page, name: "noahScan")
        let view = WKWebView(frame: .zero, configuration: config)
        view.navigationDelegate = context.coordinator
        view.load(URLRequest(url: Self.entry))
        // 모듈이나 저장소 초기화가 실패해 빈 화면으로 남는 경우에도 나갈 수 있다.
        DispatchQueue.main.asyncAfter(deadline: .now() + 15) { [weak bridge = context.coordinator] in
            guard let bridge, !bridge.ready else { return }
            bridge.owner.failed = true
        }
        return view
    }

    func updateUIView(_ view: WKWebView, context: Context) {}

    static func dismantleUIView(_ view: WKWebView, coordinator: Coordinator) {
        view.configuration.userContentController.removeScriptMessageHandler(forName: "noahScan", contentWorld: .page)
        view.navigationDelegate = nil
        view.stopLoading()
    }

    final class Coordinator: NSObject, WKNavigationDelegate, WKURLSchemeHandler, WKScriptMessageHandlerWithReply {
        let owner: EditorWebView
        var ready = false
        private var sentID: String?
        init(_ owner: EditorWebView) { self.owner = owner }

        private func trusted(_ url: URL?) -> Bool {
            guard let url else { return false }
            return url.absoluteString.split(separator: "#", maxSplits: 1).first.map(String.init) == EditorWebView.entry.absoluteString
        }

        func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction,
                     decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
            decisionHandler(action.targetFrame?.isMainFrame == true && trusted(action.request.url) ? .allow : .cancel)
        }

        func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage,
                                   replyHandler: @escaping (Any?, String?) -> Void) {
            guard message.frameInfo.isMainFrame, trusted(message.frameInfo.request.url),
                  let body = message.body as? [String: String] else {
                replyHandler(nil, "허용되지 않은 요청이에요."); return
            }
            do {
                switch body["type"] {
                case "close":
                    replyHandler(true, nil)
                    owner.close()
                case "ready":
                    ready = true
                    guard let draft = owner.draft, draft.exists else { replyHandler(NSNull(), nil); return }
                    let payload = try draft.read()
                    sentID = payload["scanId"] as? String
                    replyHandler(payload, nil)
                case "saved":
                    guard let id = sentID, id == body["scanId"], let draft = owner.draft else {
                        replyHandler(nil, "스캔 번호가 달라요."); return
                    }
                    try draft.acknowledge(id)
                    sentID = nil
                    replyHandler(true, nil)
                default: replyHandler(nil, "알 수 없는 요청이에요.")
                }
            } catch { replyHandler(nil, "스캔 저장 상태를 확인할 수 없어요.") }
        }

        func webView(_ webView: WKWebView, start task: WKURLSchemeTask) {
            guard let url = task.request.url, url.host == "editor",
                  let root = Bundle.main.resourceURL?.appendingPathComponent("Web"),
                  let mime = ["html":"text/html", "css":"text/css", "js":"text/javascript",
                              "png":"image/png", "svg":"image/svg+xml", "woff":"font/woff",
                              "woff2":"font/woff2", "webp":"image/webp"][url.pathExtension] else {
                task.didFailWithError(URLError(.unsupportedURL)); return
            }
            let file = root.appendingPathComponent(url.path).standardizedFileURL
            guard file.path.hasPrefix(root.path + "/"),
                  let data = try? Data(contentsOf: file, options: .mappedIfSafe) else {
                task.didFailWithError(URLError(.fileDoesNotExist)); return
            }
            task.didReceive(URLResponse(url: url, mimeType: mime, expectedContentLength: data.count, textEncodingName: nil))
            task.didReceive(data)
            task.didFinish()
        }

        func webView(_ webView: WKWebView, stop task: WKURLSchemeTask) {}
        func webViewWebContentProcessDidTerminate(_ webView: WKWebView) { owner.failed = true }
        func webView(_ webView: WKWebView, didFail navigation: WKNavigation!, withError error: Error) { owner.failed = true }
        func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error) { owner.failed = true }
    }
}
