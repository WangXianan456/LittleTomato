import { useEffect, useRef } from "react";
import { listen } from "@tauri-apps/api/event";
import { availableMonitors, getCurrentWindow, PhysicalPosition } from "@tauri-apps/api/window";
import { gazeTarget, springStep } from "./petPhysics";
import {
  DEFAULT_PHYSICS,
  estimateReleaseVelocity,
  throwFrameRegion,
  throwSpace,
  trimTrail,
  type DragSample,
  type Rect,
  type ThrowState,
} from "./physics";

type PointerPose = { x: number; y: number; windowX: number; windowY: number; pressed: boolean };
type DragPointer = { pointerId: number; screenX: number; screenY: number; buttons: number };
type DragState = {
  pointerId: number;
  lastScreenX: number;
  lastScreenY: number;
  offsetX: number;
  offsetY: number;
  windowX: number;
  windowY: number;
  currentX: number;
  currentY: number;
  ready: boolean;
  active: boolean;
  trail: DragSample[];
  frame: number;
};
type DragApi = {
  begin(pointer: DragPointer): void;
  move(pointer: DragPointer): void;
  end(pointer: DragPointer): void;
  cancel(): void;
};

const DRAG_THRESHOLD = 5;

export function usePetPhysics(reducedMotion: boolean, petSize: number) {
  const stage = useRef<HTMLButtonElement>(null);
  const lift = useRef(() => {});
  const drag = useRef<DragApi>({
    begin() {},
    move() {},
    end() {},
    cancel() {},
  });
  useEffect(() => {
    const element = stage.current;
    if (!element) return;
    const preference = window.matchMedia("(prefers-reduced-motion: reduce)");
    let disposed = false, lifted = false, frame = 0, lastTime = 0;
    let lastPose: PointerPose | null = null;
    let lastSample = 0;
    const target = [0, 0, 0, 0]; // gaze x/y, lift, drag sway
    const position = [0, 0, 0, 0], velocity = [0, 0, 0, 0];
    const disabled = () => reducedMotion || preference.matches || document.hidden;
    function render(time: number) {
      frame = 0;
      if (disposed) return;
      const dt = lastTime ? (time - lastTime) / 1000 : 1 / 60;
      lastTime = time;
      if (time - lastSample > 90) target[3] = 0;
      let moving = false;
      for (let i = 0; i < position.length; i++) {
        const next = springStep(position[i], velocity[i], disabled() ? 0 : target[i], dt);
        position[i] = next.position; velocity[i] = next.velocity;
        moving ||= Math.abs(position[i] - (disabled() ? 0 : target[i])) > .001 || Math.abs(velocity[i]) > .001;
      }
      element!.style.setProperty("--gaze-x", `${position[0] * 3.5}px`);
      element!.style.setProperty("--gaze-y", `${position[1] * 3}px`);
      element!.style.setProperty("--tilt-x", `${-position[1] * 8}deg`);
      element!.style.setProperty("--tilt-y", `${position[0] * 12}deg`);
      element!.style.setProperty("--sway", `${position[3]}deg`);
      element!.style.setProperty("--lift", `${position[2] * -9}px`);
      element!.style.setProperty("--lift-scale", `${1 + position[2] * .04}`);
      element!.dataset.lifted = String(lifted && !disabled());
      if (moving) frame = requestAnimationFrame(render);
    }
    function wake() { if (!frame && !disposed) { lastTime = 0; frame = requestAnimationFrame(render); } }
    function reset() { lifted = false; target.fill(0); wake(); }
    lift.current = () => { lifted = true; target[2] = 1; wake(); };
    const subscription = listen<PointerPose>("pet-pointer", ({ payload }) => {
      if (disposed || disabled()) return;
      const now = performance.now();
      const rect = element.getBoundingClientRect();
      const gaze = gazeTarget(payload.x, payload.y, rect.x + rect.width / 2, rect.y + rect.height / 2);
      target[0] = gaze.x; target[1] = gaze.y;
      if (lifted && !payload.pressed) { lifted = false; target[2] = 0; }
      if (lifted && lastPose) {
        const elapsed = Math.max(16, now - lastSample);
        target[3] = Math.max(-12, Math.min(12, -(payload.windowX - lastPose.windowX) / elapsed * 7));
      } else target[3] = 0;
      lastPose = payload; lastSample = now;
      wake();
    });

    // ---- 真物理：拖拽跟手 + 松手抛掷 ----
    const win = getCurrentWindow();
    let dragState: DragState | null = null;
    let throwFrame = 0;
    let throwState: ThrowState | null = null;

    function cancelThrow() {
      if (throwFrame) cancelAnimationFrame(throwFrame);
      throwFrame = 0;
      throwState = null;
    }
    function applyDrag(state: DragState) {
      const x = Math.round(state.windowX + state.offsetX);
      const y = Math.round(state.windowY + state.offsetY);
      state.currentX = x;
      state.currentY = y;
      void win.setPosition(new PhysicalPosition(x, y)).catch(() => {});
    }
    function scheduleApply(state: DragState) {
      if (state.frame) return;
      state.frame = requestAnimationFrame(() => {
        state.frame = 0;
        if (dragState !== state || !state.active) return;
        applyDrag(state);
      });
    }
    async function startThrow(x: number, y: number, vx: number, vy: number, scale: number) {
      try {
        const [monitors, size] = await Promise.all([availableMonitors(), win.outerSize()]);
        if (disposed) return;
        const areas: Rect[] = monitors.map((monitor) => ({
          x: monitor.workArea.position.x / scale,
          y: monitor.workArea.position.y / scale,
          width: monitor.workArea.size.width / scale,
          height: monitor.workArea.size.height / scale,
        }));
        const panels: Rect[] = monitors.map((monitor) => ({
          x: monitor.position.x / scale,
          y: monitor.position.y / scale,
          width: monitor.size.width / scale,
          height: monitor.size.height / scale,
        }));
        const width = size.width / scale;
        const height = size.height / scale;
        if (!areas.length || !(width > 0) || !(height > 0)) return;
        const space = throwSpace({ areas, panels, width, height, sideAllow: 0 });
        throwState = { x, y, vx, vy };
        let last = performance.now();
        const step = (now: number) => {
          throwFrame = 0;
          if (disposed || !throwState) return;
          const dt = (now - last) / 1000;
          last = now;
          const next = throwFrameRegion(throwState, dt, space, DEFAULT_PHYSICS);
          throwState = { x: next.x, y: next.y, vx: next.vx, vy: next.vy };
          void win
            .setPosition(new PhysicalPosition(Math.round(next.x * scale), Math.round(next.y * scale)))
            .catch(() => {});
          if (next.atRest) {
            throwState = null;
            return;
          }
          throwFrame = requestAnimationFrame(step);
        };
        throwFrame = requestAnimationFrame(step);
      } catch {
        // The window may be closing; nothing to throw.
      }
    }
    drag.current = {
      begin(pointer: DragPointer) {
        cancelThrow();
        const state: DragState = {
          pointerId: pointer.pointerId,
          lastScreenX: pointer.screenX,
          lastScreenY: pointer.screenY,
          offsetX: 0,
          offsetY: 0,
          windowX: 0,
          windowY: 0,
          currentX: 0,
          currentY: 0,
          ready: false,
          active: false,
          trail: [],
          frame: 0,
        };
        dragState = state;
        void win
          .outerPosition()
          .then((position) => {
            if (dragState !== state) return;
            state.windowX = position.x;
            state.windowY = position.y;
            state.currentX = position.x;
            state.currentY = position.y;
            state.ready = true;
            if (state.active) scheduleApply(state);
          })
          .catch(() => {});
      },
      move(pointer: DragPointer) {
        const state = dragState;
        if (!state || pointer.pointerId !== state.pointerId) return;
        if ((pointer.buttons & 1) === 0) {
          drag.current.end(pointer);
          return;
        }
        const now = performance.now();
        const scale = window.devicePixelRatio || 1;
        const dx = (pointer.screenX - state.lastScreenX) * scale;
        const dy = (pointer.screenY - state.lastScreenY) * scale;
        state.lastScreenX = pointer.screenX;
        state.lastScreenY = pointer.screenY;
        state.offsetX += dx;
        state.offsetY += dy;
        state.trail.push({ t: now, x: state.offsetX, y: state.offsetY });
        state.trail = trimTrail(state.trail, now);
        if (!state.active && Math.hypot(state.offsetX, state.offsetY) > DRAG_THRESHOLD * scale) {
          state.active = true;
        }
        if (state.active && state.ready) scheduleApply(state);
      },
      end(pointer: DragPointer) {
        const state = dragState;
        if (!state || pointer.pointerId !== state.pointerId) return;
        dragState = null;
        if (state.frame) {
          cancelAnimationFrame(state.frame);
          state.frame = 0;
        }
        if (!state.ready || !state.active) return;
        // 先把最后一步落到窗口上，再从同一位置开始抛。
        applyDrag(state);
        if (disabled()) return;
        const now = performance.now();
        const release = estimateReleaseVelocity(state.trail, now, DEFAULT_PHYSICS);
        if (!release) return;
        const scale = window.devicePixelRatio || 1;
        void startThrow(
          state.currentX / scale,
          state.currentY / scale,
          release.vx,
          release.vy,
          scale,
        );
      },
      cancel() {
        const state = dragState;
        dragState = null;
        if (state?.frame) cancelAnimationFrame(state.frame);
        cancelThrow();
      },
    };

    preference.addEventListener("change", reset);
    document.addEventListener("visibilitychange", reset);
    wake();
    return () => {
      disposed = true; cancelAnimationFrame(frame); lift.current = () => {};
      drag.current = { begin() {}, move() {}, end() {}, cancel() {} };
      const state = dragState;
      dragState = null;
      if (state?.frame) cancelAnimationFrame(state.frame);
      cancelThrow();
      preference.removeEventListener("change", reset);
      document.removeEventListener("visibilitychange", reset);
      void subscription.then(unlisten => unlisten());
    };
  }, [reducedMotion, petSize]);
  return {
    stage,
    lift: () => lift.current(),
    beginDrag: (pointer: DragPointer) => drag.current.begin(pointer),
    moveDrag: (pointer: DragPointer) => drag.current.move(pointer),
    endDrag: (pointer: DragPointer) => drag.current.end(pointer),
    cancelDrag: () => drag.current.cancel(),
  };
}
