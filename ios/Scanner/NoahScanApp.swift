import SwiftUI
import RealityKit
import UniformTypeIdentifiers

@main
struct NoahScanApp: App {
    @AppStorage("noahbom.welcomeSeen") private var welcomeSeen = false

    var body: some Scene {
        WindowGroup {
            if welcomeSeen || ScannerView.hasDraft {
                ScannerView()
            } else {
                ScrollView {
                    VStack(spacing: 20) {
                        Text("놓아봄").font(.headline)
                        if let path = Bundle.main.path(forResource: "noa-wave", ofType: "png", inDirectory: "Web/noa"),
                           let image = UIImage(contentsOfFile: path) {
                            Image(uiImage: image).resizable().scaledToFit()
                                .frame(maxWidth: 210, maxHeight: 220).accessibilityHidden(true)
                        }
                        Text("반가워요! 저는 노아예요.").font(.title.bold())
                        Text("무거운 가구를 옮기기 전에 내 방 도면에 먼저 놓아 봐요. 방문이 잘 열리는지, 지나다닐 자리가 충분한지 함께 확인해 드릴게요.")
                        Text("카메라로 방을 재거나 직접 치수를 입력할 수 있어요.").foregroundStyle(.secondary)
                        Button("시작하기") { welcomeSeen = true }
                            .buttonStyle(.borderedProminent).controlSize(.large).tint(Color(red: 0.09, green: 0.38, blue: 0.31))
                    }
                    .multilineTextAlignment(.center).padding(28).frame(maxWidth: 480)
                }
                .defaultScrollAnchor(.center)
            }
        }
    }
}

private struct Camera: UIViewRepresentable {
    let view: ARView
    func makeUIView(context: Context) -> ARView { view }
    func updateUIView(_ uiView: ARView, context: Context) {}
}

private struct ScanDocument: FileDocument {
    static var readableContentTypes: [UTType] { [.json] }
    let data: Data
    init(_ file: ScanFile) throws {
        let encoder = JSONEncoder()
        encoder.outputFormatting = [.prettyPrinted, .sortedKeys]
        data = try encoder.encode(file)
    }
    init(configuration: ReadConfiguration) throws {
        guard let data = configuration.file.regularFileContents else { throw CocoaError(.fileReadCorruptFile) }
        self.data = data
    }
    func fileWrapper(configuration: WriteConfiguration) throws -> FileWrapper {
        FileWrapper(regularFileWithContents: data)
    }
}

private struct MiniPlan: View {
    let frame: RoomFrame
    let corners: [V]
    let desk: ScannedDesk?

    var body: some View {
        Canvas { ctx, size in
            let s = min(size.width / frame.size.width, size.height / frame.size.depth)
            let w = s * frame.size.width, h = s * frame.size.depth
            ctx.translateBy(x: (size.width - w) / 2, y: (size.height - h) / 2)
            let floor = Path(CGRect(x: 0, y: 0, width: w, height: h))
            ctx.fill(floor, with: .color(.white))
            ctx.stroke(floor, with: .color(.orange), lineWidth: 3)
            if let desk {
                let side = desk.rotation % 180 != 0
                let rect = CGRect(x: desk.x * s, y: desk.y * s,
                                  width: (side ? desk.depth : desk.width) * s,
                                  height: (side ? desk.width : desk.depth) * s)
                ctx.fill(Path(rect), with: .color(.indigo))
            }
            for corner in corners {
                let point = frame.project(corner)
                let dot = CGRect(x: point.x * s - 3, y: point.z * s - 3, width: 6, height: 6)
                ctx.fill(Path(ellipseIn: dot), with: .color(.orange))
            }
        }
        .frame(width: 98, height: 98)
    }
}

private struct ScannerView: View {
    @StateObject private var scan = Capture()
    @Environment(\.scenePhase) private var phase
    @State private var document: ScanDocument?
    @State private var exporting = false
    @State private var status = ""
    @State private var requested = false
    @State private var confirmReset = false
    private static let draft = ScanDraft(url: URL.applicationSupportDirectory.appendingPathComponent("pending-scan.json"))
    static var hasDraft: Bool { draft.exists }
    @State private var pending = ScannerView.hasDraft
    @State private var editor: EditorRequest?
    @State private var confirmDiscard = false

    var body: some View {
        Group {
            if let camera = scan.view {
                VStack(spacing: 12) {
                    HStack {
                        Text("놓아봄  /  내 방 스캔").bold()
                        Spacer()
                        Button("다시 시작") { confirmReset = true }
                    }
                    ProgressView(value: Double(scan.step), total: 8)
                    Text(scan.prompt).font(.title3.bold())
                    ZStack {
                        Camera(view: camera)
                        Image(systemName: "plus.circle")
                            .font(.largeTitle).foregroundStyle(.white).shadow(radius: 2)
                            .allowsHitTesting(false)
                    }
                    .frame(maxWidth: .infinity, maxHeight: .infinity)
                    .clipped()
                    .overlay(alignment: .topTrailing) {
                        if let frame = scan.frame {
                            MiniPlan(frame: frame, corners: scan.corners, desk: scan.desk)
                                .padding(8).background(.black.opacity(0.55), in: RoundedRectangle(cornerRadius: 12))
                                .padding(8)
                        }
                    }
                    .clipShape(RoundedRectangle(cornerRadius: 18))
                    if let frame = scan.frame {
                        Text("방 약 \(Int(frame.size.width.rounded())) × \(Int(frame.size.depth.rounded())) cm · \(scan.roomSeconds ?? 0, specifier: "%.1f")초")
                        Text("벽 방향 보정 최대 \(frame.maxDeviation, specifier: "%.1f")°").font(.caption)
                    }
                    if let d = scan.desk {
                        Text("책상 약 \(Int(d.width.rounded())) × \(Int(d.depth.rounded())) cm · 높이 \(Int(d.height.rounded())) cm · \(scan.deskSeconds ?? 0, specifier: "%.1f")초")
                    }
                    Text("추적 끊김 \(scan.trackingLosses)회 · 취소 및 실패 \(scan.retries)회")
                        .font(.caption).foregroundStyle(.secondary)
                    Text(scan.problem ?? guidance).font(.callout).multilineTextAlignment(.center)
                    if !status.isEmpty { Text(status).font(.caption) }
                    HStack {
                        Button("한 점 취소") { scan.undo(); status = "" }
                            .disabled(scan.step == 0 || scan.interrupted)
                        if scan.step < 8 {
                            Button("가운데 짚기") { scan.capture(); status = "" }
                                .buttonStyle(.borderedProminent).disabled(scan.interrupted)
                        }
                    }.controlSize(.large)
                    if let file = scan.output {
                        Button(scan.desk == nil ? "방만 저장하고 편집" : "방과 책상 저장하고 편집") {
                            do {
                                try Self.draft.save(file)
                                pending = true
                                scan.finish()
                                status = ""
                                editor = EditorRequest(draft: Self.draft)
                            } catch { status = "측정값을 저장하지 못했어요. 저장 공간을 확인해 주세요." }
                        }.buttonStyle(.borderedProminent).controlSize(.large)
                        Button(scan.desk == nil ? "방만 파일로 저장" : "방과 책상을 파일로 저장") {
                            do {
                                document = try ScanDocument(file)
                                exporting = true
                            } catch { status = error.localizedDescription }
                        }.buttonStyle(.bordered)
                    }
                }
                .padding()
                .confirmationDialog("지금 측정한 점을 지울까요?", isPresented: $confirmReset) {
                    Button("다시 시작", role: .destructive) { scan.restart(); status = "" }
                }
            } else {
                VStack(spacing: 20) {
                    Image(systemName: "viewfinder").font(.largeTitle)
                    Text("내 방을 모형으로 옮겨 볼까요?").font(.title2.bold())
                    Text("바닥, 벽 네 면, 책상 상판을 차례로 짚어요. 주변을 살피며 움직여 주세요.")
                    Text("영상은 기기에서만 처리해요. 사진과 동영상은 저장하지 않아요. 편집을 시작하면 방 치수와 책상 정보가 이 iPhone에 저장돼요.")
                    if let message = scan.unavailable { Text(message).foregroundStyle(.secondary) }
                    if pending {
                        Button("저장 중이던 방 이어서 열기") { editor = EditorRequest(draft: Self.draft) }
                            .buttonStyle(.borderedProminent)
                        Button("스캔 초안 삭제", role: .destructive) { confirmDiscard = true }
                            .confirmationDialog("아직 옮기지 못한 측정값을 삭제할까요?", isPresented: $confirmDiscard) {
                                Button("초안 삭제", role: .destructive) {
                                    do { try Self.draft.discard(); pending = false; status = "" }
                                    catch { status = "초안을 삭제하지 못했어요." }
                                }
                            }
                    } else {
                        Button("카메라로 시작하기") { requested = true }
                            .buttonStyle(.borderedProminent).disabled(requested)
                    }
                    Button("직접 입력하거나 저장한 방 열기") { editor = EditorRequest(draft: nil) }.disabled(requested)
                    if !status.isEmpty { Text(status).font(.caption) }
                }.padding(28)
                .task(id: requested) {
                    if requested { await scan.start(); requested = false }
                }
            }
        }
        .fullScreenCover(item: $editor, onDismiss: { pending = Self.draft.exists }) { request in
            Editor(request: request)
        }
        .tint(.indigo)
        .overlay {
            if phase != .active { Color(.systemBackground).ignoresSafeArea() }
        }
        .onChange(of: phase) { _, value in
            if value == .background { scan.pause() }
        }
        .fileExporter(isPresented: $exporting, document: document, contentType: .json,
                      defaultFilename: "noahbom-scan") { result in
            switch result {
            case .success: status = "저장했어요. 놓아봄 웹에서 스캔 파일을 열어 주세요."
            case .failure(let error): status = error.localizedDescription
            }
        }
    }

    private var guidance: String {
        if scan.desk != nil { return "스캔 추정값이에요. 위치와 앞뒤를 확인해 주세요." }
        if !scan.tracking.isEmpty { return scan.tracking }
        if scan.step == 0 { return "화면 가운데 표시를 바닥에 맞춰 주세요." }
        if scan.step <= 4 { return "가구 위로 드러난 벽을 짚어도 돼요. 첫 벽이 도면 위쪽이에요." }
        return "앉는 쪽에서 상판을 내려다보세요. 어려우면 방만 저장할 수 있어요."
    }
}
