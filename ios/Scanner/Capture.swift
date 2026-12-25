import ARKit
import RealityKit
import AVFoundation
import SwiftUI

@MainActor
final class Capture: NSObject, ObservableObject, ARSessionDelegate {
    @Published private(set) var view: ARView?
    @Published private(set) var unavailable: String?
    @Published private(set) var problem: String?
    @Published private(set) var tracking = "바닥과 주변 물건이 함께 보이게 천천히 움직여 주세요."
    @Published private(set) var floor: Double?
    @Published private(set) var walls: [WallHit] = []
    @Published private(set) var frame: RoomFrame?
    @Published private(set) var corners: [V] = []
    @Published private(set) var desk: ScannedDesk?
    @Published private(set) var roomSeconds: Double?
    @Published private(set) var deskSeconds: Double?
    @Published private(set) var interrupted = false
    @Published private(set) var trackingLosses = 0
    @Published private(set) var retries = 0
    private var tableY = 0.0
    private var started = 0.0
    private var roomFinished = 0.0
    private var id = UUID().uuidString

    var step: Int { (floor == nil ? 0 : 1) + walls.count + corners.count }
    var prompt: String {
        ["바닥을 짚어 주세요", "첫 벽을 정해 주세요", "오른쪽으로 돌아 두 번째 벽",
         "다시 오른쪽, 세 번째 벽", "마지막 네 번째 벽", "상판 앞쪽 왼쪽 끝",
         "상판 앞쪽 오른쪽 끝", "상판 뒤쪽 오른쪽 끝", "모형 방이 완성됐어요"][step]
    }
    var output: ScanFile? {
        guard let frame else { return nil }
        return ScanFile(scanId: id, room: frame.size, furniture: desk.map { [$0] } ?? [])
    }

    func start() async {
        guard ARWorldTrackingConfiguration.isSupported else {
            unavailable = "이 기기에서는 공간을 추적할 수 없어요. 웹에서 직접 방을 만들어 주세요."
            return
        }
        guard await AVCaptureDevice.requestAccess(for: .video) else {
            unavailable = "설정에서 카메라를 허용하거나, 웹에서 직접 방을 만들어 주세요."
            return
        }
        guard !Task.isCancelled else { return }
        let camera = ARView(frame: .zero, cameraMode: .ar, automaticallyConfigureSession: false)
        view = camera
        camera.session.delegate = self
        restart()
    }

    func restart() {
        floor = nil
        walls = []
        frame = nil
        corners = []
        desk = nil
        roomSeconds = nil
        deskSeconds = nil
        id = UUID().uuidString
        problem = nil
        interrupted = false
        trackingLosses = 0
        retries = 0
        tracking = "주변과 바닥이 함께 보이게 천천히 움직여 주세요."
        let config = ARWorldTrackingConfiguration()
        config.worldAlignment = .gravity
        config.planeDetection = [.horizontal, .vertical]
        started = ProcessInfo.processInfo.systemUptime
        view?.session.run(config, options: [.resetTracking, .removeExistingAnchors])
    }

    func finish() {
        view?.session.delegate = nil
        view?.session.pause()
        view = nil
    }

    func pause() {
        guard view != nil else { return }
        interrupted = true
        view?.session.pause()
        problem = "추적이 중단됐어요. 완성한 방은 저장할 수 있어요. 더 측정하려면 다시 시작해 주세요."
    }

    nonisolated func session(_ session: ARSession, cameraDidChangeTrackingState camera: ARCamera) {
        let text: String
        switch camera.trackingState {
        case .normal: text = ""
        case .limited(.excessiveMotion): text = "조금 더 천천히 움직여 주세요."
        case .limited(.insufficientFeatures): text = "밝은 곳에서 물건과 벽의 경계를 비춰 주세요."
        case .limited(.relocalizing): text = "방금 비췄던 곳을 다시 보여 주세요."
        default: text = "카메라가 주변을 파악하고 있어요."
        }
        Task { @MainActor in
            if self.tracking.isEmpty && !text.isEmpty { self.trackingLosses += 1 }
            self.tracking = text
        }
    }

    nonisolated func sessionWasInterrupted(_ session: ARSession) {
        Task { @MainActor in self.pause() }
    }

    nonisolated func session(_ session: ARSession, didFailWithError error: Error) {
        Task { @MainActor in self.pause() }
    }

    func undo() {
        guard step > 0 else { return }
        retries += 1
        problem = nil
        id = UUID().uuidString
        if !corners.isEmpty {
            corners.removeLast()
            desk = nil
            deskSeconds = nil
        } else if !walls.isEmpty {
            walls.removeLast()
            frame = nil
            roomSeconds = nil
        } else {
            floor = nil
        }
    }

    func capture() {
        guard let view, !interrupted, step < 8 else { return }
        guard let current = view.session.currentFrame, case .normal = current.camera.trackingState else {
            retries += 1
            problem = "추적이 안정되면 다시 짚어 주세요."
            return
        }
        let target = CGPoint(x: view.bounds.midX, y: view.bounds.midY)
        let now = ProcessInfo.processInfo.systemUptime
        do {
            if corners.isEmpty {
                let wall = (1...4).contains(step)
                guard let hit = view.raycast(from: target, allowing: .existingPlaneGeometry,
                                             alignment: wall ? .vertical : .horizontal).first,
                      let plane = hit.anchor as? ARPlaneAnchor else {
                    throw ScanError("아직 면이 잡히지 않았어요. 다른 각도에서도 비춰 주세요.")
                }
                let p = hit.worldTransform.columns.3
                let point = V(Double(p.x), Double(p.z))
                if let floor {
                    if wall {
                        let axis = plane.transform.columns.1
                        let n = try V(Double(axis.x), Double(axis.z)).unit()
                        let eye = current.camera.transform.columns.3
                        let toCamera = V(Double(eye.x), Double(eye.z)) - point
                        guard abs(n.dot(try toCamera.unit())) > 0.2 else {
                            throw ScanError("벽을 좀 더 정면에서 비춰 주세요.")
                        }
                        let next = walls + [WallHit(point: point, inward: n.dot(toCamera) < 0 ? n * -1 : n)]
                        _ = try RoomFrame.axis(next)
                        if next.count == 4 {
                            frame = try RoomFrame(walls: next)
                            roomFinished = now
                            roomSeconds = now - started
                        }
                        walls = next
                    } else {
                        let height = (Double(p.y) - floor) * 100
                        guard (30...150).contains(height) else {
                            throw ScanError("상판 높이를 확인해 주세요. 바닥을 잘못 짚었다면 다시 시작해 주세요.")
                        }
                        tableY = Double(p.y)
                        corners.append(point)
                    }
                } else {
                    self.floor = Double(p.y)
                }
            } else if let frame, let floor, let ray = view.ray(through: target) {
                let p = try onTable(origin: V(Double(ray.origin.x), Double(ray.origin.z)),
                                    cameraY: Double(ray.origin.y),
                                    direction: V(Double(ray.direction.x), Double(ray.direction.z)),
                                    dy: Double(ray.direction.y), tableY: tableY)
                if corners.count == 1 && (p - corners[0]).length < 0.3 {
                    throw ScanError("반대쪽 앞 모서리를 짚어 주세요.")
                }
                if corners.count == 2 {
                    desk = try frame.desk(a: corners[0], b: corners[1], c: p, height: (tableY - floor) * 100)
                    deskSeconds = now - roomFinished
                }
                corners.append(p)
            } else {
                throw ScanError("카메라 방향을 다시 확인해 주세요.")
            }
            id = UUID().uuidString
            problem = nil
        } catch {
            retries += 1
            problem = error.localizedDescription
        }
    }
}
