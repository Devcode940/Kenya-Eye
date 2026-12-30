import Foundation
import SwiftUI

/** Lossless-enough representation for the API's JSON responses, including nulls. */
enum JSON: Codable, Equatable {
    case string(String)
    case number(Double)
    case bool(Bool)
    case object([String: JSON])
    case array([JSON])
    case null

    init(from decoder: Decoder) throws {
        let container = try decoder.singleValueContainer()
        if container.decodeNil() {
            self = .null
        } else if let value = try? container.decode(Bool.self) {
            self = .bool(value)
        } else if let value = try? container.decode(Int.self) {
            self = .number(Double(value))
        } else if let value = try? container.decode(Double.self) {
            self = .number(value)
        } else if let value = try? container.decode(String.self) {
            self = .string(value)
        } else if let value = try? container.decode([JSON].self) {
            self = .array(value)
        } else if let value = try? container.decode([String: JSON].self) {
            self = .object(value)
        } else {
            throw DecodingError.dataCorruptedError(in: container, debugDescription: "Unsupported JSON value")
        }
    }

    func encode(to encoder: Encoder) throws {
        var container = encoder.singleValueContainer()
        switch self {
        case .string(let value): try container.encode(value)
        case .number(let value): try container.encode(value)
        case .bool(let value): try container.encode(value)
        case .object(let value): try container.encode(value)
        case .array(let value): try container.encode(value)
        case .null: try container.encodeNil()
        }
    }

    var stringValue: String? {
        if case .string(let value) = self { return value }
        return nil
    }

    var doubleValue: Double? {
        if case .number(let value) = self { return value }
        return nil
    }

    var intValue: Int? {
        guard let value = doubleValue else { return nil }
        return Int(value)
    }

    var arrayValue: [JSON]? {
        if case .array(let value) = self { return value }
        return nil
    }

    var objectValue: [String: JSON]? {
        if case .object(let value) = self { return value }
        return nil
    }

    subscript(key: String) -> JSON? { objectValue?[key] }

    var displayString: String {
        switch self {
        case .string(let value): return value
        case .number(let value):
            if !value.isFinite { return "N/A" }
            return value.rounded() == value ? String(format: "%.0f", value) : String(value)
        case .bool(let value): return value ? "true" : "false"
        case .null: return "N/A"
        case .object, .array: return String(describing: self)
        }
    }
}

let reviewDimensions = [
    ("serviceQuality", "Service quality"),
    ("transparency", "Transparency"),
    ("responsiveness", "Responsiveness"),
    ("valueForMoney", "Value for money"),
]

func formatNumber(_ value: Double?) -> String {
    guard let value, value.isFinite else { return "N/A" }
    return String(format: "%,.2f", value)
}

struct JSONView: View {
    let value: JSON

    var body: some View {
        switch value {
        case .object(let object):
            VStack(alignment: .leading, spacing: 8) {
                ForEach(Array(object.keys.sorted()), id: \.self) { key in
                    JSONRow(key: key, value: object[key] ?? .null)
                }
            }
        case .array(let array):
            VStack(alignment: .leading, spacing: 8) {
                ForEach(Array(array.enumerated()), id: \.offset) { _, item in
                    JSONView(value: item)
                }
            }
        default:
            Text(value.displayString)
                .frame(maxWidth: .infinity, alignment: .leading)
        }
    }
}

private struct JSONRow: View {
    let key: String
    let value: JSON

    var body: some View {
        VStack(alignment: .leading, spacing: 3) {
            Text(key)
                .font(.caption)
                .foregroundStyle(.secondary)
            if let url = value.stringValue,
               ["sourceUrl", "url", "website"].contains(key),
               let destination = URL(string: url) {
                Link("Open source", destination: destination)
            } else {
                JSONView(value: value)
            }
        }
    }
}
