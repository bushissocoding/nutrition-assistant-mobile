const { createHash, randomBytes } = require('node:crypto');
const { execFile } = require('node:child_process');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');

const MAX_LABEL_IMAGE_BYTES = 8 * 1024 * 1024;
const MAX_OCR_TEXT_LENGTH = 100_000;
const MAX_OCR_BLOCKS = 1000;
const COMPILE_TIMEOUT_MS = 60_000;
const ACCURATE_PROBE_TIMEOUT_MS = 1800;
const ACCURATE_OCR_TIMEOUT_MS = 15_000;
const FAST_OCR_TIMEOUT_MS = 10_000;

const VISION_SWIFT_SOURCE = `import Foundation
import Vision
import ImageIO
import CoreGraphics
import CoreImage

struct Bounds: Encodable {
  let x: Double
  let y: Double
  let width: Double
  let height: Double
}

struct LineItem: Encodable {
  let text: String
  let bounds: Bounds
  let confidence: Double
}

struct BlockItem: Encodable {
  let text: String
  let bounds: Bounds
  let lines: [LineItem]
}

struct OcrOutput: Encodable {
  let text: String
  let blocks: [BlockItem]
}

guard CommandLine.arguments.count >= 2 else {
  fputs("Missing image path\\n", stderr)
  exit(2)
}

let imageURL = URL(fileURLWithPath: CommandLine.arguments[1])
guard let source = CGImageSourceCreateWithURL(imageURL as CFURL, nil),
      let cgImage = CGImageSourceCreateImageAtIndex(source, 0, nil) else {
  fputs("Could not decode image\\n", stderr)
  exit(3)
}

var orientation: CGImagePropertyOrientation = .up
if let props = CGImageSourceCopyPropertiesAtIndex(source, 0, nil) as? [CFString: Any],
   let raw = props[kCGImagePropertyOrientation] as? UInt32,
   let parsed = CGImagePropertyOrientation(rawValue: raw) {
  orientation = parsed
}

let mode = CommandLine.arguments.count >= 3 ? CommandLine.arguments[2] : "fast"
var targetImage: CGImage = cgImage

let request = VNRecognizeTextRequest()
request.usesLanguageCorrection = true
request.minimumTextHeight = 0.008
request.customWords = [
  "kcal", "kJ", "Protein", "Glucid", "Lipid", "Carbohydrate",
  "Calories", "Total Fat", "Dietary Fiber", "Sodium", "Natri",
  "Serving size", "Ingredients", "Net Wt",
  "Chất đạm", "Chất béo", "Chất xơ",
  "Năng lượng", "Khối lượng tịnh", "Thành phần"
]

if mode == "accurate" {
  request.recognitionLevel = .accurate
  if #available(macOS 13.0, *) {
    request.automaticallyDetectsLanguage = true
  }
  if let supported = try? request.supportedRecognitionLanguages() {
    let preferred = ["vi-VT", "en-US"].filter { supported.contains($0) }
    if !preferred.isEmpty {
      request.recognitionLanguages = preferred
    }
  }
} else {
  request.recognitionLevel = .fast
  let maxDim = Double(max(cgImage.width, cgImage.height))
  var scale: Double? = nil
  if maxDim < 1800.0 {
    scale = min(3.0, 1800.0 / max(1.0, maxDim))
  } else if maxDim > 3000.0 {
    scale = 2600.0 / maxDim
  }
  if let scale = scale {
    let ciImage = CIImage(cgImage: cgImage)
      .applyingFilter("CILanczosScaleTransform", parameters: [
        kCIInputScaleKey: scale,
        kCIInputAspectRatioKey: 1.0
      ])
    let ciContext = CIContext(options: [.useSoftwareRenderer: true])
    if let rendered = ciContext.createCGImage(ciImage, from: ciImage.extent) {
      targetImage = rendered
    }
  }
}

let handler = VNImageRequestHandler(cgImage: targetImage, orientation: orientation, options: [:])
do {
  try handler.perform([request])
} catch {
  fputs("Vision perform failed\\n", stderr)
  exit(4)
}

let observations = request.results ?? []
var lines: [LineItem] = []
lines.reserveCapacity(observations.count)
for observation in observations {
  guard let candidate = observation.topCandidates(1).first else { continue }
  let trimmed = candidate.string.trimmingCharacters(in: .whitespacesAndNewlines)
  if trimmed.isEmpty { continue }
  let box = observation.boundingBox
  let x = max(0.0, min(1.0, Double(box.origin.x)))
  let width = max(0.0, min(1.0, Double(box.size.width)))
  let height = max(0.0, min(1.0, Double(box.size.height)))
  let y = max(0.0, min(1.0, 1.0 - Double(box.origin.y) - height))
  lines.append(LineItem(
    text: trimmed,
    bounds: Bounds(x: x, y: y, width: width, height: height),
    confidence: Double(candidate.confidence)
  ))
}

lines.sort { left, right in
  let yDelta = abs(left.bounds.y - right.bounds.y)
  if yDelta > max(0.012, min(left.bounds.height, right.bounds.height) * 0.5) {
    return left.bounds.y < right.bounds.y
  }
  return left.bounds.x < right.bounds.x
}

let blocks = lines.map { BlockItem(text: $0.text, bounds: $0.bounds, lines: [$0]) }
let fullText = lines.map { $0.text }.joined(separator: "\\n")
let payload = OcrOutput(text: fullText, blocks: blocks)
let encoder = JSONEncoder()
if let data = try? encoder.encode(payload) {
  FileHandle.standardOutput.write(data)
} else {
  fputs("JSON encode failed\\n", stderr)
  exit(5)
}
`;

class LabelOcrError extends Error {
  constructor(message, status = 503, code = 'OCR_UNAVAILABLE') {
    super(message);
    this.name = 'LabelOcrError';
    this.status = status;
    this.code = code;
  }
}

function detectImageFormat(bytes) {
  if (!Buffer.isBuffer(bytes) || bytes.length < 12 || bytes.length > MAX_LABEL_IMAGE_BYTES) return null;
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return { mimeType: 'image/jpeg', extension: 'jpg' };
  }
  if (bytes.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) {
    return { mimeType: 'image/png', extension: 'png' };
  }
  if (bytes.subarray(0, 4).toString('ascii') === 'RIFF' && bytes.subarray(8, 12).toString('ascii') === 'WEBP') {
    return { mimeType: 'image/webp', extension: 'webp' };
  }
  return null;
}

function runExecFile(command, args, options) {
  return new Promise((resolve, reject) => {
    execFile(command, args, options, (error, stdout, stderr) => {
      if (error) {
        error.stderr = stderr;
        reject(error);
        return;
      }
      resolve({ stdout, stderr });
    });
  });
}

function normalizeVisionPayload(raw) {
  const text = typeof raw?.text === 'string' ? raw.text.slice(0, MAX_OCR_TEXT_LENGTH) : '';
  const blocks = Array.isArray(raw?.blocks) ? raw.blocks.slice(0, MAX_OCR_BLOCKS) : [];
  return { text, blocks };
}

function createLocalVisionLabelOcr({
  environment = process.env.NODE_ENV || 'development',
  platform = process.platform,
  cacheDir = path.join(os.tmpdir(), 'nutrition-assistant-vision-ocr'),
  runVision,
} = {}) {
  const enabled = environment !== 'production' && (typeof runVision === 'function' || platform === 'darwin');
  const sourceHash = createHash('sha256').update(VISION_SWIFT_SOURCE).digest('hex').slice(0, 16);
  const binaryPath = path.join(cacheDir, `vision-ocr-${sourceHash}`);
  let compilePromise = null;
  let resolvedMode = null;

  async function ensureVisionBinary() {
    try {
      await fs.access(binaryPath);
      return binaryPath;
    } catch {
      // Binary not compiled yet.
    }
    if (!compilePromise) {
      compilePromise = (async () => {
        await fs.mkdir(cacheDir, { recursive: true, mode: 0o700 });
        const suffix = `${process.pid}-${randomBytes(6).toString('hex')}`;
        const swiftPath = path.join(cacheDir, `vision-ocr-${suffix}.swift`);
        const tmpBinaryPath = path.join(cacheDir, `vision-ocr-${suffix}.bin`);
        try {
          await fs.writeFile(swiftPath, VISION_SWIFT_SOURCE, { encoding: 'utf8', mode: 0o600 });
          await runExecFile('swiftc', ['-O', swiftPath, '-o', tmpBinaryPath], {
            timeout: COMPILE_TIMEOUT_MS,
            maxBuffer: 2 * 1024 * 1024,
          });
          await fs.chmod(tmpBinaryPath, 0o700);
          await fs.rename(tmpBinaryPath, binaryPath);
          return binaryPath;
        } catch (error) {
          await fs.rm(tmpBinaryPath, { force: true }).catch(() => {});
          throw new LabelOcrError(
            'Không khởi tạo được bộ nhận diện chữ cục bộ trên máy chủ. Bạn vẫn có thể nhập thông tin trên nhãn bằng tay.',
            503,
            'OCR_UNAVAILABLE',
          );
        } finally {
          await fs.rm(swiftPath, { force: true }).catch(() => {});
        }
      })().finally(() => {
        compilePromise = null;
      });
    }
    return compilePromise;
  }

  async function execVision(bin, imagePath, mode, timeoutMs) {
    const { stdout } = await runExecFile(bin, [imagePath, mode], {
      timeout: timeoutMs,
      killSignal: 'SIGKILL',
      maxBuffer: 2 * 1024 * 1024,
    });
    let parsed;
    try {
      parsed = JSON.parse(stdout);
    } catch {
      throw new LabelOcrError('Không đọc được kết quả nhận diện nhãn từ máy chủ.', 503, 'OCR_UNAVAILABLE');
    }
    return normalizeVisionPayload(parsed);
  }

  async function runMacVision(bytes, format) {
    const bin = await ensureVisionBinary();
    const tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'label-ocr-'));
    const imagePath = path.join(tempDir, `label.${format.extension}`);
    try {
      await fs.chmod(tempDir, 0o700).catch(() => {});
      await fs.writeFile(imagePath, bytes, { mode: 0o600 });
      if (resolvedMode === null) {
        try {
          const accurate = await execVision(bin, imagePath, 'accurate', ACCURATE_PROBE_TIMEOUT_MS);
          resolvedMode = 'accurate';
          return accurate;
        } catch (probeError) {
          if (probeError?.code === 3) throw probeError;
          resolvedMode = 'fast';
          return await execVision(bin, imagePath, 'fast', FAST_OCR_TIMEOUT_MS);
        }
      }
      const timeoutMs = resolvedMode === 'accurate' ? ACCURATE_OCR_TIMEOUT_MS : FAST_OCR_TIMEOUT_MS;
      return await execVision(bin, imagePath, resolvedMode, timeoutMs);
    } catch (error) {
      if (error instanceof LabelOcrError) throw error;
      if (error?.code === 3) {
        throw new LabelOcrError('Ảnh nhãn không đọc được. Hãy chụp lại rõ nét hơn hoặc chọn ảnh khác.', 400, 'INVALID_LABEL_IMAGE');
      }
      throw new LabelOcrError('Không thể nhận diện chữ trên ảnh nhãn lúc này. Bạn có thể nhập bằng tay.', 503, 'OCR_UNAVAILABLE');
    } finally {
      await fs.rm(tempDir, { recursive: true, force: true }).catch(() => {});
    }
  }

  return {
    configured: enabled,
    warmup() {
      if (!enabled || typeof runVision === 'function') return;
      ensureVisionBinary().catch(() => {});
    },
    async recognizeImage(bytes) {
      if (!enabled) {
        throw new LabelOcrError(
          'Máy chủ hiện không bật nhận diện nhãn dinh dưỡng. Bạn vẫn có thể nhập thông tin trên nhãn bằng tay.',
          503,
          'OCR_UNAVAILABLE',
        );
      }
      if (!Buffer.isBuffer(bytes) || bytes.length === 0) {
        throw new LabelOcrError('Ảnh nhãn tải lên không hợp lệ.', 400, 'INVALID_LABEL_IMAGE');
      }
      if (bytes.length > MAX_LABEL_IMAGE_BYTES) {
        throw new LabelOcrError('Ảnh nhãn vượt quá giới hạn 8 MB.', 413, 'PAYLOAD_TOO_LARGE');
      }
      const format = detectImageFormat(bytes);
      if (!format) {
        throw new LabelOcrError('Chỉ hỗ trợ ảnh nhãn JPEG, PNG hoặc WebP tối đa 8 MB.', 400, 'INVALID_LABEL_IMAGE');
      }
      if (typeof runVision === 'function') {
        return normalizeVisionPayload(await runVision(bytes, format));
      }
      return runMacVision(bytes, format);
    },
  };
}

module.exports = {
  MAX_LABEL_IMAGE_BYTES,
  LabelOcrError,
  createLocalVisionLabelOcr,
  detectImageFormat,
};
