import Photos
import UniformTypeIdentifiers

/// Bilder und Videos in die Fotos, alles andere in den Ordner der App („Dateien“ → „Auf meinem iPhone“ → „Accanto“).
enum Gallery {
  private static let photo = "foto:", file = "datei:"
  static let maxRead = 64 * 1024 * 1024
  private static var folder: URL { FileManager.default.urls(for: .documentDirectory, in: .userDomainMask)[0] }

  static func save(_ name: String, _ mime: String, _ data: Data) async throws -> String {
    var clean = String(name.map { c in "/\\:*?\"<>|".contains(c) || c.unicodeScalars.contains { $0.properties.generalCategory == .control } ? "_" : c }.drop { $0 == "." }.suffix(120)) // die Endung zählt
    if clean.isEmpty { clean = "Accanto" }
    if mime.hasPrefix("image/") || mime.hasPrefix("video/") { return photo + (try await keep(clean, mime, data)) }
    let target = free(clean)
    do { try data.write(to: target, options: .withoutOverwriting) } catch { throw Fail("storage", "Couldn’t save that. Is there enough space left on your device?") }
    return file + target.lastPathComponent
  }

  private static func free(_ name: String) -> URL {
    let n = name as NSString, end = n.pathExtension.isEmpty ? "" : "." + n.pathExtension
    var url = folder.appendingPathComponent(name), i = 2
    while FileManager.default.fileExists(atPath: url.path) { url = folder.appendingPathComponent("\(n.deletingPathExtension) \(i)\(end)"); i += 1 }
    return url
  }

  private static func keep(_ name: String, _ mime: String, _ data: Data) async throws -> String {
    // „Nur hinzufügen“ reicht nicht, weil die App ihre Bilder später wieder zeigt. Bei „Eingeschränkt“ sieht sie genau die eigenen und die freigegebenen
    guard [.authorized, .limited].contains(await PHPhotoLibrary.requestAuthorization(for: .readWrite)) else {
      throw Fail("denied", "Accanto isn’t allowed to add pictures to your photos. Allow it in your phone’s settings.")
    }
    let made = Made()
    do {
      try await PHPhotoLibrary.shared().performChanges {
        let request = PHAssetCreationRequest.forAsset(), options = PHAssetResourceCreationOptions()
        options.originalFilename = name
        options.uniformTypeIdentifier = UTType(mimeType: mime)?.identifier
        request.addResource(with: mime.hasPrefix("video/") ? .video : .photo, data: data, options: options)
        made.id = request.placeholderForCreatedAsset?.localIdentifier
      }
    } catch { throw Fail("storage", "Couldn’t save that. Is there enough space left on your device?") }
    guard let id = made.id else { throw Fail("storage", "Couldn’t save that. Is there enough space left on your device?") }
    return id
  }
  private final class Made: @unchecked Sendable { var id: String? }

  /// Inhalt einer selbst gespeicherten Datei; nil, wenn sie gelöscht ist oder wir sie nicht (mehr) sehen dürfen.
  static func read(_ uri: String) async throws -> (data: Data, mime: String)? {
    if uri.hasPrefix(file) {
      let name = String(uri.dropFirst(file.count)), url = folder.appendingPathComponent(name)
      if name.isEmpty || name.contains("/") || name.hasPrefix(".") { throw foreign }
      guard let size = try? url.resourceValues(forKeys: [.fileSizeKey]).fileSize else { return nil }
      if size > maxRead { throw big }
      return (try? Data(contentsOf: url)).map { ($0, mimeType(UTType(filenameExtension: url.pathExtension))) }
    }
    guard uri.hasPrefix(photo) else { throw foreign }
    guard [.authorized, .limited].contains(PHPhotoLibrary.authorizationStatus(for: .readWrite)),
      let asset = PHAsset.fetchAssets(withLocalIdentifiers: [String(uri.dropFirst(photo.count))], options: nil).firstObject,
      let resource = PHAssetResource.assetResources(for: asset).first(where: { $0.type == .photo || $0.type == .video }) else { return nil }
    let options = PHAssetResourceRequestOptions()
    options.isNetworkAccessAllowed = true // liegt vielleicht nur noch in iCloud
    var all = Data()
    do { for try await part in parts(resource, options) { all += part; if all.count > maxRead { throw big } } } catch let e as Fail { throw e } catch { return nil }
    return (all, mimeType(UTType(resource.uniformTypeIdentifier)))
  }
  private static func parts(_ r: PHAssetResource, _ o: PHAssetResourceRequestOptions) -> AsyncThrowingStream<Data, Error> {
    AsyncThrowingStream { s in
      let id = PHAssetResourceManager.default().requestData(for: r, options: o, dataReceivedHandler: { s.yield($0) }, completionHandler: { s.finish(throwing: $0) })
      s.onTermination = { _ in PHAssetResourceManager.default().cancelDataRequest(id) }
    }
  }
  private static func mimeType(_ t: UTType?) -> String { t?.preferredMIMEType ?? "application/octet-stream" }
  private static var foreign: Fail { Fail("args", "not a file from the gallery") }
  private static var big: Fail { Fail("size", "The file is too large.") }
}
