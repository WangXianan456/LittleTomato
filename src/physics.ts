/**
 * 抛掷物理：重力积分、边界反弹与屏间穿越。
 *
 * 输入是坐标与 dt，输出是下一帧状态；不读时钟、不写样式、不碰窗口。
 * 坐标全部是逻辑像素（窗口位置 = 物理像素 / 缩放系数），这样不同 DPI 下手感一致。
 */
export type Rect = { x: number; y: number; width: number; height: number };
export type ContactEdge = "left" | "right" | "ceiling" | "floor";
export type ThrowState = { x: number; y: number; vx: number; vy: number };
export type PhysicsParams = {
  gravity: number;
  restitution: number;
  groundFriction: number;
  ceilingBounce: boolean;
  throwPower: number;
};
export type ThrowBounds = { minX: number; minY: number; maxX: number; maxY: number };
export type ThrowSpace = {
  bounds: ThrowBounds[];
  areas: Rect[];
  panels: Rect[];
  width: number;
  height: number;
  sideAllow: number;
};
/** 一次轨迹采样（t = performance.now() 时间戳 ms；x/y = 指针相对起点的位移 px）。 */
export type DragSample = { t: number; x: number; y: number };

export const GRAVITY = 1400;
export const RESTITUTION = 0.78;
export const GROUND_FRICTION = 2.5;
export const DEFAULT_PHYSICS: PhysicsParams = {
  gravity: GRAVITY,
  restitution: RESTITUTION,
  groundFriction: GROUND_FRICTION,
  ceilingBounce: true,
  throwPower: 1,
};

/** 法向速度低于它就贴住（px/s），否则重力持续压向同一面时每帧反弹，表现为贴面抖动。 */
export const REST_NORMAL = 40;
export const REST_TANGENT = 15;
export const REST_NORMAL_EPS = 1;

/** 单步最大 dt（s）：防后台卡顿恢复后的巨帧跳变。 */
export const MAX_STEP_DT = 0.05;

/** 单步允许的最大位移（px）：一帧位移超过它就拆成多步积分。 */
export const SUBSTEP_PX = 8;
export const SUBSTEP_MAX = 64;

/** 拖拽轨迹保留窗口（ms）。 */
export const TRAIL_KEEP_MS = 200;
/** 初速估算窗口（ms）。 */
export const RELEASE_WINDOW_MS = 150;
/** 松手前停顿超过它即温柔放下（不带残余速度）。 */
export const RELEASE_STALE_MS = 150;
/** 窗口太短视为不可估算（ms）。 */
export const MIN_SPAN_MS = 20;
/** 分段速度的最小 dt（ms）：过密采样向前合并。 */
export const SEG_MIN_DT_MS = 8;
/** 低于此速度即不抛（原地放下），px/s。 */
export const DEAD_ZONE_SPEED = 500;
/** 甩出速度软上限（px/s）：cap×(1-e^(-s/cap))，渐近不超过 cap。 */
export const MAX_THROW_SPEED = 3600;
export const PEAK_WEIGHT = 0.5;
export const ACCEL_REF = 8000;
export const ACCEL_GAIN_MAX = 0.6;

export const rectRight = (r: Rect) => r.x + r.width;
export const rectBottom = (r: Rect) => r.y + r.height;

/** 点落在哪块矩形里；没有则返回 -1。 */
export function indexAtPoint(areas: readonly Rect[], x: number, y: number) {
  for (let i = 0; i < areas.length; i++) {
    const a = areas[i];
    if (x >= a.x && x < rectRight(a) && y >= a.y && y < rectBottom(a)) return i;
  }
  return -1;
}

/** 离该点最近的一块矩形（按矩形上的最近点算距离）。 */
export function nearestIndex(areas: readonly Rect[], x: number, y: number) {
  let best = -1;
  let bestDistance = Infinity;
  for (let i = 0; i < areas.length; i++) {
    const a = areas[i];
    const dx = x - Math.min(Math.max(x, a.x), rectRight(a));
    const dy = y - Math.min(Math.max(y, a.y), rectBottom(a));
    const distance = dx * dx + dy * dy;
    if (distance < bestDistance) {
      bestDistance = distance;
      best = i;
    }
  }
  return best;
}

/** 单块工作区内，窗口左上角的允许范围。 */
export function throwBoundsIn(area: Rect, width: number, height: number, sideAllow: number): ThrowBounds {
  return {
    minX: area.x - sideAllow,
    minY: area.y,
    maxX: rectRight(area) - width + sideAllow,
    maxY: rectBottom(area) - height,
  };
}

/** 多屏抛掷空间：每块屏一套边界，而不是整个桌面一个大外接矩形（外接矩形含空洞）。 */
export function throwSpace(o: {
  areas: Rect[];
  panels?: Rect[];
  width: number;
  height: number;
  sideAllow: number;
}): ThrowSpace {
  return {
    bounds: o.areas.map((a) => throwBoundsIn(a, o.width, o.height, o.sideAllow)),
    areas: o.areas,
    panels: o.panels && o.panels.length === o.areas.length ? o.panels : o.areas,
    width: o.width,
    height: o.height,
    sideAllow: o.sideAllow,
  };
}

/** 窗口当前归属哪块屏：中心所在屏，落进空洞时取最近的一块。 */
export function screenOfBox(space: ThrowSpace, x: number, y: number) {
  const cx = x + space.width / 2;
  const cy = y + space.height / 2;
  const hit = indexAtPoint(space.areas, cx, cy);
  return hit >= 0 ? hit : nearestIndex(space.areas, cx, cy);
}

export type ThrowHit = { edge: ContactEdge; speed: number };

const CONTACT_NORMALS: Readonly<Record<ContactEdge, { nx: number; ny: number }>> = {
  left: { nx: 1, ny: 0 },
  right: { nx: -1, ny: 0 },
  ceiling: { nx: 0, ny: 1 },
  floor: { nx: 0, ny: -1 },
};

export type ContactResult = { vx: number; vy: number; normalSpeed: number; tangentSpeed: number };

/** 把撞击后的速度按接触面法向与切向分解：法向按恢复系数反弹，切向按摩擦衰减。 */
export function resolveContact(
  speed: { readonly vx: number; readonly vy: number },
  edge: ContactEdge,
  physics: PhysicsParams,
  dt: number,
): ContactResult {
  const { nx, ny } = CONTACT_NORMALS[edge];
  const tx = -ny;
  const ty = nx;
  const vn = speed.vx * nx + speed.vy * ny;
  const vt = speed.vx * tx + speed.vy * ty;
  // 法向速度低于阈值就归零：否则重力持续压向同一面时每帧都被反弹回去，表现为贴面抖动。
  const normalSpeed = Math.abs(vn) < REST_NORMAL ? 0 : Math.abs(vn) * physics.restitution;
  const tangentSpeed = vt * Math.max(0, 1 - physics.groundFriction * dt);
  return {
    vx: normalSpeed * nx + tangentSpeed * tx,
    vy: normalSpeed * ny + tangentSpeed * ty,
    normalSpeed,
    tangentSpeed,
  };
}

/** 本步接触是否都已静止：每个接触面的法向速度≈0 且切向速度低于阈值。 */
export function isRestingOnContacts(
  edges: readonly ContactEdge[],
  speed: { readonly vx: number; readonly vy: number },
) {
  if (edges.length === 0) return false;
  return edges.every((edge) => {
    const { nx, ny } = CONTACT_NORMALS[edge];
    const normal = Math.abs(speed.vx * nx + speed.vy * ny);
    const tangent = Math.abs(speed.vx * -ny + speed.vy * nx);
    return normal < REST_NORMAL_EPS && tangent < REST_TANGENT;
  });
}

/** 一帧该积几步（整数 ≥ 1）：高速时拆多步，避免一帧跨过落地与反弹那几帧。 */
export function throwSubsteps(vx: number, vy: number, dt: number) {
  const travel = Math.hypot(vx, vy) * Math.min(Math.max(dt, 0), MAX_STEP_DT);
  if (!(travel > SUBSTEP_PX)) return 1;
  return Math.min(SUBSTEP_MAX, Math.ceil(travel / SUBSTEP_PX));
}

export type ThrowResult = ThrowState & {
  screen: number;
  bounced: boolean;
  atRest: boolean;
  hit: ThrowHit | null;
  contacts: ContactEdge[];
};

/** 多屏抛掷步进：边界取窗口中心所在屏，越界后看越界侧有没有别的屏；有就放行跨屏。 */
export function throwStepRegion(
  s: ThrowState,
  dtRaw: number,
  space: ThrowSpace,
  physics: PhysicsParams = DEFAULT_PHYSICS,
): ThrowResult {
  const dt = Math.min(Math.max(dtRaw, 0), MAX_STEP_DT);
  let { x, y, vx, vy } = s;
  vy += physics.gravity * dt;
  x += vx * dt;
  y += vy * dt;
  if (space.areas.length === 0) {
    return { x, y, vx, vy, screen: -1, bounced: false, atRest: false, hit: null, contacts: [] };
  }

  const h = space.height;
  let bounced = false;
  let hit: ThrowHit | null = null;
  const contacts: ContactEdge[] = [];
  const record = (edge: ContactEdge, speed: number) => {
    contacts.push(edge);
    if (hit === null || speed > hit.speed) hit = { edge, speed };
  };

  // 横向：边界来自窗口中心所在屏；越界侧有邻屏就放行，没有才反弹。
  let cur = screenOfBox(space, x, y);
  let b = space.bounds[cur];
  let a = space.areas[cur];
  let pa = space.panels[cur] || a;
  const cy = y + h / 2;
  if (x < b.minX) {
    if (indexAtPoint(space.panels, pa.x - 1, cy) < 0) {
      record("left", Math.abs(vx));
      x = b.minX;
      const out = resolveContact({ vx, vy }, "left", physics, dt);
      vx = out.vx;
      vy = out.vy;
      bounced = true;
    }
  } else if (x > b.maxX) {
    if (indexAtPoint(space.panels, rectRight(pa), cy) < 0) {
      record("right", Math.abs(vx));
      x = b.maxX;
      const out = resolveContact({ vx, vy }, "right", physics, dt);
      vx = out.vx;
      vy = out.vy;
      bounced = true;
    }
  }

  // 纵向：横向若被夹回，中心可能已换屏，重新定位。
  cur = screenOfBox(space, x, y);
  b = space.bounds[cur];
  a = space.areas[cur];
  pa = space.panels[cur] || a;
  const cx = x + space.width / 2;
  if (y < b.minY) {
    // ceilingBounce=false：顶部无边界，不夹不弹——飞出屏幕顶部，靠重力落回。
    if (physics.ceilingBounce && indexAtPoint(space.panels, cx, pa.y - 1) < 0) {
      record("ceiling", Math.abs(vy));
      y = b.minY;
      const out = resolveContact({ vx, vy }, "ceiling", physics, dt);
      vx = out.vx;
      vy = out.vy;
      bounced = true;
    }
  } else if (y >= b.maxY) {
    // 下方还有一块屏（上下排布的桌面）⇒ 不当地面，继续往下掉。
    if (indexAtPoint(space.panels, cx, rectBottom(pa)) < 0) {
      record("floor", Math.abs(vy));
      y = b.maxY;
      const out = resolveContact({ vx, vy }, "floor", physics, dt);
      vx = out.vx;
      vy = out.vy;
      bounced = true;
    }
  }

  return {
    x,
    y,
    vx,
    vy,
    screen: screenOfBox(space, x, y),
    bounced,
    atRest: isRestingOnContacts(contacts, { vx, vy }),
    hit,
    contacts,
  };
}

/** 一帧细分积分：高速时拆多子步防穿透，归约本帧碰边、最重撞击与接触面。 */
export function throwFrameRegion(
  s: ThrowState,
  dtRaw: number,
  space: ThrowSpace,
  physics: PhysicsParams = DEFAULT_PHYSICS,
): ThrowResult {
  const substeps = throwSubsteps(s.vx, s.vy, dtRaw);
  if (substeps === 1) return throwStepRegion(s, dtRaw, space, physics);
  const subDt = Math.min(Math.max(dtRaw, 0), MAX_STEP_DT) / substeps;
  let res = throwStepRegion(s, subDt, space, physics);
  let bounced = res.bounced;
  let hit = res.hit;
  const contacts: ContactEdge[] = [...res.contacts];
  for (let i = 1; i < substeps && !res.atRest; i++) {
    res = throwStepRegion(res, subDt, space, physics);
    if (res.bounced) bounced = true;
    if (res.hit !== null && (hit === null || res.hit.speed > hit.speed)) hit = res.hit;
    for (const edge of res.contacts) {
      if (!contacts.includes(edge)) contacts.push(edge);
    }
  }
  return { ...res, bounced, hit, contacts };
}

/** 软钳速：cap×(1-e^(-s/cap))，任意速度下单调可区分、渐近不超过 cap。 */
export function softClampSpeed(speed: number) {
  if (speed <= 0) return 0;
  return MAX_THROW_SPEED * (1 - Math.exp(-speed / MAX_THROW_SPEED));
}

/** 剔除保留窗口外的旧采样；采样按时间追加，所以只需从头裁。 */
export function trimTrail(trail: DragSample[], now: number): DragSample[] {
  const cutoff = now - TRAIL_KEEP_MS;
  let i = 0;
  while (i < trail.length && trail[i].t < cutoff) i++;
  return i === 0 ? trail : trail.slice(i);
}

/**
 * 由拖拽轨迹估算松手初速 (vx, vy)，px/s。
 * 方向取窗口首末端点的位移（抗抖）；大小 = 端点平均与窗口峰值按 PEAK_WEIGHT 加权，
 * 末段仍在加速时按 ACCEL_REF 给增益（最多 ACCEL_GAIN_MAX），再过软钳速。
 * 返回 null = 温柔放下（轨迹为空 / 停留过久 / 窗口太短 / 峰值低于死区），调用方不抛。
 */
export function estimateReleaseVelocity(
  trail: DragSample[],
  now: number,
  physics: PhysicsParams = DEFAULT_PHYSICS,
): { vx: number; vy: number } | null {
  if (trail.length === 0) return null;
  const last = trail[trail.length - 1];
  if (now - last.t > RELEASE_STALE_MS) return null;
  const win = trail.filter((s) => now - s.t <= RELEASE_WINDOW_MS);
  if (win.length < 2) return null;
  const t0 = win[0].t;
  const x0 = win[0].x;
  const y0 = win[0].y;
  const t1 = win[win.length - 1].t;
  const x1 = win[win.length - 1].x;
  const y1 = win[win.length - 1].y;
  const spanMs = t1 - t0;
  if (spanMs < MIN_SPAN_MS) return null;
  const baseVx = ((x1 - x0) / spanMs) * 1000;
  const baseVy = ((y1 - y0) / spanMs) * 1000;
  const baseSpeed = Math.hypot(baseVx, baseVy);
  if (baseSpeed < 1e-6) return null;

  const segSpeeds: { speed: number; tEnd: number }[] = [];
  let px = x0;
  let py = y0;
  let pt = t0;
  for (const s of win.slice(1)) {
    const dt = s.t - pt;
    if (dt >= SEG_MIN_DT_MS) {
      segSpeeds.push({ speed: (Math.hypot(s.x - px, s.y - py) / dt) * 1000, tEnd: s.t });
      px = s.x;
      py = s.y;
      pt = s.t;
    }
  }
  const peakSpeed = segSpeeds.length ? Math.max(...segSpeeds.map((v) => v.speed)) : baseSpeed;
  let accel = 0;
  if (segSpeeds.length >= 2) {
    const lastSeg = segSpeeds[segSpeeds.length - 1];
    const firstSeg = segSpeeds[0];
    accel =
      (lastSeg.speed - firstSeg.speed) / Math.max((lastSeg.tEnd - firstSeg.tEnd) / 1000, MIN_SPAN_MS / 1000);
  }
  const speedBeforeClamp =
    ((1 - PEAK_WEIGHT) * baseSpeed + PEAK_WEIGHT * peakSpeed) *
    (1 + Math.min(Math.max(accel, 0) / ACCEL_REF, 1) * ACCEL_GAIN_MAX);
  const speed = softClampSpeed(speedBeforeClamp) * physics.throwPower;
  if (speed < DEAD_ZONE_SPEED) return null;
  return { vx: (baseVx / baseSpeed) * speed, vy: (baseVy / baseSpeed) * speed };
}
