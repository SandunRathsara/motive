import CryptoKit
import ExpoModulesCore
import Foundation
import Security

public class MotiveProxyKeyModule: Module {
  /// Every call runs in order, so a destroy always wins over a load that started before it.
  private static let queue = DispatchQueue(label: "dev.motive.proxy-key", qos: .userInitiated)
  private static let service = "dev.motive.proxy-key"
  private static let enclaveAccount = "secure-enclave"
  private static let softwareAccount = "software"
  /// Lives in the app container, so it disappears with the app while a Keychain item does not.
  private static let installMarker = "MotiveProxyKeyInstalled"

  private enum SigningKey {
    case enclave(SecureEnclave.P256.Signing.PrivateKey)
    case software(P256.Signing.PrivateKey)

    var publicKey: P256.Signing.PublicKey {
      switch self {
      case .enclave(let key): return key.publicKey
      case .software(let key): return key.publicKey
      }
    }

    func sign(_ data: Data) throws -> Data {
      switch self {
      case .enclave(let key): return try key.signature(for: data).derRepresentation
      case .software(let key): return try key.signature(for: data).derRepresentation
      }
    }
  }

  public func definition() -> ModuleDefinition {
    Name("MotiveProxyKey")

    /// Loads this install's key, creating it on first use.
    AsyncFunction("load") { () throws -> [String: Any] in
      let key = try Self.loadOrCreate()
      let publicKey = key.publicKey.derRepresentation
      var software = false
      if case .software = key { software = true }
      return [
        "publicKey": publicKey.base64EncodedString(),
        "fingerprint": Self.hex(SHA256.hash(data: publicKey)),
        "software": software
      ]
    }.runOnQueue(Self.queue)

    /// Base64 DER ECDSA P-256/SHA-256 signature over the UTF-8 bytes.
    AsyncFunction("sign") { (canonical: String) throws -> String in
      let key = try Self.loadOrCreate()
      do {
        return try key.sign(Data(canonical.utf8)).base64EncodedString()
      } catch {
        throw Self.failure("E_PROXY_KEY_CRYPTO")
      }
    }.runOnQueue(Self.queue)

    /// Lowercase hex SHA-256 of the UTF-8 bytes.
    AsyncFunction("sha256") { (text: String) -> String in
      Self.hex(SHA256.hash(data: Data(text.utf8)))
    }.runOnQueue(Self.queue)

    /// 128 random bits as lowercase hex.
    AsyncFunction("nonce") { () throws -> String in
      var bytes = [UInt8](repeating: 0, count: 16)
      guard SecRandomCopyBytes(kSecRandomDefault, bytes.count, &bytes) == errSecSuccess else {
        throw Self.failure("E_PROXY_KEY_CRYPTO")
      }
      return Self.hex(bytes)
    }.runOnQueue(Self.queue)

    /// Idempotent. The marker goes first: if this is interrupted, the next load discards the handle.
    AsyncFunction("destroy") { () throws -> Void in
      UserDefaults.standard.removeObject(forKey: Self.installMarker)
      try Self.deleteHandle()
    }.runOnQueue(Self.queue)

    /// Rejects, rather than returning false, when absence can't be verified.
    AsyncFunction("exists") { () throws -> Bool in
      let handle = try Self.readHandle()
      return handle != nil || UserDefaults.standard.bool(forKey: Self.installMarker)
    }.runOnQueue(Self.queue)
  }

  private static func loadOrCreate() throws -> SigningKey {
    // Read first: before the first unlock this throws, so the unreadable marker is never mistaken for a fresh install.
    let stored = try readHandle()
    if let stored, UserDefaults.standard.bool(forKey: installMarker) {
      return try restore(stored)
    }
    // Fresh install, or a device the handle was never copied to. A surviving handle is discarded.
    try deleteHandle()
    let key = try create()
    UserDefaults.standard.set(true, forKey: installMarker)
    return key
  }

  private static func create() throws -> SigningKey {
    let key: SigningKey
    let account: String
    let handle: Data
    if SecureEnclave.isAvailable {
      // No biometry or passcode flag: signing must not prompt.
      guard let access = SecAccessControlCreateWithFlags(
        nil, kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly, .privateKeyUsage, nil
      ) else { throw failure("E_PROXY_KEY_CRYPTO") }
      do {
        let enclaveKey = try SecureEnclave.P256.Signing.PrivateKey(accessControl: access)
        // An encrypted blob only this device's Secure Enclave can use, never the private key.
        key = .enclave(enclaveKey)
        account = enclaveAccount
        handle = enclaveKey.dataRepresentation
      } catch {
        throw failure("E_PROXY_KEY_CRYPTO")
      }
    } else {
      try requireSoftwareKeyAllowed()
      let softwareKey = P256.Signing.PrivateKey()
      key = .software(softwareKey)
      account = softwareAccount
      handle = softwareKey.rawRepresentation
    }
    var item = query()
    item[kSecAttrAccount as String] = account
    item[kSecAttrAccessible as String] = kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly
    item[kSecValueData as String] = handle
    guard SecItemAdd(item as CFDictionary, nil) == errSecSuccess else { throw failure("E_PROXY_KEY_KEYCHAIN") }
    return key
  }

  private static func restore(_ stored: (account: String, handle: Data)) throws -> SigningKey {
    if stored.account == softwareAccount { try requireSoftwareKeyAllowed() }
    do {
      return stored.account == softwareAccount
        ? .software(try P256.Signing.PrivateKey(rawRepresentation: stored.handle))
        : .enclave(try SecureEnclave.P256.Signing.PrivateKey(dataRepresentation: stored.handle))
    } catch {
      // Never replace an enrolled key silently: the failure is shown instead.
      throw failure("E_PROXY_KEY_CRYPTO")
    }
  }

  /// AI-1: an exportable key may exist only in the verification build, which reaches only the dev Worker.
  private static func requireSoftwareKeyAllowed() throws {
    guard Bundle.main.bundleIdentifier == "dev.motive.app.verification" else {
      throw failure("E_PROXY_KEY_UNAVAILABLE")
    }
  }

  private static func query() -> [String: Any] {
    [
      kSecClass as String: kSecClassGenericPassword,
      kSecAttrService as String: service,
      kSecAttrSynchronizable as String: false
    ]
  }

  private static func readHandle() throws -> (account: String, handle: Data)? {
    var search = query()
    search[kSecReturnData as String] = true
    search[kSecReturnAttributes as String] = true
    search[kSecMatchLimit as String] = kSecMatchLimitOne
    var result: CFTypeRef?
    let status = SecItemCopyMatching(search as CFDictionary, &result)
    if status == errSecItemNotFound { return nil }
    guard status == errSecSuccess, let item = result as? [String: Any],
      let account = item[kSecAttrAccount as String] as? String,
      let handle = item[kSecValueData as String] as? Data else {
      throw failure("E_PROXY_KEY_KEYCHAIN")
    }
    return (account, handle)
  }

  private static func deleteHandle() throws {
    let status = SecItemDelete(query() as CFDictionary)
    guard status == errSecSuccess || status == errSecItemNotFound else { throw failure("E_PROXY_KEY_KEYCHAIN") }
  }

  private static func hex<Bytes: Sequence>(_ bytes: Bytes) -> String where Bytes.Element == UInt8 {
    bytes.map { String(format: "%02x", $0) }.joined()
  }

  /// Fixed codes only: never an underlying Keychain or CryptoKit message.
  private static func failure(_ code: String) -> Exception {
    Exception(name: "ProxyKeyError", description: code, code: code)
  }
}
