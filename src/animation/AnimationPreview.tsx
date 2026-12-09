import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { MindMapDocument } from "../model";
import type { AnimationOptions } from "./options";
import { compileScene, type StructureReport } from "./scene";
import { prepareAnimationFonts, renderSceneFrame } from "./render";

type AnimationPreviewProps = {
  document: MindMapDocument;
  options: AnimationOptions;
  suspended?: boolean;
  onStructureChange?: (report: StructureReport | null) => void;
};

const clampTime = (value: number, duration: number) =>
  Math.max(0, Math.min(duration, value));

function formatTime(value: number): string {
  const seconds = Math.max(0, value);
  const whole = Math.floor(seconds);
  const tenths = Math.floor((seconds - whole) * 10);
  return `${whole}.${tenths}s`;
}

export function AnimationPreview({
  document: doc,
  options,
  suspended = false,
  onStructureChange,
}: AnimationPreviewProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const viewportRef = useRef<HTMLDivElement>(null);
  const [canvasSize, setCanvasSize] = useState<{
    width: number;
    height: number;
  } | null>(null);
  const [fontsReady, setFontsReady] = useState(false);
  const [time, setTime] = useState(0);
  const [isPlaying, setIsPlaying] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const playingRef = useRef(true);
  const suspendedRef = useRef(suspended);
  const timeRef = useRef(0);

  useEffect(() => {
    suspendedRef.current = suspended;
  }, [suspended]);

  const scene = useMemo(
    () => (fontsReady ? compileScene(doc, options) : null),
    [doc, options, fontsReady],
  );

  useLayoutEffect(() => {
    const viewport = viewportRef.current;
    if (!viewport || !scene) return;
    const update = () => {
      const box = viewport.getBoundingClientRect();
      if (box.width < 1 || box.height < 1) return;
      const aspect = scene.frame.width / scene.frame.height;
      const width = Math.min(box.width, box.height * aspect);
      const height = width / aspect;
      setCanvasSize((previous) =>
        previous &&
        Math.abs(previous.width - width) < 0.5 &&
        Math.abs(previous.height - height) < 0.5
          ? previous
          : { width, height },
      );
    };
    update();
    const observer = new ResizeObserver(update);
    observer.observe(viewport);
    return () => observer.disconnect();
  }, [scene]);

  useEffect(() => {
    if (!scene) {
      onStructureChange?.(null);
      return;
    }
    onStructureChange?.({
      layout: scene.layout,
      metrics: scene.metrics,
      notes: scene.structureNotes,
    });
  }, [scene, onStructureChange]);

  useEffect(() => {
    let active = true;
    prepareAnimationFonts()
      .catch(() => undefined)
      .then(() => {
        if (active) setFontsReady(true);
      });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (!scene) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const context = canvas.getContext("2d", { alpha: false });
    if (!context) {
      setError("This browser could not create the preview canvas.");
      return;
    }
    if (canvas.width !== scene.frame.width) canvas.width = scene.frame.width;
    if (canvas.height !== scene.frame.height) canvas.height = scene.frame.height;

    timeRef.current = 0;
    setTime(0);
    playingRef.current = true;
    setIsPlaying(true);

    let frame = 0;
    let last = performance.now();
    let lastDraw = 0;
    let failed = false;

    const draw = (value: number) => {
      try {
        renderSceneFrame(context, scene, value);
        if (!failed) setError(null);
      } catch (reason) {
        failed = true;
        setError(
          `Could not draw the preview: ${reason instanceof Error ? reason.message : String(reason)}`,
        );
      }
    };

    const tick = (now: number) => {
      const delta = Math.min(0.1, Math.max(0, (now - last) / 1000));
      last = now;
      if (!suspendedRef.current && playingRef.current) {
        timeRef.current = clampTime(timeRef.current + delta, scene.duration);
        if (timeRef.current >= scene.duration) {
          playingRef.current = false;
          setIsPlaying(false);
        }
      }
      if (!suspendedRef.current && now - lastDraw >= 1000 / 30) {
        lastDraw = now;
        draw(timeRef.current);
        setTime(timeRef.current);
      }
      frame = window.requestAnimationFrame(tick);
    };
    draw(0);
    frame = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(frame);
  }, [scene]);

  const seek = (value: number) => {
    if (!scene) return;
    const next = clampTime(value, scene.duration);
    timeRef.current = next;
    setTime(next);
    const canvas = canvasRef.current;
    const context = canvas?.getContext("2d");
    if (context) {
      try {
        renderSceneFrame(context, scene, next);
      } catch {
        // The render loop will surface the error.
      }
    }
  };

  const toggle = () => {
    if (!scene) return;
    if (!playingRef.current && timeRef.current >= scene.duration - 0.01) {
      seek(0);
    }
    playingRef.current = !playingRef.current;
    setIsPlaying(playingRef.current);
  };

  const replay = () => {
    seek(0);
    playingRef.current = true;
    setIsPlaying(true);
  };

  return (
    <div className="animation-stage">
      {scene ? (
        <>
          <div className="animation-viewport" ref={viewportRef}>
            <canvas
              ref={canvasRef}
              className="animation-canvas"
              width={scene.frame.width}
              height={scene.frame.height}
              style={
                canvasSize
                  ? { width: canvasSize.width, height: canvasSize.height }
                  : undefined
              }
              aria-label="Animated mind map preview"
            />
          </div>
          <div className="preview-transport">
            <button
              type="button"
              className="button button-quiet preview-play"
              onClick={toggle}
              aria-label={isPlaying ? "Pause preview" : "Play preview"}
            >
              {isPlaying ? "Pause" : timeRef.current >= scene.duration - 0.01 ? "Replay" : "Play"}
            </button>
            <button
              type="button"
              className="icon-button preview-replay"
              onClick={replay}
              aria-label="Replay preview"
              title="Replay"
            >
              ↺
            </button>
            <input
              className="preview-scrubber"
              type="range"
              min="0"
              max={scene.duration}
              step="0.01"
              value={time}
              onChange={(event) => seek(Number(event.target.value))}
              aria-label="Scrub animation"
            />
            <span className="preview-time">
              {formatTime(time)} / {formatTime(scene.duration)}
            </span>
          </div>
          {error && <p className="preview-error" role="alert">{error}</p>}
        </>
      ) : (
        <p className="preview-loading">Preparing the preview…</p>
      )}
    </div>
  );
}
