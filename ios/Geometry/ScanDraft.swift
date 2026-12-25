import Foundation

/// 한 번에 하나만 보관한다. 웹 저장이 끝나기 전에는 새 측정으로 덮어쓰지 않는다.
struct ScanDraft {
    let url: URL
    var exists: Bool { FileManager.default.fileExists(atPath: url.path) }

    func save(_ scan: ScanFile) throws {
        guard !exists else { throw CocoaError(.fileWriteFileExists) }
        try FileManager.default.createDirectory(at: url.deletingLastPathComponent(), withIntermediateDirectories: true)
        try JSONEncoder().encode(scan).write(to: url, options: [.atomic, .completeFileProtection])
    }

    func read() throws -> [String: Any] {
        guard let value = try JSONSerialization.jsonObject(with: Data(contentsOf: url)) as? [String: Any],
              value["scanId"] is String else { throw CocoaError(.fileReadCorruptFile) }
        return value
    }

    func acknowledge(_ id: String) throws {
        guard try read()["scanId"] as? String == id else { throw CocoaError(.fileReadCorruptFile) }
        try discard()
    }

    func discard() throws { try FileManager.default.removeItem(at: url) }
}
