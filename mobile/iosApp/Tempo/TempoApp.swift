import ImageIO
import PhotosUI
import Security
import SwiftUI
import TempoShared
import UIKit
import UniformTypeIdentifiers

@main
struct TempoMobileApp: App {
    @State private var host = TempoHost(
        serverHost: Bundle.main.object(forInfoDictionaryKey: "TempoServerHost") as? String ?? "",
        showcase: (Bundle.main.object(forInfoDictionaryKey: "TempoShowcase") as? String) == "YES",
        readSession: SessionKeychain.read,
        writeSession: { origin, token in KotlinBoolean(value: SessionKeychain.write(origin, token)) },
        readDraft: ReportDraftFiles.read,
        writeDraft: { name, text in KotlinBoolean(value: ReportDraftFiles.write(name, text)) },
        listDrafts: ReportDraftFiles.names
    )
    @State private var photoRequest: ReportPhotoRequest?

    var body: some Scene {
        WindowGroup {
            TempoContent(host: host)
                // Compose applies system and keyboard insets inside the hosted view.
                .ignoresSafeArea(.all)
                .preferredColorScheme(.dark)
                .onAppear {
                    host.setPhotoPicker { id, limit in
                        photoRequest = ReportPhotoRequest(id: id.int32Value, limit: Int(limit.int32Value))
                    }
                }
                .onOpenURL { host.openLink(url: $0.absoluteString) }
                .sheet(item: $photoRequest) { request in
                    ReportPhotoPicker(limit: request.limit) { jpegs, failures in
                        photoRequest = nil
                        host.deliverPhotos(requestId: request.id, jpegs: jpegs, failures: Int32(failures))
                    }
                    .interactiveDismissDisabled()
                }
        }
    }
}

private struct ReportPhotoRequest: Identifiable {
    let id: Int32
    let limit: Int
}

private struct ReportPhotoPicker: UIViewControllerRepresentable {
    let limit: Int
    let completion: ([String], Int) -> Void

    func makeCoordinator() -> Coordinator { Coordinator(completion: completion) }

    func makeUIViewController(context: Context) -> PHPickerViewController {
        var config = PHPickerConfiguration()
        config.filter = .images
        config.selectionLimit = limit
        config.selection = .ordered
        let picker = PHPickerViewController(configuration: config)
        picker.delegate = context.coordinator
        return picker
    }

    func updateUIViewController(_ controller: PHPickerViewController, context: Context) {}

    final class Coordinator: NSObject, PHPickerViewControllerDelegate {
        let completion: ([String], Int) -> Void

        init(completion: @escaping ([String], Int) -> Void) {
            self.completion = completion
        }

        func picker(_ picker: PHPickerViewController, didFinishPicking results: [PHPickerResult]) {
            Task { @MainActor in
                var jpegs: [String] = []
                for result in results {
                    let jpeg = await withCheckedContinuation { (continuation: CheckedContinuation<String?, Never>) in
                        result.itemProvider.loadDataRepresentation(forTypeIdentifier: UTType.image.identifier) { data, _ in
                            continuation.resume(returning: data.flatMap(reportJPEG))
                        }
                    }
                    if let jpeg { jpegs.append(jpeg) }
                }
                completion(jpegs, results.count - jpegs.count)
            }
        }
    }
}

private enum ReportDraftFiles {
    static func names() -> String? {
        do {
            return try FileManager.default.contentsOfDirectory(atPath: directory().path).joined(separator: "\n")
        } catch CocoaError.fileReadNoSuchFile, CocoaError.fileNoSuchFile {
            return ""
        } catch {
            return nil
        }
    }

    private static func directory() throws -> URL {
        try FileManager.default.url(
            for: .applicationSupportDirectory, in: .userDomainMask, appropriateFor: nil, create: false
        ).appendingPathComponent("ReportDrafts", isDirectory: true)
    }

    static func read(_ name: String) -> String? {
        do {
            let file = try directory().appendingPathComponent(name)
            return try String(contentsOf: file, encoding: .utf8)
        } catch CocoaError.fileReadNoSuchFile, CocoaError.fileNoSuchFile {
            return nil
        } catch {
            // An empty document signals a read error to the Kotlin decoder.
            return ""
        }
    }

    static func write(_ name: String, _ text: String?) -> Bool {
        do {
            var folder = try directory()
            let file = folder.appendingPathComponent(name)
            if let text {
                try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
                var values = URLResourceValues()
                values.isExcludedFromBackup = true
                try folder.setResourceValues(values)
                try Data(text.utf8).write(to: file, options: [.atomic, .completeFileProtectionUntilFirstUserAuthentication])
            } else {
                do {
                    try FileManager.default.removeItem(at: file)
                } catch CocoaError.fileNoSuchFile {
                    return true
                }
            }
            return true
        } catch {
            return false
        }
    }
}

private enum SessionKeychain {
    private static func query(_ origin: String) -> [String: Any] {
        [
            kSecClass as String: kSecClassGenericPassword,
            kSecAttrService as String: (Bundle.main.bundleIdentifier ?? "tempo") + ".session",
            kSecAttrAccount as String: origin,
        ]
    }

    static func read(_ origin: String) -> String? {
        var attributes = query(origin)
        attributes[kSecReturnData as String] = true
        attributes[kSecMatchLimit as String] = kSecMatchLimitOne
        var item: CFTypeRef?
        guard SecItemCopyMatching(attributes as CFDictionary, &item) == errSecSuccess,
              let data = item as? Data
        else { return nil }
        return String(data: data, encoding: .utf8)
    }

    static func write(_ origin: String, _ token: String?) -> Bool {
        let account = query(origin)
        guard let token else {
            let result = SecItemDelete(account as CFDictionary)
            return result == errSecSuccess || result == errSecItemNotFound
        }
        let data = [kSecValueData as String: Data(token.utf8)]
        let updated = SecItemUpdate(account as CFDictionary, data as CFDictionary)
        if updated != errSecItemNotFound { return updated == errSecSuccess }
        var attributes = account.merging(data) { _, value in value }
        attributes[kSecAttrAccessible as String] = kSecAttrAccessibleWhenUnlockedThisDeviceOnly
        return SecItemAdd(attributes as CFDictionary, nil) == errSecSuccess
    }
}

private func reportJPEG(_ data: Data) -> String? {
    let options = [
        kCGImageSourceCreateThumbnailFromImageAlways: true,
        kCGImageSourceCreateThumbnailWithTransform: true,
        kCGImageSourceThumbnailMaxPixelSize: 1550,
    ] as CFDictionary
    guard let source = CGImageSourceCreateWithData(data as CFData, nil),
          let thumbnail = CGImageSourceCreateThumbnailAtIndex(source, 0, options)
    else { return nil }
    let image = UIImage(cgImage: thumbnail)
    for quality in [0.85, 0.68, 0.51, 0.35] {
        if let jpeg = image.jpegData(compressionQuality: quality), jpeg.count <= 600_000 {
            return "data:image/jpeg;base64," + jpeg.base64EncodedString()
        }
    }
    return nil
}

private struct TempoContent: UIViewControllerRepresentable {
    let host: TempoHost

    func makeUIViewController(context: Context) -> UIViewController {
        host.controller
    }

    func updateUIViewController(_ controller: UIViewController, context: Context) {}
}
