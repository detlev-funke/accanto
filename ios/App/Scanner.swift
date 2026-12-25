import AVFoundation
import UIKit

/// Liest einen QR-Code mit der Kamera. Antwortet genau einmal: Text, nil bei Abbruch oder ein Fehler.
@MainActor final class Scanner: UIViewController {
  private var then: Answer<String?>?
  private let session = AVCaptureSession(), queue = DispatchQueue(label: "kamera") // Starten blockiert
  private lazy var picture = AVCaptureVideoPreviewLayer(session: session)

  init(_ then: @escaping Answer<String?>) { self.then = then; super.init(nibName: nil, bundle: nil); modalPresentationStyle = .fullScreen }
  required init?(coder: NSCoder) { nil }

  override func viewDidLoad() {
    super.viewDidLoad()
    view.backgroundColor = .black
    picture.videoGravity = .resizeAspectFill
    view.layer.addSublayer(picture)
    let close = UIButton(configuration: .filled(), primaryAction: UIAction(title: NSLocalizedString("Abbrechen", comment: "")) { [weak self] _ in self?.end(.success(nil)) })
    close.configuration?.cornerStyle = .capsule; close.configuration?.baseBackgroundColor = .white; close.configuration?.baseForegroundColor = .black
    close.translatesAutoresizingMaskIntoConstraints = false
    view.addSubview(close)
    NSLayoutConstraint.activate([close.centerXAnchor.constraint(equalTo: view.centerXAnchor), close.bottomAnchor.constraint(equalTo: view.safeAreaLayoutGuide.bottomAnchor, constant: -24), close.heightAnchor.constraint(greaterThanOrEqualToConstant: 48)])
    Task { if await AVCaptureDevice.requestAccess(for: .video) { self.begin() } else { self.end(.failure(Fail("denied", "Accanto darf deine Kamera nicht benutzen. Erlaube es in den Einstellungen deines Handys."))) } }
  }
  override func viewDidLayoutSubviews() {
    super.viewDidLayoutSubviews()
    picture.frame = view.bounds
    let turn: [UIInterfaceOrientation: AVCaptureVideoOrientation] = [.portrait: .portrait, .landscapeLeft: .landscapeLeft, .landscapeRight: .landscapeRight, .portraitUpsideDown: .portraitUpsideDown]
    if let o = view.window?.windowScene?.interfaceOrientation, let v = turn[o], let c = picture.connection, c.isVideoOrientationSupported { c.videoOrientation = v }
  }

  private func begin() {
    let output = AVCaptureMetadataOutput()
    guard then != nil, let camera = AVCaptureDevice.default(for: .video), let input = try? AVCaptureDeviceInput(device: camera), session.canAddInput(input), session.canAddOutput(output) else {
      return end(.failure(Fail("failed", "Es wurde keine Kamera gefunden.")))
    }
    session.addInput(input); session.addOutput(output)
    guard output.availableMetadataObjectTypes.contains(.qr) else { return end(.failure(Fail("failed", "Die Kamera kann keine Codes lesen."))) }
    output.metadataObjectTypes = [.qr]
    output.setMetadataObjectsDelegate(self, queue: .main)
    let session = session
    queue.async { session.startRunning() }
  }

  func end(_ r: Result<String?, Fail>) {
    guard let answer = then else { return }
    then = nil
    let session = session
    queue.async { session.stopRunning() }
    presentingViewController?.dismiss(animated: true)
    answer(r)
  }
}

extension Scanner: @preconcurrency AVCaptureMetadataOutputObjectsDelegate {
  func metadataOutput(_ o: AVCaptureMetadataOutput, didOutput all: [AVMetadataObject], from c: AVCaptureConnection) {
    if let text = all.lazy.compactMap({ ($0 as? AVMetadataMachineReadableCodeObject)?.stringValue }).first { end(.success(text)) }
  }
}
