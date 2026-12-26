import sharp from 'sharp';

export async function receivePhoto(request: Request) {
  const length = Number(request.headers.get('content-length'));
  if (length > 950_000 || request.headers.get('content-type') !== 'image/jpeg' || !request.body)
    throw Error('image');
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > 950_000) {
      await reader.cancel();
      throw Error('size');
    }
    chunks.push(value);
  }
  const bytes = Buffer.concat(chunks);
  if (bytes[0] !== 255 || bytes[1] !== 216 || bytes[2] !== 255) throw Error('format');
  const source = sharp(bytes, { limitInputPixels: 2048 * 2048, failOn: 'warning' });
  const meta = await source.metadata();
  if (
    meta.format !== 'jpeg' ||
    Math.max(meta.width, meta.height) > 2048 ||
    Math.min(meta.width, meta.height) < 40
  )
    throw Error('size');
  // Re-encode even browser-generated JPEGs, stripping EXIF, XMP, GPS and trailing data.
  const clean = await source.rotate().jpeg({ quality: 94 }).toBuffer({ resolveWithObject: true });
  const overview = await sharp(clean.data)
    .resize(1536, 1536, { fit: 'inside', withoutEnlargement: true })
    .jpeg({ quality: 90 })
    .toBuffer();
  return async (region: number[]) => {
    if (region.length !== 4) return [overview];
    const [x, y, r, b] = region;
    if (r - x < 20 || b - y < 10 || (r - x) * (b - y) > 650000) return [overview];
    const { width: w, height: h } = clean.info;
    const left = Math.max(0, Math.floor(((x - 40) * w) / 1000)),
      top = Math.max(0, Math.floor(((y - 40) * h) / 1000));
    const width = Math.min(w, Math.ceil(((r + 40) * w) / 1000)) - left;
    const height = Math.min(h, Math.ceil(((b + 40) * h) / 1000)) - top;
    const crop = await sharp(clean.data)
      .extract({ left, top, width, height })
      .resize(1024, 1024, { fit: 'inside' })
      .jpeg({ quality: 92 })
      .toBuffer();
    return [overview, crop];
  };
}
