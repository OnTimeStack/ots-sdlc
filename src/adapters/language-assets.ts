import { createHash } from "node:crypto";
import { staticAsset } from "../domain/project-layout.js";
// The host supplies immutable Git object identities independently of the working tree.
// A directory name, file extension or NUL character alone never exempts a source file.
export function languageAssets(pins: ReadonlyMap<string, string>) {
  let total = 0;
  return (path: string, data: Buffer) => {
    const vendor = staticAsset.test(path);
    const media =
      /\.(?:png|jpe?g|gif|webp|ico|mp[34]|webm|woff2?|ttf|otf|wasm)$/i.test(
        path,
      );
    if (!media && !vendor) return false;
    const binary = data.includes(0);
    const magic = (hex: string) =>
      data.subarray(0, hex.length / 2).toString("hex") === hex;
    const tag = (n: number, s: string) =>
      data.subarray(n, n + s.length).toString("latin1") === s;
    function knownFormat() {
      if (/\.png$/i.test(path))
        return magic("89504e470d0a1a0a") && tag(12, "IHDR");
      if (/\.jpe?g$/i.test(path)) return magic("ffd8ff");
      if (/\.gif$/i.test(path)) return tag(0, "GIF87a") || tag(0, "GIF89a");
      if (/\.webp$/i.test(path)) return tag(0, "RIFF") && tag(8, "WEBP");
      if (/\.ico$/i.test(path)) return magic("00000100");
      if (/\.mp3$/i.test(path)) return tag(0, "ID3") || magic("fffb");
      if (/\.mp4$/i.test(path)) return tag(4, "ftyp");
      if (/\.webm$/i.test(path)) return magic("1a45dfa3");
      if (/\.woff2?$/i.test(path)) return tag(0, "wOFF") || tag(0, "wOF2");
      if (/\.ttf$/i.test(path)) return magic("00010000");
      if (/\.otf$/i.test(path)) return tag(0, "OTTO");
      if (/\.wasm$/i.test(path)) return magic("0061736d01000000");
      if (/\.onnx$/.test(path)) return binary && magic("08");
      if (/[._-]shard\d+$/.test(path)) return binary;
      return (
        /(?:\.min\.[cm]?js|[-.]wasm[-\w]*\.mjs|[-_]manifest\.json|(?:\/|-)LICENSE)$/.test(
          path,
        ) && !binary
      );
    }
    if (!knownFormat()) {
      if (media || binary) throw Error("invalid-media");
      return false;
    }
    const expected = pins.get(path);
    if (
      !expected ||
      !/^([a-f0-9]{40}|[a-f0-9]{64})$/.test(expected) ||
      !data.length ||
      data.length > 16 * 1024 * 1024 ||
      (total += data.length) > 64 * 1024 * 1024
    )
      throw Error("asset-review-required");
    const hash = createHash(expected.length === 40 ? "sha1" : "sha256")
      .update("blob " + data.length + "\0")
      .update(data)
      .digest("hex");
    if (hash !== expected) throw Error("asset-review-required");
    return true;
  };
}
