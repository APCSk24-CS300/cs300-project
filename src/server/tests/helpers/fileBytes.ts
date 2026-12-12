// Small files with real signatures, for the attachment tests.
export const PDF = (extra = 0): Buffer => Buffer.concat([Buffer.from('%PDF-1.7\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF\n'), Buffer.alloc(extra, 0x20)]);
export const PNG = (): Buffer => Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.from('IHDR-not-a-real-image')]);
export const JPEG = (): Buffer => Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.from('JFIF-not-a-real-image')]);
export const WEBP = (): Buffer => Buffer.concat([Buffer.from('RIFF'), Buffer.from([0x10, 0, 0, 0]), Buffer.from('WEBPVP8 not-a-real-image')]);
export const EXE = (): Buffer => Buffer.concat([Buffer.from('MZ'), Buffer.alloc(64, 0)]);
export const TEXT = (): Buffer => Buffer.from('just some text, renamed to look like a picture');
