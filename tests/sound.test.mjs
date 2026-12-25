import test from "node:test";
import assert from "node:assert/strict";
import { playReminderChime } from "../src/sound.ts";

class FakeAudioParam {
  constructor() {
    this.value = 0;
    this.events = [];
  }

  setValueAtTime(value, time) {
    this.events.push({ method: "setValueAtTime", value, time });
  }

  exponentialRampToValueAtTime(value, time) {
    this.events.push({ method: "exponentialRampToValueAtTime", value, time });
  }
}

class FakeOscillator {
  constructor() {
    this.type = "";
    this.frequency = new FakeAudioParam();
    this.connections = [];
    this.startedAt = null;
    this.stoppedAt = null;
  }

  connect(target) {
    this.connections.push(target);
  }

  start(time) {
    this.startedAt = time;
  }

  stop(time) {
    this.stoppedAt = time;
  }
}

class FakeGain {
  constructor() {
    this.gain = new FakeAudioParam();
    this.connections = [];
  }

  connect(target) {
    this.connections.push(target);
  }
}

class FakeAudioContext {
  constructor({ state = "running", currentTime = 0 } = {}) {
    this.state = state;
    this.currentTime = currentTime;
    this.destination = { name: "destination" };
    this.oscillators = [];
    this.gains = [];
    this.resumeCalls = 0;
    this.closeCalls = 0;
    this.resumeImpl = () => Promise.resolve();
    this.closeImpl = () => Promise.resolve();
  }

  createOscillator() {
    const oscillator = new FakeOscillator();
    this.oscillators.push(oscillator);
    return oscillator;
  }

  createGain() {
    const gain = new FakeGain();
    this.gains.push(gain);
    return gain;
  }

  resume() {
    this.resumeCalls += 1;
    return this.resumeImpl();
  }

  close() {
    this.closeCalls += 1;
    return this.closeImpl();
  }
}

function installAudioGlobals(t, AudioContextStub) {
  const previousWindow = Object.getOwnPropertyDescriptor(globalThis, "window");
  const previousAudioContext = Object.getOwnPropertyDescriptor(globalThis, "AudioContext");
  const timers = [];

  globalThis.window = {
    setTimeout(callback, delay) {
      timers.push({ callback, delay });
      return timers.length;
    },
  };
  globalThis.AudioContext = AudioContextStub;

  t.after(() => {
    if (previousWindow) Object.defineProperty(globalThis, "window", previousWindow);
    else delete globalThis.window;
    if (previousAudioContext) Object.defineProperty(globalThis, "AudioContext", previousAudioContext);
    else delete globalThis.AudioContext;
  });

  return timers;
}

function contextStub(context) {
  return function AudioContextStub() {
    return context;
  };
}

function trackUnhandledRejections(t) {
  const rejections = [];
  const listener = (reason) => rejections.push(reason);
  process.on("unhandledRejection", listener);
  t.after(() => process.off("unhandledRejection", listener));
  return rejections;
}

async function flushRejections() {
  await Promise.resolve();
  await new Promise((resolve) => setImmediate(resolve));
  await new Promise((resolve) => setImmediate(resolve));
}

test("schedules two soft sine notes from 660 Hz to 880 Hz and keeps the synchronous API", (t) => {
  const context = new FakeAudioContext({ currentTime: 10 });
  const timers = installAudioGlobals(t, contextStub(context));

  const returned = playReminderChime();

  assert.equal(returned, undefined);
  assert.equal(context.resumeCalls, 0, "a running context should not be resumed");
  assert.equal(context.oscillators.length, 2);
  assert.equal(context.gains.length, 2);
  assert.equal(timers.length, 1);
  assert.equal(timers[0].delay, 1200);

  const frequencies = [660, 880];
  context.oscillators.forEach((oscillator, index) => {
    const start = 10 + index * 0.16;
    assert.equal(oscillator.type, "sine");
    assert.equal(oscillator.frequency.value, frequencies[index]);
    assert.equal(oscillator.startedAt, start);
    assert.equal(oscillator.stoppedAt, start + 0.5);
    assert.deepEqual(oscillator.connections, [context.gains[index]]);
    assert.deepEqual(context.gains[index].connections, [context.destination]);
    assert.deepEqual(context.gains[index].gain.events, [
      { method: "setValueAtTime", value: 0.0001, time: start },
      { method: "exponentialRampToValueAtTime", value: 0.08, time: start + 0.02 },
      { method: "exponentialRampToValueAtTime", value: 0.0001, time: start + 0.45 },
    ]);
  });

  timers[0].callback();
  assert.equal(context.closeCalls, 1);
});

test("resumes a suspended context once before scheduling the notes", (t) => {
  const context = new FakeAudioContext({ state: "suspended" });
  context.resumeImpl = () => {
    context.state = "running";
    return Promise.resolve();
  };
  installAudioGlobals(t, contextStub(context));

  assert.doesNotThrow(() => playReminderChime());
  assert.equal(context.resumeCalls, 1);
  assert.equal(context.state, "running");
  assert.equal(context.oscillators.length, 2);
});

test("a rejected resume() never becomes an unhandled rejection or escapes the call", async (t) => {
  const context = new FakeAudioContext({ state: "suspended" });
  let rejectResume;
  context.resumeImpl = () => new Promise((_, reject) => { rejectResume = reject; });
  const timers = installAudioGlobals(t, contextStub(context));
  const rejections = trackUnhandledRejections(t);

  assert.doesNotThrow(() => playReminderChime());
  assert.equal(context.resumeCalls, 1);
  assert.equal(context.oscillators.length, 2, "the chime is still scheduled");
  assert.equal(timers.length, 1);

  rejectResume(new Error("autoplay blocked"));
  await flushRejections();

  assert.equal(rejections.length, 0, `unexpected unhandled rejection: ${rejections.map(String).join(", ")}`);

  assert.doesNotThrow(() => timers[0].callback());
  await flushRejections();
  assert.equal(context.closeCalls, 1);
});

test("a failing AudioContext constructor returns silently", (t) => {
  const timers = installAudioGlobals(t, class {
    constructor() {
      throw new Error("no audio device");
    }
  });

  assert.doesNotThrow(() => playReminderChime());
  assert.equal(timers.length, 0);
});

test("node creation failures return silently without scheduling cleanup", (t) => {
  let context;
  const timers = installAudioGlobals(t, function AudioContextStub() {
    return context;
  });

  for (const method of ["createOscillator", "createGain"]) {
    context = new FakeAudioContext();
    context[method] = () => {
      throw new Error(`${method} failed`);
    };
    assert.doesNotThrow(() => playReminderChime(), method);
    assert.equal(timers.length, 0, method);
  }
});

test("the cleanup timer closes the context once and a rejected close() stays silent", async (t) => {
  const context = new FakeAudioContext();
  const timers = installAudioGlobals(t, contextStub(context));
  const rejections = trackUnhandledRejections(t);

  playReminderChime();
  assert.equal(timers.length, 1);
  assert.equal(context.closeCalls, 0);
  assert.doesNotThrow(() => timers[0].callback());
  assert.equal(context.closeCalls, 1);
  await flushRejections();
  assert.equal(rejections.length, 0);

  const failing = new FakeAudioContext();
  failing.closeImpl = () => Promise.reject(new Error("already closed"));
  globalThis.AudioContext = contextStub(failing);

  playReminderChime();
  assert.doesNotThrow(() => timers[1].callback());
  await flushRejections();
  assert.equal(rejections.length, 0);
});

test("a synchronous close failure stays silent", (t) => {
  const context = new FakeAudioContext();
  context.closeImpl = () => {
    throw new Error("close threw");
  };
  const timers = installAudioGlobals(t, contextStub(context));

  playReminderChime();
  assert.doesNotThrow(() => timers[0].callback());
  assert.equal(context.closeCalls, 1);
});
