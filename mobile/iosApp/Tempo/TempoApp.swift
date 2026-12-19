import ImageIO
import PhotosUI
import SwiftUI
import TempoShared
import UIKit

@main
struct TempoMobileApp: App {
    @State private var host = TempoHost()
    @State private var showPhotos = false
    @State private var photo: PhotosPickerItem?

    var body: some Scene {
        WindowGroup {
            TempoContent(host: host)
                .ignoresSafeArea(.container)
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
