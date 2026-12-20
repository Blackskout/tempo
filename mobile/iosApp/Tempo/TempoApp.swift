import ImageIO
import PhotosUI
import Security
import SwiftUI
import TempoShared
import UIKit

@main
struct TempoMobileApp: App {
    @State private var host = TempoHost(
        readSession: SessionKeychain.read,
        writeSession: { origin, token in KotlinBoolean(value: SessionKeychain.write(origin, token)) }
    )
    @State private var showPhotos = false
    @State private var photo: PhotosPickerItem?

    var body: some Scene {
        WindowGroup {
            TempoContent(host: host)
                // Compose applies system and keyboard insets inside the hosted view.
                .ignoresSafeArea(.all)
                .preferredColorScheme(.dark)
                .onAppear { host.setPhotoPicker { showPhotos = true } }
                .onOpenURL { host.openInvite(url: $0.absoluteString) }
                .photosPicker(isPresented: $showPhotos, selection: $photo, matching: .images)
                .onChange(of: photo) { item in
                    guard let item else { return }
                    Task {
                        let data = try? await item.loadTransferable(type: Data.self)
                        host.deliverPhoto(jpeg: data.flatMap(reportJPEG))
                        photo = nil
                    }
                }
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
