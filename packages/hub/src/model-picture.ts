/**
 * A picture file as a model is handed it. A harness keeps a tool's picture
 * in its conversation and sends it again with every later request, so one a
 * provider refuses fails every turn after it. So what goes out is never the
 * file's own bytes: `Bun.Image` decodes it whole and encodes it anew, within
 * the limits below. A damaged file fails here, and an animation becomes its
 * first frame (Gemini takes no GIF, OpenAI no animated one).
 */
import { errnoCode } from "@cawco/core/absent";

/**
 * The longest side sent. Claude refuses a side over 8000 px, or over 3000 px
 * once a request holds more than 20 pictures, and scales any side over 2576
 * px down itself, so a larger one would show it nothing more
 * (platform.claude.com/docs/en/build-with-claude/vision). OpenAI's and
 * Gemini's limits are wider.
 */
// @limit external: 2,576 px is the longest side Claude reads at full resolution (platform.claude.com/docs/en/build-with-claude/vision)
const SIDE = 2576;
/** The most base64 sent for one picture: Amazon Bedrock's 5 MB, the least of the providers' (the Claude API takes 10 MB). */
// @limit external: 5 MB of base64 a picture on Amazon Bedrock (platform.claude.com/docs/en/build-with-claude/vision)
const BASE64_BYTES = 5_000_000;

type SentFormat = "jpeg" | "png" | "webp";

/** The pictures a model is handed, by the type their bytes say: each one's name, and the format it goes out in. */
const PICTURES: Readonly<Record<string, { as: SentFormat; name: string }>> = {
  "image/apng": { name: "animated PNG", as: "png" },
  "image/gif": { name: "GIF", as: "png" },
  "image/jpeg": { name: "JPEG", as: "jpeg" },
  "image/png": { name: "PNG", as: "png" },
  "image/webp": { name: "WebP", as: "webp" },
};

/** Whether a file whose bytes say `mime` is a picture {@link modelPicture} reads. */
export const isModelPicture = (mime: string): boolean => mime in PICTURES;

export interface ModelPicture {
  /** Base64, with no `data:` prefix. */
  data: string;
  /** The file's own height. */
  height: number;
  mimeType: `image/${SentFormat}`;
  /** What the file is: "PNG". */
  name: string;
  /** The size it is sent at. */
  sent: { height: number; width: number };
  /** The file's own width. */
  width: number;
}

const ENCODE: Readonly<Record<SentFormat, (image: Bun.Image) => Bun.Image>> = {
  jpeg: (image) => image.jpeg({ quality: 90 }),
  png: (image) => image.png(),
  webp: (image) => image.webp({ quality: 80 }),
};

const encoded = async (path: string, side: number, format: SentFormat) => {
  const image = ENCODE[format](
    new Bun.Image(path).resize(side, side, {
      fit: "inside",
      withoutEnlargement: true,
    })
  );
  const data = await image.toBase64();
  return {
    data,
    mimeType: `image/${format}` as const,
    sent: { width: image.width, height: image.height },
  };
};

/** The picture in its own format, else as WebP, which is far smaller, at half the side each time until it fits. */
const fitted = async (path: string, format: SentFormat) => {
  let made = await encoded(path, SIDE, format);
  for (let side = SIDE; made.data.length > BASE64_BYTES; side /= 2) {
    made = await encoded(path, Math.round(side), "webp");
  }
  return made;
};

/**
 * The picture at `path`, whose bytes say `mime`, as a model is handed it;
 * `damaged` when it does not decode, `vast` when it is past what `Bun.Image`
 * decodes (268,402,689 pixels, or a 256 MiB file).
 */
export const modelPicture = async (
  path: string,
  mime: string
): Promise<ModelPicture | "damaged" | "vast"> => {
  const { as, name } = PICTURES[mime];
  try {
    const { width, height } = await new Bun.Image(path).metadata();
    return { name, width, height, ...(await fitted(path, as)) };
  } catch (error) {
    const code = errnoCode(error);
    if (code === "ERR_IMAGE_TOO_MANY_PIXELS") {
      return "vast";
    }
    if (code?.startsWith("ERR_IMAGE_")) {
      return "damaged";
    }
    throw error;
  }
};
