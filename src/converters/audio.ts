import { Mp3Encoder } from '@breezystack/lamejs';

export interface PcmSource {
  numberOfChannels: number;
  sampleRate: number;
  length: number;
  getChannelData(channel: number): Float32Array;
}

const MP3_BLOCK = 1152;
const MP3_KBPS = 192;

function floatToInt16(samples: Float32Array): Int16Array {
  const out = new Int16Array(samples.length);
  for (let index = 0; index < samples.length; index += 1) {
    const value = Math.max(-1, Math.min(1, samples[index]));
    out[index] = value < 0 ? value * 0x8000 : value * 0x7fff;
  }
  return out;
}

/** Decode any container the WebView's audio decoder understands, including video with an audio track. */
export async function decodeAudio(bytes: Uint8Array): Promise<PcmSource> {
  const Ctor =
    window.AudioContext ??
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctor) throw new Error('This device has no audio decoder.');
  const context = new Ctor();
  try {
    const copy = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
    return await context.decodeAudioData(copy);
  } catch {
    throw new Error('This device could not decode the audio in that file.');
  } finally {
    void context.close();
  }
}

function writeAscii(bytes: Uint8Array, offset: number, text: string): void {
  for (let index = 0; index < text.length; index += 1) bytes[offset + index] = text.charCodeAt(index);
}

export function encodeWav(buffer: PcmSource): Uint8Array {
  const channels = Math.min(2, buffer.numberOfChannels);
  const frames = buffer.length;
  const sampleRate = buffer.sampleRate;
  const bytesPerSample = 2;
  const dataSize = frames * channels * bytesPerSample;
  const out = new Uint8Array(44 + dataSize);
  const view = new DataView(out.buffer);

  writeAscii(out, 0, 'RIFF');
  view.setUint32(4, 36 + dataSize, true);
  writeAscii(out, 8, 'WAVE');
  writeAscii(out, 12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, channels, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * channels * bytesPerSample, true);
  view.setUint16(32, channels * bytesPerSample, true);
  view.setUint16(34, 16, true);
  writeAscii(out, 36, 'data');
  view.setUint32(40, dataSize, true);

  const data = Array.from({ length: channels }, (_, channel) => buffer.getChannelData(channel));
  let offset = 44;
  for (let frame = 0; frame < frames; frame += 1) {
    for (let channel = 0; channel < channels; channel += 1) {
      const value = Math.max(-1, Math.min(1, data[channel][frame]));
      view.setInt16(offset, value < 0 ? value * 0x8000 : value * 0x7fff, true);
      offset += 2;
    }
  }
  return out;
}

export function encodeMp3(buffer: PcmSource, kbps = MP3_KBPS): Uint8Array {
  const channels = Math.min(2, buffer.numberOfChannels);
  const encoder = new Mp3Encoder(channels, buffer.sampleRate, kbps);
  const left = floatToInt16(buffer.getChannelData(0));
  const right = channels === 2 ? floatToInt16(buffer.getChannelData(1)) : null;
  const chunks: Uint8Array[] = [];
  let total = 0;

  const push = (encoded: Uint8Array) => {
    if (!encoded.length) return;
    chunks.push(encoded);
    total += encoded.length;
  };

  for (let offset = 0; offset < left.length; offset += MP3_BLOCK) {
    const leftBlock = left.subarray(offset, offset + MP3_BLOCK);
    push(
      right
        ? encoder.encodeBuffer(leftBlock, right.subarray(offset, offset + MP3_BLOCK))
        : encoder.encodeBuffer(leftBlock),
    );
  }
  push(encoder.flush());

  const out = new Uint8Array(total);
  let position = 0;
  for (const chunk of chunks) {
    out.set(chunk, position);
    position += chunk.length;
  }
  return out;
}

export async function convertAudio(bytes: Uint8Array, to: string): Promise<Uint8Array> {
  const pcm = await decodeAudio(bytes);
  if (to === 'wav') return encodeWav(pcm);
  if (to === 'mp3') return encodeMp3(pcm);
  throw new Error(`Unsupported audio type: .${to}`);
}
