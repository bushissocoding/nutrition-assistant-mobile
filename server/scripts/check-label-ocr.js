const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { readServerConfig } = require('../src/config/server-config');
const { createLabelVlmExtractor } = require('../src/services/label-vlm-extractor');

const SAMPLE_SWIFT_RENDER = `
import AppKit
let text = """
BÁNH GẠO LỨT RONG BIỂN
Thông tin dinh dưỡng (Trên 100 g | Mỗi khẩu phần 30 g)
Khối lượng tịnh: 200 g
Năng lượng: 420 kcal | 126 kcal (6%)
Chất đạm: 7,5 g | 2,25 g
Chất béo: 12,4 g | 3,7 g
  Chất béo bão hòa: 2,1 g | 0,6 g
Carbohydrate: 68,2 g | 20,5 g
Chất xơ: 3,8 g | 1,1 g
Natri: 280 mg | 84 mg
Thành phần: Gạo lứt (75%), dầu thực vật, đường mía, rong biển khô (3%), muối i-ốt.
"""
let rep = NSBitmapImageRep(
  bitmapDataPlanes: nil, pixelsWide: 950, pixelsHigh: 720,
  bitsPerSample: 8, samplesPerPixel: 4, hasAlpha: true, isPlanar: false,
  colorSpaceName: .deviceRGB, bytesPerRow: 0, bitsPerPixel: 0
)!
NSGraphicsContext.saveGraphicsState()
NSGraphicsContext.current = NSGraphicsContext(bitmapImageRep: rep)
NSColor.white.setFill()
NSBezierPath.fill(NSRect(x: 0, y: 0, width: 950, height: 720))
(text as NSString).draw(
  in: NSRect(x: 40, y: 40, width: 870, height: 640),
  withAttributes: [.font: NSFont.systemFont(ofSize: 28), .foregroundColor: NSColor.black]
)
NSGraphicsContext.restoreGraphicsState()
print(rep.representation(using: .jpeg, properties: [.compressionFactor: 0.85])!.base64EncodedString())
`;

function checkLocalHealth(port) {
  return new Promise(resolve => {
    const req = http.get({ hostname: '127.0.0.1', port, path: '/health', timeout: 3000 }, res => {
      res.resume();
      resolve({ reachable: res.statusCode === 200, statusCode: res.statusCode });
    });
    req.on('error', () => resolve({ reachable: false, statusCode: null }));
    req.on('timeout', () => {
      req.destroy();
      resolve({ reachable: false, statusCode: null });
    });
  });
}

function loadSampleImageBytes(customPath) {
  if (customPath) {
    return { source: path.resolve(customPath), bytes: fs.readFileSync(customPath) };
  }
  if (process.platform === 'darwin') {
    try {
      const b64 = execFileSync('swift', ['-e', SAMPLE_SWIFT_RENDER], { encoding: 'utf8', timeout: 15_000 }).trim();
      if (b64) return { source: 'synthetic-vietnamese-label.jpg', bytes: Buffer.from(b64, 'base64') };
    } catch {
      // Fall back to checked-in PNG sample below.
    }
  }
  const fallback = path.resolve(__dirname, '../../assets/design/ui-reference/UI/18. Nhật kí/18.1.png');
  return { source: fallback, bytes: fs.readFileSync(fallback) };
}

async function main() {
  const config = readServerConfig(process.env);
  const apiHealth = await checkLocalHealth(config.port);
  let successInfo = null;
  const extractor = createLabelVlmExtractor({
    config: config.assistant,
    environment: config.environment,
    onSuccess: info => { successInfo = info; },
  });
  const configured = await extractor.isConfigured();

  if (!configured) {
    console.log(JSON.stringify({
      apiHealth,
      vlm: {
        status: 'unconfigured',
        message: 'Set GEMINI_API_KEY + GEMINI_MODEL=gemini-3.5-flash-lite (or OPENAI_API_KEY + OPENAI_MODEL=gpt-4.1-mini) in server/.env.',
      },
    }, null, 2));
    process.exitCode = 1;
    return;
  }

  const sample = loadSampleImageBytes(process.argv[2]);
  const startedAt = Date.now();
  try {
    const extracted = await extractor.extractLabel(sample.bytes);
    console.log(JSON.stringify({
      apiHealth,
      vlm: {
        status: 'ok',
        provider: successInfo?.provider || config.assistant?.provider || 'env',
        configuredModel: config.assistant?.model || 'default',
        model: successInfo?.model || config.assistant?.model || 'default',
        fallbackUsed: Boolean(successInfo?.fallbackUsed),
        sample: sample.source,
        durationMs: Date.now() - startedAt,
        extracted,
      },
    }, null, 2));
  } catch (error) {
    console.log(JSON.stringify({
      apiHealth,
      vlm: {
        status: 'failed',
        provider: successInfo?.provider || config.assistant?.provider || 'env',
        configuredModel: config.assistant?.model || 'default',
        model: successInfo?.model || config.assistant?.model || 'default',
        fallbackUsed: Boolean(successInfo?.fallbackUsed),
        code: error?.code || 'LABEL_VLM_UNAVAILABLE',
        message: error?.message || 'VLM extraction failed.',
      },
    }, null, 2));
    process.exitCode = 1;
  }
}

main().catch(error => {
  console.error(error?.message || 'Label OCR check failed.');
  process.exit(1);
});
