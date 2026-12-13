import XCTest
@testable import NoahGeometry

final class GeometryTests: XCTestCase {
    private func sample(_ angle: Double = 0) -> [WallHit] {
        let dx = V(cos(angle), sin(angle))
        let dy = dx.clockwise
        let o = V(-2, 1)
        return [
            WallHit(point: o + dx, inward: dy),
            WallHit(point: o + dx * 3.2 + dy, inward: dx * -1),
            WallHit(point: o + dx + dy * 4, inward: dy * -1),
            WallHit(point: o + dy, inward: dx)
        ]
    }

    func testRotationAndTranslation() throws {
        for i in 0..<10 {
            let a = Double(i) * 0.6
            let frame = try RoomFrame(walls: sample(a))
            XCTAssertEqual(frame.size.width, 320, accuracy: 0.001)
            XCTAssertEqual(frame.size.depth, 400, accuracy: 0.001)
            let dx = V(cos(a), sin(a))
            let p = V(-2, 1) + dx * 0.74 + dx.clockwise * 0.6
            let desk = try frame.desk(a: p, b: p + dx * 1.2, c: p + dx * 1.2 - dx.clockwise * 0.6, height: 74)
            XCTAssertEqual(desk.x, 74, accuracy: 0.001)
            XCTAssertEqual(desk.y, 0, accuracy: 0.001)
            XCTAssertEqual(desk.width, 120, accuracy: 0.001)
            XCTAssertEqual(desk.depth, 60, accuracy: 0.001)
            XCTAssertEqual(desk.rotation, 0)
        }
    }

    func testAllDeskDirections() throws {
        let f = try RoomFrame(walls: sample())
        var along = V(1, 0)
        for i in 0...3 {
            let b = f.origin + V(1.6, 2)
            let a = b - along * 1.2
            let d = try f.desk(a: a, b: b, c: b - along.clockwise * 0.6, height: 74)
            XCTAssertEqual(d.rotation, i * 90)
            XCTAssertEqual(d.width, 120, accuracy: 0.001)
            XCTAssertEqual(d.depth, 60, accuracy: 0.001)
            along = along.clockwise
        }
    }

    func testCorrectsNoisyNormals() throws {
        var walls = sample()
        walls[0] = WallHit(point: walls[0].point, inward: V(-0.06, 1))
        walls[2] = WallHit(point: walls[2].point, inward: V(-0.06, -1))
        let f = try RoomFrame(walls: walls)
        XCTAssertGreaterThan(f.maxDeviation, 3)
        XCTAssertEqual(f.size.width, 320, accuracy: 0.001)
    }

    func testRejectBadWalls() {
        var walls = sample()
        XCTAssertThrowsError(try RoomFrame(walls: Array(walls.prefix(3))))
        walls[1] = walls[0]
        XCTAssertThrowsError(try RoomFrame(walls: walls))
        walls = sample()
        walls[3] = WallHit(point: walls[1].point, inward: V(1, 0))
        XCTAssertThrowsError(try RoomFrame(walls: walls))
    }

    func testRejectBadCorners() throws {
        let f = try RoomFrame(walls: sample())
        let a = f.origin + V(1, 1), b = a + V(1, 0)
        for c in [b, b + V(-1, -0.6), b + V(0, -2)] {
            XCTAssertThrowsError(try f.desk(a: a, b: b, c: c, height: 74))
        }
        XCTAssertThrowsError(try f.desk(a: a, b: a, c: b, height: 74))
        XCTAssertThrowsError(try f.desk(a: a, b: a + V(1, 1), c: a + V(1.5, 0.5), height: 74))
    }

    func testProjectRayOntoTable() throws {
        let p = try onTable(origin: V(1, 2), cameraY: 1.5, direction: V(0, -0.6), dy: -0.8, tableY: 0.7)
        XCTAssertEqual(p.z, 1.4, accuracy: 0.001)
        for dy in [-0.001, 0, 1] {
            XCTAssertThrowsError(try onTable(origin: V(0, 0), cameraY: 1, direction: V(1, 0), dy: dy, tableY: 0.7))
        }
    }

    func testWebContract() throws {
        let url = URL(fileURLWithPath: #filePath).deletingLastPathComponent()
            .appendingPathComponent("../../app/src/fixtures/scan.json")
        let expected = try JSONSerialization.jsonObject(with: Data(contentsOf: url)) as? NSDictionary
        let desk = ScannedDesk(x: 74, y: 0, width: 120, depth: 60, height: 74, rotation: 0)
        let scan = ScanFile(scanId: "demo-320-400", room: Dimensions(width: 320, depth: 400), furniture: [desk])
        let actual = try JSONSerialization.jsonObject(with: JSONEncoder().encode(scan)) as? NSDictionary
        XCTAssertNotNil(actual)
        XCTAssertEqual(actual, expected)
    }
}
