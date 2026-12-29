/** @type {import('next').NextConfig} */
function canvasFrameAncestors() {
  const base = process.env.CANVAS_BASE_URL || "";
  const hosts = ["https://*.instructure.com", "https://*.canvaslms.com"];
  try {
    if (base) {
      const host = new URL(base.startsWith("http") ? base : `https://${base}`).host;
      hosts.push(`https://${host}`);
    }
  } catch {
    // ignore invalid CANVAS_BASE_URL
  }
  return `frame-ancestors 'self' ${hosts.join(" ")}`;
}

const nextConfig = {
  serverExternalPackages: ["@napi-rs/canvas", "pdfjs-dist", "pptx-glimpse", "@resvg/resvg-wasm", "ffmpeg-static", "pg"],
  // pptx-glimpse loads these at runtime, so they must be copied into the deployed functions.
  outputFileTracingIncludes: {
    "/api/classroom/**": [
      "./node_modules/pdfjs-dist/standard_fonts/LiberationSans-Regular.ttf",
      "./node_modules/@resvg/resvg-wasm/index_bg.wasm",
    ],
  },
  experimental: {
    // Chunked SCORM uploads use ~1 MB parts; one-shot / server-action ceiling matches package cap.
    proxyClientMaxBodySize: "200mb",
    serverActions: {
      bodySizeLimit: "200mb",
    },
  },
  turbopack: {
    root: __dirname,
  },
  transpilePackages: ["pptx-react-viewer"],
  async rewrites() {
    // Talking robot face is a standalone static page in public/
    return [{ source: "/robot-face", destination: "/robot-face.html" }];
  },
  async headers() {
    const embedPolicy = canvasFrameAncestors();
    return [
      {
        source: "/training/:path*",
        headers: [
          {
            key: "Cache-Control",
            value: "no-store, no-cache, must-revalidate",
          },
        ],
      },
      {
        source: "/canvas/:path*",
        headers: [{ key: "Content-Security-Policy", value: embedPolicy }],
      },
      {
        source: "/api/lti/:path*",
        headers: [{ key: "Content-Security-Policy", value: embedPolicy }],
      },
    ];
  },
};

module.exports = nextConfig;
