import test from "node:test";
import assert from "node:assert/strict";
import {
  DEFAULT_PHYSICS,
  GRAVITY,
  RESTITUTION,
  estimateReleaseVelocity,
  throwFrameRegion,
  throwSpace,
  throwStepRegion,
  trimTrail,
} from "../src/physics.ts";

const screen = { x: 0, y: 0, width: 1920, height: 1040 };
const windowSize = { width: 300, height: 420 };
const spaceOf = (areas, panels) => throwSpace({ areas, panels, ...windowSize, sideAllow: 0 });

test("gravity pulls the pet down and a floor hit bounces with the restitution", () => {
  const space = spaceOf([screen]);
  const floor = screen.height - windowSize.height;
  const state = { x: 100, y: floor, vx: 0, vy: 1000 };
  const step = throwStepRegion(state, 0.05, space);
  assert.equal(step.y, floor, "the pet never sinks below the work area");
  assert.equal(step.bounced, true);
  assert.ok(step.contacts.includes("floor"));
  const expected = -(1000 + GRAVITY * 0.05) * RESTITUTION;
  assert.ok(Math.abs(step.vy - expected) < 0.001, `vy was ${step.vy}, expected ${expected}`);
});

test("a slow contact settles instead of jittering on the floor", () => {
  const space = spaceOf([screen]);
  const floor = screen.height - windowSize.height;
  const state = { x: 100, y: floor, vx: 5, vy: 10 };
  const step = throwStepRegion(state, 0.01, space);
  assert.equal(step.atRest, true);
  assert.equal(step.vy, 0);
  assert.ok(step.vx < 5, "tangential friction slows the slide");
});

test("a fast throw is integrated in substeps and does not tunnel through a wall", () => {
  const space = spaceOf([screen]);
  const wall = screen.width - windowSize.width;
  const state = { x: wall - 10, y: 100, vx: 3000, vy: 0 };
  const step = throwFrameRegion(state, 0.05, space);
  assert.equal(step.bounced, true);
  assert.ok(step.x <= wall, "the pet stays inside the work area");
  assert.ok(step.vx < 0, "the wall reverses horizontal speed");
});

test("a staggered screen layout only bounces where there is no neighbour", () => {
  const left = { x: 0, y: 0, width: 1920, height: 1080 };
  const right = { x: 1920, y: 600, width: 1920, height: 1080 };
  const space = spaceOf([left, right], [left, right]);
  const seam = left.width - windowSize.width;

  // At this height the right screen has not started yet: the seam is a wall.
  const blocked = throwStepRegion({ x: seam - 5, y: 100, vx: 1000, vy: 0 }, 0.05, space);
  assert.equal(blocked.bounced, true);
  assert.equal(blocked.x, seam);
  assert.ok(blocked.vx < 0);

  // Lower down the right screen is there: the pet crosses the seam.
  const open = throwStepRegion({ x: seam - 5, y: 500, vx: 1000, vy: 0 }, 0.05, space);
  assert.equal(open.bounced, false);
  assert.ok(open.x > seam);
});

test("a floor with another screen below is a doorway, not a ground", () => {
  const top = { x: 0, y: 0, width: 1920, height: 1040 };
  const bottom = { x: 0, y: 1040, width: 1920, height: 1040 };
  const space = spaceOf([top, bottom], [top, bottom]);
  const state = { x: 100, y: top.height - windowSize.height, vx: 0, vy: 500 };
  const step = throwStepRegion(state, 0.05, space);
  assert.equal(step.bounced, false);
  assert.ok(step.y > state.y, "the pet keeps falling into the screen below");
});

test("release speed comes from the recent pointer trail, not the whole drag", () => {
  const now = 2000;
  const trail = [];
  for (let i = 0; i <= 10; i++) trail.push({ t: 1840 + i * 16, x: i * 16, y: 0 });
  const velocity = estimateReleaseVelocity(trail, now, DEFAULT_PHYSICS);
  assert.ok(velocity);
  assert.ok(velocity.vx > 700 && velocity.vx < 1100, `vx was ${velocity.vx}`);
  assert.ok(Math.abs(velocity.vy) < 1e-6);
});

test("a stale or slow release is a gentle drop, not a throw", () => {
  const now = 2000;
  const stale = [
    { t: 1600, x: 0, y: 0 },
    { t: 1700, x: 500, y: 0 },
  ];
  assert.equal(estimateReleaseVelocity(stale, now, DEFAULT_PHYSICS), null);
  const slow = [
    { t: 1900, x: 0, y: 0 },
    { t: 1984, x: 10, y: 0 },
  ];
  assert.equal(estimateReleaseVelocity(slow, now, DEFAULT_PHYSICS), null);
  assert.equal(estimateReleaseVelocity([{ t: now, x: 0, y: 0 }], now, DEFAULT_PHYSICS), null);
});

test("the trail keeps only the recent window", () => {
  const trail = [
    { t: 100, x: 0, y: 0 },
    { t: 200, x: 1, y: 0 },
    { t: 300, x: 2, y: 0 },
  ];
  assert.deepEqual(trimTrail(trail, 350), trail.slice(1));
});
