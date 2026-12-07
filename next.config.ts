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
  ],
  outputFileTracingIncludes: {
    "/api/travel/passengers/scan-passport": [
      "./node_modules/@tesseract.js-data/eng/**/*",
      "./node_modules/pdfjs-dist/legacy/build/**/*",
    ],
  },
};

export default withNextIntl(nextConfig);
