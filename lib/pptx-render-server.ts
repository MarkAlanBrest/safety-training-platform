import { readFile } from "node:fs/promises";
import path from "node:path";
import { convertPptxToPng } from "pptx-glimpse";
import { MAX_FILE_BYTES, MAX_SLIDES, parsePptxBuffer } from "@/lib/ppt-ingest-core";

export type RenderedPptxSlide = {
  index: number;
  bytes: Uint8Array;
  mimeType: string;
};

function assertPptxBytes(buffer: Uint8Array) {
  if (buffer.byteLength > MAX_FILE_BYTES) {
    throw new Error("PowerPoint files are limited to 25 MB.");
  }
  const slideCount = parsePptxBuffer(buffer).length;
  if (slideCount > MAX_SLIDES) {
    throw new Error(`PowerPoint files are limited to ${MAX_SLIDES} slides.`);
  }
  return slideCount;
}

const PRESET_WIDTHS = { preview: 960, hd: 1920 } as const;

// Servers have no reliable system fonts (and some Windows fonts crash the parser), so always
// draw text with this one bundled font. Slides keep their layout but not their exact typeface.
const SLIDE_FONT_PATH = path.join(
  process.cwd(),
  "node_modules/pdfjs-dist/standard_fonts/LiberationSans-Regular.ttf",
);
let slideFont: Promise<Buffer> | null = null;

async function encodeSlide(png: Uint8Array, format: "png" | "jpeg" | "webp") {
  if (format === "png") return png;
  const { createCanvas, loadImage } = await import("@napi-rs/canvas");
  const image = await loadImage(Buffer.from(png));
  const canvas = createCanvas(image.width, image.height);
  const context = canvas.getContext("2d");
  // JPEG has no transparency, so flatten onto white.
  context.fillStyle = "#ffffff";
  context.fillRect(0, 0, image.width, image.height);
  context.drawImage(image, 0, 0);
  return new Uint8Array(
    format === "jpeg" ? await canvas.encode("jpeg", 90) : await canvas.encode("webp", 90),
  );
}

/** Render every slide in a PPTX to images on the server (pptx-glimpse, WebAssembly). */
export async function renderPptxSlides(
  buffer: Uint8Array,
  options?: { preset?: keyof typeof PRESET_WIDTHS; format?: "png" | "jpeg" | "webp" },
): Promise<RenderedPptxSlide[]> {
  const slideCount = assertPptxBytes(buffer);
  const format = options?.format ?? "png";

  slideFont ??= readFile(SLIDE_FONT_PATH);
  const report = await convertPptxToPng(buffer, {
    width: PRESET_WIDTHS[options?.preset ?? "hd"],
    fonts: [{ name: "Liberation Sans", data: await slideFont }],
    skipSystemFonts: true,
  });

  if (report.slides.length !== slideCount) {
    throw new Error(
      `Expected ${slideCount} rendered slides but received ${report.slides.length}.`,
    );
  }

  return Promise.all(
    report.slides.map(async (slide, index) => ({
      index,
      bytes: await encodeSlide(slide.png, format),
      mimeType: `image/${format}`,
    })),
  );
}
