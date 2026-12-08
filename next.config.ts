import type { NextConfig } from "next";
import createNextIntlPlugin from "next-intl/plugin";

const withNextIntl = createNextIntlPlugin("./src/i18n/request.ts");

const nextConfig: NextConfig = {
  reactStrictMode: true,
  serverExternalPackages: [
    "sharp",
    "tesseract.js",
    "@tesseract.js-data/eng",
    "pdfjs-dist",
    "@napi-rs/canvas",
    "onnxruntime-node",
    "paddle-ocr-onnx-models",
  ],
  outputFileTracingIncludes: {
    "/api/travel/passengers/scan-passport": [
      "./node_modules/sharp/**/*",
      "./node_modules/@img/sharp-linux-x64/**/*",
      "./node_modules/@img/sharp-libvips-linux-x64/**/*",
      "./node_modules/@img/colour/**/*",
      "./node_modules/@napi-rs/canvas/**/*",
      "./node_modules/@napi-rs/canvas-linux-x64-gnu/**/*",
      "./node_modules/tesseract.js/**/*",
      "./node_modules/tesseract.js-core/**/*",
      "./node_modules/@tesseract.js-data/eng/**/*",
      "./node_modules/pdfjs-dist/legacy/build/**/*",
      "./node_modules/onnxruntime-node/dist/**/*",
      "./node_modules/onnxruntime-node/bin/napi-v6/linux/x64/**/*",
      "./node_modules/paddle-ocr-onnx-models/models/ch_PP-OCRv4_det_infer.onnx",
      "./node_modules/paddle-ocr-onnx-models/models/en_PP-OCRv4_rec.onnx",
      "./src/lib/travel/passport-ocr/assets/en_dict.txt",
    ],
  },
};

export default withNextIntl(nextConfig);
