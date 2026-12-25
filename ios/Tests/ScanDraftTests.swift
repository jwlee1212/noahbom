import XCTest
@testable import NoahGeometry

final class ScanDraftTests: XCTestCase {
    func testRelaunchAndAcknowledgement() throws {
        let url = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
        defer { try? FileManager.default.removeItem(at: url) }
        let file = ScanFile(scanId: "first", room: Dimensions(width: 320, depth: 400), furniture: [])
        try ScanDraft(url: url).save(file)
        let draft = ScanDraft(url: url)
        XCTAssertThrowsError(try draft.save(file))
        XCTAssertThrowsError(try draft.acknowledge("wrong"))
        XCTAssertEqual(try draft.read()["scanId"] as? String, "first")
        try draft.acknowledge("first")
        XCTAssertFalse(draft.exists)
    }
}
