import Foundation

// ARKit world coordinates in metres. Gravity points down the Y axis.
// In plan view, right is +x, down is +z before alignment to the first wall.
struct V {
    let x: Double
    let z: Double
    init(_ x: Double, _ z: Double) { self.x = x; self.z = z }
    static func + (a: V, b: V) -> V { V(a.x + b.x, a.z + b.z) }
    static func - (a: V, b: V) -> V { V(a.x - b.x, a.z - b.z) }
    static func * (a: V, s: Double) -> V { V(a.x * s, a.z * s) }
    func dot(_ b: V) -> Double { x * b.x + z * b.z }
    var length: Double { hypot(x, z) }
    var clockwise: V { V(-z, x) }
    func unit() throws -> V {
        guard length.isFinite, length > 0.001 else { throw ScanError("방향을 구할 수 없어요. 다시 짚어 주세요.") }
        return self * (1 / length)
    }
}

struct ScanError: LocalizedError {
    let message: String
    init(_ message: String) { self.message = message }
    var errorDescription: String? { message }
}

struct WallHit {
    let point: V
    let inward: V
}

struct Dimensions: Encodable {
    let width, depth: Double
}

struct ScannedDesk: Encodable {
    let id = "desk-1"
    let kind = "desk"
    let x, y, width, depth, height: Double
    let rotation: Int
}

struct ScanFile: Encodable {
    let schemaVersion = 1
    let unit = "cm"
    let source = "ar"
    let scanId: String
    let room: Dimensions
    let furniture: [ScannedDesk]
}

// Output is a rectangle, not the camera trajectory or the wall observations.
struct RoomFrame {
    let origin, right, down: V
    let size: Dimensions
    let maxDeviation: Double

    // Undo successive quarter turns to average the four inward unit normals.
    // Reject repeated surfaces and outliers before constraining them to 90°.
    static func axis(_ walls: [WallHit]) throws -> (down: V, deviation: Double) {
        guard (1...4).contains(walls.count) else { throw ScanError("벽 네 면을 순서대로 짚어 주세요.") }
        let directions = try walls.enumerated().map { index, wall -> V in
            var n = try wall.inward.unit()
            for _ in 0..<index { n = n.clockwise * -1 }
            return n
        }
        let down = try directions.reduce(V(0, 0), +).unit()
        let deviation = directions.map { acos(min(1, max(-1, down.dot($0)))) }.max()!
        guard deviation <= 12 * .pi / 180 else {
            throw ScanError("벽 방향이 맞지 않아요. 오른쪽으로 돌아 다음 벽을 짚어 주세요.")
        }
        return (down, deviation * 180 / .pi)
    }

    init(walls: [WallHit]) throws {
        guard walls.count == 4 else { throw ScanError("벽 네 면이 필요해요.") }
        let fit = try Self.axis(walls)
        let dy = fit.down, dx = dy.clockwise * -1
        let width = (walls[1].point - walls[3].point).dot(dx) * 100
        let depth = (walls[2].point - walls[0].point).dot(dy) * 100
        guard (150...1000).contains(width), (150...1000).contains(depth) else {
            throw ScanError("벽 사이 거리가 편집 범위(1.5~10m)를 벗어나요. 벽을 확인해 주세요.")
        }
        origin = dx * walls[3].point.dot(dx) + dy * walls[0].point.dot(dy)
        size = Dimensions(width: width, depth: depth)
        right = dx
        down = dy
        maxDeviation = fit.deviation
    }

    func project(_ point: V) -> V {
        let d = point - origin
        return V(d.dot(right) * 100, d.dot(down) * 100)
    }

    // A and B are the front corners, C is behind B on the same horizontal plane.
    func desk(a: V, b: V, c: V, height: Double) throws -> ScannedDesk {
        let p = project(a), q = project(b), r = project(c)
        let edge = q - p
        let back = r - q
        let along = try edge.unit()
        let normal = along.clockwise
        let signedDepth = back.dot(normal)
        let depth = abs(signedDepth)
        let width = edge.length
        guard (30...400).contains(width), (20...200).contains(depth), (30...150).contains(height),
              abs(back.dot(along)) <= depth * 0.2 else {
            throw ScanError("상판 앞쪽 두 점과 두 번째 점 바로 뒤 모서리를 확인해 주세요.")
        }
        let facing = normal * (signedDepth > 0 ? -1 : 1)
        let directions = [V(0, 1), V(-1, 0), V(0, -1), V(1, 0)]
        guard let turn = directions.firstIndex(where: { facing.dot($0) >= cos(12 * .pi / 180) }) else {
            throw ScanError("비스듬한 책상이에요. 방만 저장한 뒤 편집기에서 직접 놓아 주세요.")
        }
        let center = (p + q + normal * signedDepth) * 0.5
        let w = turn.isMultiple(of: 2) ? width : depth
        let h = turn.isMultiple(of: 2) ? depth : width
        let x = center.x - w / 2, y = center.z - h / 2
        guard x >= -0.001, y >= -0.001, x + w <= size.width + 0.001, y + h <= size.depth + 0.001 else {
            throw ScanError("책상이 벽을 넘어가요. 상판을 다시 짚거나 방만 저장해 주세요.")
        }
        return ScannedDesk(x: max(0, x), y: max(0, y), width: width, depth: depth,
                           height: height, rotation: 90 * turn)
    }
}

// The other two taps use the same tabletop, even above empty space at its edge.
func onTable(origin: V, cameraY: Double, direction: V, dy: Double, tableY: Double) throws -> V {
    guard dy < -0.1, cameraY > tableY else {
        throw ScanError("상판이 위에서 보이도록 휴대폰을 들어 주세요.")
    }
    let distance = (tableY - cameraY) / dy
    guard distance < 5 else { throw ScanError("책상에 조금 더 가까이 다가가 주세요.") }
    return origin + direction * distance
}
