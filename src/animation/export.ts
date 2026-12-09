import {
  AudioBufferSource,
  BufferTarget,
  CanvasSource,
  Mp4OutputFormat,
  Output,
  Quality,
  WebMOutputFormat,
  canEncodeAudio,
  canEncodeVideo,
  type AudioCodec,
  type VideoCodec,
} from "mediabunny";
import { GIFEncoder, applyPalette, quantize } from "gifenc";
import type { MindMapDocument } from "../model";
import type { AnimationOptions, VideoFormat } from "./options";
import {
  compileScene,
  type Scene,
} from "./scene";
import { prepareAnimationFonts, renderSceneFrame } from "./render";

const VIDEO_FPS = 30;
const GIF_FPS = 12.5;

export type ProgressCallback = (progress: number) => void;

export function planVideoFrames(
  durationSeconds: number,
  fps = VIDEO_FPS,
): { count: number; lastTime: number } {
  const count = Math.max(1, Math.round(durationSeconds * fps));
  return { count, lastTime: (count - 1) / fps };
}

export function slugify(value: string): string {
  const slug = value
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/ß/g, "ss")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 48)
    .replace(/-+$/g, "");
  return slug || "mind-map";
}

export function animationFileName(title: string, extension: string): string {
  return `mind-map-${slugify(title)}.${extension}`;
}

export function gifFrameSize(aspect: AnimationOptions["aspect"]): {
  width: number;
  height: number;
} {
  if (aspect === "1:1") return { width: 960, height: 960 };
  if (aspect === "9:16") return { width: 540, height: 960 };
  return { width: 960, height: 540 };
}

function rootTitle(scene: Scene): string {
  const root = scene.nodes.find((node) => node.id === scene.rootId);
  return (
    scene.options.title.trim() ||
    (scene.title?.text ?? "") ||
    root?.text ||
    "mind map"
  );
}

function download(blob: Blob, fileName: string): void {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = fileName;
  anchor.rel = "noopener";
  document.body.append(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 5000);
}

const yieldChannel =
  typeof MessageChannel === "function" ? new MessageChannel() : null;
const yieldQueue: Array<() => void> = [];
if (yieldChannel) {
  yieldChannel.port1.onmessage = () => yieldQueue.shift()?.();
}

function yieldToBrowser(): Promise<void> {
  if (!yieldChannel) {
    return new Promise((resolve) => window.setTimeout(resolve, 0));
  }
  return new Promise((resolve) => {
    yieldQueue.push(resolve);
    yieldChannel.port2.postMessage(null);
  });
}

function createSurface(
  width: number,
  height: number,
  readFrequently = false,
): {
  canvas: HTMLCanvasElement;
  context: CanvasRenderingContext2D;
} {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext("2d", {
    alpha: false,
    willReadFrequently: readFrequently,
  });
  if (!context) throw new Error("This browser could not create a drawing surface.");
  return { canvas, context };
}

function videoBitrate(width: number, height: number, fps = VIDEO_FPS): number {
  return Math.round(Math.min(24_000_000, Math.max(6_000_000, width * height * fps * 0.2)));
}

function trimAudioBuffer(
  context: AudioContext,
  buffer: AudioBuffer,
  durationSeconds: number,
): AudioBuffer {
  const frames = Math.min(
    buffer.length,
    Math.max(1, Math.ceil(durationSeconds * buffer.sampleRate)),
  );
  const channels = Math.min(2, buffer.numberOfChannels);
  if (frames >= buffer.length && channels === buffer.numberOfChannels) return buffer;
  const trimmed = context.createBuffer(channels, frames, buffer.sampleRate);
  for (let channel = 0; channel < channels; channel += 1) {
    trimmed.copyToChannel(buffer.getChannelData(channel).subarray(0, frames), channel);
  }
  return trimmed;
}

async function decodeAudio(
  file: File,
  durationSeconds: number,
): Promise<AudioBuffer> {
  const context = new AudioContext({ sampleRate: 48000, latencyHint: "playback" });
  try {
    const decoded = await context.decodeAudioData(await file.arrayBuffer());
    return trimAudioBuffer(context, decoded, durationSeconds);
  } finally {
    await context.close().catch(() => undefined);
  }
}

async function pickVideoCodec(
  format: VideoFormat,
  width: number,
  height: number,
  quality: Quality,
): Promise<VideoCodec | null> {
  const candidates: VideoCodec[] =
    format === "mp4" ? ["avc"] : ["vp9", "vp8"];
  for (const codec of candidates) {
    try {
      if (
        await canEncodeVideo(codec, {
          width,
          height,
          quality,
          frameRate: VIDEO_FPS,
        })
      ) {
        return codec;
      }
    } catch {
      // Unsupported candidates are expected; try the next one.
    }
  }
  return null;
}

function mimeFor(format: VideoFormat): string {
  return format === "mp4" ? "video/mp4" : "video/webm";
}

async function encodeDeterministic(
  scene: Scene,
  format: VideoFormat,
  onProgress: ProgressCallback,
  audioFile: File | null,
): Promise<void> {
  const { width, height } = scene.frame;
  const bitrate = videoBitrate(width, height);
  const quality = new Quality({ bitrate, bitrateMode: "variable" });
  const codec = await pickVideoCodec(format, width, height, quality);
  if (!codec) {
    throw new Error(
      format === "mp4"
        ? "This browser cannot encode MP4 (H.264). Choose WebM instead, or use a Chromium-based browser."
        : "This browser cannot encode WebM video. Try a recent version of Chrome, Edge or Firefox.",
    );
  }

  const audioCodec: AudioCodec = format === "mp4" ? "aac" : "opus";
  let audio: AudioBuffer | null = null;
  if (audioFile) {
    onProgress(0.01);
    audio = await decodeAudio(audioFile, scene.duration);
    const supported = await canEncodeAudio(audioCodec, {
      numberOfChannels: audio.numberOfChannels,
      sampleRate: audio.sampleRate,
      quality: new Quality("high"),
    });
    if (!supported) {
      throw new Error(
        `This browser cannot encode ${format === "mp4" ? "AAC" : "Opus"} audio. Try the other video format.`,
      );
    }
  }

  const { canvas, context } = createSurface(width, height);
  const outputFormat =
    format === "mp4" ? new Mp4OutputFormat({ fastStart: "in-memory" }) : new WebMOutputFormat();
  const target = new BufferTarget();
  const output = new Output({ format: outputFormat, target });
  const videoSource = new CanvasSource(canvas, {
    codec,
    quality,
    keyFrameInterval: 2,
    latencyMode: "quality",
  });
  output.addVideoTrack(videoSource, { frameRate: VIDEO_FPS });

  let audioSource: AudioBufferSource | null = null;
  if (audio) {
    audioSource = new AudioBufferSource({
      codec: audioCodec,
      quality: new Quality("high"),
    });
    output.addAudioTrack(audioSource);
  }

  output.setMetadataTags({
    title: rootTitle(scene),
    description: "Animated mind map",
    date: new Date(),
  });

  try {
    await output.start();
    if (audioSource && audio) {
      await audioSource.add(audio);
      onProgress(0.04);
    }

    const { count } = planVideoFrames(scene.duration, VIDEO_FPS);
    for (let index = 0; index < count; index += 1) {
      const time = index / VIDEO_FPS;
      renderSceneFrame(context, scene, time);
      await videoSource.add(time, 1 / VIDEO_FPS);
      onProgress(0.05 + (0.9 * (index + 1)) / count);
      if (index % 5 === 4) await yieldToBrowser();
    }

    await output.finalize();
    const buffer = target.buffer;
    if (!buffer) throw new Error("The video encoder produced no data.");
    download(
      new Blob([buffer], { type: mimeFor(format) }),
      animationFileName(rootTitle(scene), format),
    );
    onProgress(1);
  } catch (reason) {
    await output.cancel().catch(() => undefined);
    throw reason;
  }
}

function pickRecorderMime(format: VideoFormat): string {
  const candidates =
    format === "mp4"
      ? ["video/mp4;codecs=avc1.42E01E", "video/mp4"]
      : ["video/webm;codecs=vp9", "video/webm;codecs=vp8", "video/webm"];
  for (const candidate of candidates) {
    if (MediaRecorder.isTypeSupported(candidate)) return candidate;
  }
  throw new Error(
    format === "mp4"
      ? "This browser cannot record MP4 video. Choose WebM instead."
      : "This browser cannot record WebM video.",
  );
}

async function encodeWithMediaRecorder(
  scene: Scene,
  format: VideoFormat,
  onProgress: ProgressCallback,
  audioFile: File | null,
): Promise<void> {
  if (typeof MediaRecorder === "undefined") {
    throw new Error("This browser cannot record video.");
  }
  const mimeType = pickRecorderMime(format);
  const { canvas, context } = createSurface(scene.frame.width, scene.frame.height);
  renderSceneFrame(context, scene, 0);
  const stream = canvas.captureStream(VIDEO_FPS);
  if (stream.getVideoTracks().length === 0) {
    throw new Error("This browser could not capture the animation canvas.");
  }

  let audioContext: AudioContext | null = null;
  let audioSource: AudioBufferSourceNode | null = null;
  const audio = audioFile ? await decodeAudio(audioFile, scene.duration) : null;
  if (audio) {
    audioContext = new AudioContext();
    const destination = audioContext.createMediaStreamDestination();
    audioSource = audioContext.createBufferSource();
    audioSource.buffer = audio;
    audioSource.connect(destination);
    for (const track of destination.stream.getAudioTracks()) {
      stream.addTrack(track);
    }
    await audioContext.resume().catch(() => undefined);
  }

  const recorder = new MediaRecorder(stream, {
    mimeType,
    videoBitsPerSecond: videoBitrate(scene.frame.width, scene.frame.height),
    audioBitsPerSecond: 192_000,
  });
  const chunks: BlobPart[] = [];
  const finished = new Promise<Blob>((resolve, reject) => {
    recorder.ondataavailable = (event) => {
      if (event.data.size > 0) chunks.push(event.data);
    };
    recorder.onerror = () => reject(new Error("Video recording failed."));
    recorder.onstop = () => {
      if (chunks.length === 0) {
        reject(new Error("The browser produced an empty recording."));
        return;
      }
      resolve(new Blob(chunks, { type: mimeType }));
    };
  });
  void finished.catch(() => undefined);

  try {
    recorder.start(200);
    audioSource?.start();
    const started = performance.now();
    await new Promise<void>((resolve, reject) => {
      const tick = (now: number) => {
        try {
          const elapsed = Math.min(scene.duration, (now - started) / 1000);
          renderSceneFrame(context, scene, elapsed);
          onProgress(Math.min(0.99, elapsed / scene.duration));
          if (elapsed < scene.duration) {
            window.requestAnimationFrame(tick);
          } else {
            window.setTimeout(resolve, 260);
          }
        } catch (reason) {
          reject(reason);
        }
      };
      window.requestAnimationFrame(tick);
    });

    if (recorder.state !== "inactive") recorder.stop();
    const blob = await finished;
    download(blob, animationFileName(rootTitle(scene), format));
    onProgress(1);
  } finally {
    if (recorder.state !== "inactive") recorder.stop();
    if (audioSource) {
      try {
        audioSource.stop();
      } catch {
        // Already stopped.
      }
      audioSource.disconnect();
    }
    await audioContext?.close().catch(() => undefined);
    for (const track of stream.getTracks()) track.stop();
  }
}

async function exportGif(
  scene: Scene,
  onProgress: ProgressCallback,
): Promise<void> {
  const { width, height } = gifFrameSize(scene.options.aspect);
  const scale = width / scene.frame.width;
  const { context } = createSurface(width, height, true);
  const frameCount = Math.max(2, Math.round(scene.duration * GIF_FPS));
  const render = (frame: number) => {
    context.setTransform(1, 0, 0, 1, 0, 0);
    context.clearRect(0, 0, width, height);
    context.setTransform(scale, 0, 0, scale, 0, 0);
    renderSceneFrame(context, scene, frame / GIF_FPS);
    context.setTransform(1, 0, 0, 1, 0, 0);
    return context.getImageData(0, 0, width, height);
  };

  const samples = Math.min(4, frameCount);
  const sample = new Uint8ClampedArray(
    width * height * 4 * Math.max(1, samples),
  );
  for (let index = 0; index < samples; index += 1) {
    const frame = Math.round((index / Math.max(1, samples - 1)) * (frameCount - 1));
    sample.set(render(frame).data, index * width * height * 4);
    onProgress((index + 1) / samples * 0.08);
    await yieldToBrowser();
  }
  const palette = quantize(sample, 256);

  const encoder = GIFEncoder();
  const delay = Math.round(1000 / GIF_FPS);
  for (let index = 0; index < frameCount; index += 1) {
    const image = render(index);
    const indexed = applyPalette(image.data, palette);
    encoder.writeFrame(indexed, width, height, {
      palette: index === 0 ? palette : undefined,
      delay,
      repeat: 0,
    });
    if (index % 2 === 1) {
      onProgress(0.08 + (0.9 * (index + 1)) / frameCount);
    }
    if (index % 4 === 3) await yieldToBrowser();
  }
  encoder.finish();
  const bytes = encoder.bytes();
  download(
    new Blob([bytes], { type: "image/gif" }),
    animationFileName(rootTitle(scene), "gif"),
  );
  onProgress(1);
}

export async function exportAnimation(
  document_: MindMapDocument,
  options: AnimationOptions,
  format: VideoFormat,
  onProgress: ProgressCallback = () => undefined,
  audioFile?: File | null,
): Promise<void> {
  onProgress(0);
  await prepareAnimationFonts();
  const scene = compileScene(document_, options);
  if (format === "gif") {
    await exportGif(scene, onProgress);
    return;
  }

  const webCodecs =
    typeof globalThis.VideoEncoder === "function" &&
    typeof globalThis.VideoFrame === "function";
  if (webCodecs) {
    const quality = new Quality({
      bitrate: videoBitrate(scene.frame.width, scene.frame.height),
      bitrateMode: "variable",
    });
    const codec = await pickVideoCodec(
      format,
      scene.frame.width,
      scene.frame.height,
      quality,
    );
    if (codec) {
      await encodeDeterministic(scene, format, onProgress, audioFile ?? null);
      return;
    }
  }
  await encodeWithMediaRecorder(scene, format, onProgress, audioFile ?? null);
}
