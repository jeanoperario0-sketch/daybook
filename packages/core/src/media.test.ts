import { describe, expect, it } from 'vitest';
import {
  attachmentNameProblem,
  baseMimeType,
  cleanAttachmentName,
  defaultRecordingName,
  fitWithin,
  formatBytes,
  formatDuration,
  isStoredMediaType,
  readImageSize,
  sniffAudioType,
  sniffImageType,
  storedPhotoTypeFor,
} from './media';

const bytes = (...values: (number | string)[]) =>
  new Uint8Array(
    values.flatMap((value) =>
      typeof value === 'string' ? [...value].map((char) => char.charCodeAt(0)) : [value],
    ),
  );

const pad = (data: Uint8Array, length: number) => {
  const out = new Uint8Array(Math.max(length, data.length));
  out.set(data);
  return out;
};

/** A PNG header for a width × height image. */
const pngHeader = (width: number, height: number) => {
  const out = pad(bytes(0x89, 'PNG', 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 'IHDR'), 33);
  new DataView(out.buffer).setUint32(16, width);
  new DataView(out.buffer).setUint32(20, height);
  return out;
};

/** A JPEG with an APP0 segment and then a baseline frame header. */
const jpegHeader = (width: number, height: number) => {
  const out = new Uint8Array(40);
  out.set([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10], 0); // SOI, APP0 length 16
  out.set([0xff, 0xc0, 0x00, 0x11, 0x08], 20); // SOF0 at 2 + 2 + 16
  new DataView(out.buffer).setUint16(25, height);
  new DataView(out.buffer).setUint16(27, width);
  return out;
};

describe('recognising media by content', () => {
  it('recognises image signatures, not names', () => {
    expect(sniffImageType(jpegHeader(1, 1))).toBe('image/jpeg');
    expect(sniffImageType(pngHeader(1, 1))).toBe('image/png');
    expect(sniffImageType(pad(bytes('GIF89a'), 16))).toBe('image/gif');
    expect(sniffImageType(pad(bytes('RIFF', 0, 0, 0, 0, 'WEBP'), 16))).toBe('image/webp');
    expect(sniffImageType(pad(bytes(0, 0, 0, 0x18, 'ftypheic'), 16))).toBe('image/heic');
    expect(sniffImageType(pad(bytes(0, 0, 0, 0x18, 'ftypavif'), 16))).toBe('image/avif');
  });

  it('refuses SVG, HTML, scripts, programs and empty files', () => {
    expect(sniffImageType(bytes('<svg xmlns="http://www.w3.org/2000/svg">'))).toBeNull();
    expect(sniffImageType(bytes('<!DOCTYPE html><script>'))).toBeNull();
    expect(sniffImageType(bytes('MZ', 0x90, 0))).toBeNull();
    expect(sniffImageType(bytes(0x7f, 'ELF'))).toBeNull();
    expect(sniffImageType(new Uint8Array())).toBeNull();
    expect(sniffAudioType(bytes('<html>'))).toBeNull();
  });

  it('recognises recordings', () => {
    expect(sniffAudioType(bytes(0x1a, 0x45, 0xdf, 0xa3, 0x9f))).toBe('audio/webm');
    expect(sniffAudioType(pad(bytes('OggS'), 8))).toBe('audio/ogg');
    expect(sniffAudioType(pad(bytes(0, 0, 0, 0x1c, 'ftypM4A '), 16))).toBe('audio/mp4');
    expect(sniffAudioType(pad(bytes(0, 0, 0, 0x1c, 'ftypheic'), 16))).toBeNull();
    expect(sniffAudioType(pad(bytes('ID3', 4), 8))).toBe('audio/mpeg');
  });

  it('reads image sizes from headers without decoding', () => {
    expect(readImageSize(pngHeader(4032, 3024), 'image/png')).toEqual({
      width: 4032,
      height: 3024,
    });
    expect(readImageSize(jpegHeader(800, 600), 'image/jpeg')).toEqual({ width: 800, height: 600 });
    const gif = pad(bytes('GIF89a', 0x40, 0x01, 0xf0, 0x00), 16);
    expect(readImageSize(gif, 'image/gif')).toEqual({ width: 320, height: 240 });
    expect(readImageSize(bytes(0xff, 0xd8, 0xff), 'image/jpeg')).toBeNull();
    expect(readImageSize(pngHeader(1, 1), 'image/heic')).toBeNull();
  });
});

describe('sizes and types', () => {
  it('scales to the long edge and never enlarges', () => {
    expect(fitWithin(4032, 3024, 2560)).toEqual({ width: 2560, height: 1920 });
    expect(fitWithin(3024, 4032, 480)).toEqual({ width: 360, height: 480 });
    expect(fitWithin(300, 200, 2560)).toEqual({ width: 300, height: 200 });
    expect(fitWithin(10_000, 1, 480)).toEqual({ width: 480, height: 1 });
  });

  it('keeps PNG for screenshots and transparency, JPEG for the rest', () => {
    expect(storedPhotoTypeFor('image/png')).toBe('image/png');
    expect(storedPhotoTypeFor('image/gif')).toBe('image/png');
    expect(storedPhotoTypeFor('image/heic')).toBe('image/jpeg');
    expect(storedPhotoTypeFor('image/webp')).toBe('image/jpeg');
  });

  it('accepts only stored types', () => {
    expect(baseMimeType('audio/webm;codecs=opus')).toBe('audio/webm');
    expect(isStoredMediaType('audio/webm')).toBe(true);
    expect(isStoredMediaType('image/svg+xml')).toBe(false);
    expect(isStoredMediaType('text/html')).toBe(false);
  });
});

describe('names and labels', () => {
  it('cleans display names and explains problems', () => {
    expect(cleanAttachmentName('  Beach\u202Egpj.exe  ')).toBe('Beachgpj.exe');
    expect(cleanAttachmentName('Line\nbreak')).toBe('Linebreak');
    expect(attachmentNameProblem('   ')).toBe('Give it a name.');
    expect(attachmentNameProblem('x'.repeat(121))).toMatch(/120/);
    expect(attachmentNameProblem('Morning walk')).toBeNull();
    expect(attachmentNameProblem('../../etc/passwd')).toBeNull(); // only ever shown, never a path
  });

  it('formats durations, sizes and default names', () => {
    expect(formatDuration(0)).toBe('0:00');
    expect(formatDuration(247_000)).toBe('4:07');
    expect(formatDuration(3_729_000)).toBe('1:02:09');
    expect(formatBytes(900)).toBe('900 B');
    expect(formatBytes(840 * 1024)).toBe('840 KB');
    expect(formatBytes(3.4 * 1024 * 1024)).toBe('3.4 MB');
    expect(formatBytes(10_249 * 1024 * 1024)).toBe('10 GB');
    expect(defaultRecordingName(new Date(2026, 11, 21, 9, 5))).toBe('Voice note 09:05');
  });
});
