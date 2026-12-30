import SwiftUI
import UIKit
import AVKit
import UniformTypeIdentifiers

struct MediaView: View {
    let item: JSON
    let isProtected: Bool
    @EnvironmentObject private var api: ApiClient
    @State private var image: UIImage?
    @State private var player: AVPlayer?
    @State private var errorMessage: String?

    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            Text(item["kind"]?.stringValue == "image" ? "Attached image" : "Attached video")
                .font(.subheadline)
                .fontWeight(.semibold)
            Group {
                if let image {
                    Image(uiImage: image)
                        .resizable()
                        .scaledToFit()
                        .frame(maxHeight: 280)
                        .clipShape(RoundedRectangle(cornerRadius: 12))
                } else if let player {
                    VideoPlayer(player: player)
                        .frame(height: 240)
                        .clipShape(RoundedRectangle(cornerRadius: 12))
                } else if let errorMessage {
                    Text(errorMessage)
                        .foregroundStyle(.red)
                        .font(.caption)
                } else {
                    ProgressView("Loading media…")
                }
            }
        }
        .task { await load() }
    }

    private func load() async {
        guard let url = item["url"]?.stringValue,
              let kind = item["kind"]?.stringValue else {
            errorMessage = "Media URL is missing"
            return
        }
        let extensionName = item["mime"]?.stringValue == "image/png" ? "png"
            : item["mime"]?.stringValue == "image/webp" ? "webp"
            : item["mime"]?.stringValue == "video/mp4" ? "mp4"
            : item["mime"]?.stringValue == "video/webm" ? "webm" : "jpg"
        let destination = FileManager.default.temporaryDirectory
            .appendingPathComponent("kenya-eye-\(UUID().uuidString).\(extensionName)")
        do {
            try await api.download(url, auth: isProtected ? .admin : .none, to: destination)
            if kind == "image" {
                guard let loaded = UIImage(contentsOfFile: destination.path) else {
                    errorMessage = "Image could not be decoded"
                    return
                }
                image = loaded
            } else {
                player = AVPlayer(url: destination)
            }
        } catch {
            errorMessage = error.localizedDescription
        }
    }
}

struct DocumentPicker: UIViewControllerRepresentable {
    let onPicked: ([URL]) -> Void

    func makeUIViewController(context: Context) -> UIDocumentPickerViewController {
        let picker = UIDocumentPickerViewController(forOpeningContentTypes: [.image, .movie, .data])
        picker.allowsMultipleSelection = true
        picker.delegate = context.coordinator
        return picker
    }

    func updateUIViewController(_ uiViewController: UIDocumentPickerViewController, context: Context) {}

    func makeCoordinator() -> Coordinator { Coordinator(onPicked: onPicked) }

    final class Coordinator: NSObject, UIDocumentPickerViewControllerDelegate {
        let onPicked: ([URL]) -> Void
        init(onPicked: @escaping ([URL]) -> Void) { self.onPicked = onPicked }

        func documentPicker(_ controller: UIDocumentPickerViewController, didPickDocumentsAt urls: [URL]) {
            onPicked(urls)
        }
    }
}

/** Copy picked documents into app-owned storage and enforce the API's media limits. */
func mediaUploads(from urls: [URL], existingCount: Int) throws -> [MediaUpload] {
    guard existingCount + urls.count <= 6 else {
        throw APIError("At most 6 media files per submission")
    }
    let acceptedExtensions: Set<String> = ["jpg", "jpeg", "png", "webp", "mp4", "webm"]
    var result: [MediaUpload] = []
    for url in urls {
        let `extension` = url.pathExtension.lowercased()
        guard acceptedExtensions.contains(`extension`) else {
            throw APIError("Unsupported media type: \(url.lastPathComponent)")
        }
        let mimeType: String
        switch `extension` {
        case "jpg", "jpeg": mimeType = "image/jpeg"
        case "png": mimeType = "image/png"
        case "webp": mimeType = "image/webp"
        case "mp4": mimeType = "video/mp4"
        default: mimeType = "video/webm"
        }
        let accessed = url.startAccessingSecurityScopedResource()
        defer { if accessed { url.stopAccessingSecurityScopedResource() } }
        guard accessed else { throw APIError("Could not access \(url.lastPathComponent)") }
        let attributes = try FileManager.default.attributesOfItem(atPath: url.path)
        let size = (attributes[.size] as? NSNumber)?.int64Value ?? 0
        guard size > 0, size <= 25 * 1024 * 1024 else {
            throw APIError("\(url.lastPathComponent) is empty or larger than 25 MB")
        }
        let destination = FileManager.default.temporaryDirectory
            .appendingPathComponent("upload-\(UUID().uuidString)-\(url.lastPathComponent)")
        if FileManager.default.fileExists(atPath: destination.path) {
            try FileManager.default.removeItem(at: destination)
        }
        try FileManager.default.copyItem(at: url, to: destination)
        result.append(MediaUpload(fileURL: destination, mimeType: mimeType))
    }
    return result
}
