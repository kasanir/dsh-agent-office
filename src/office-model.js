/* dsh-agent-office — scene model (pure, DOM-free).
 * Owned by scene-artist. Exposes O.sceneModel per CONTRACT.md.
 * No window/document/canvas access: safe to import in Node tests.
 */
(function () {
  'use strict';

  const O = (globalThis.__DSH_OFFICE__ = globalThis.__DSH_OFFICE__ || {});

  // ---------------------------------------------------------------- constants
  const WORLD_W = 1280;
  const WORLD_H = 760;
  const WALL_H = 136;
  const FLOOR = { x: 16, y: WALL_H, w: WORLD_W - 32, h: WORLD_H - WALL_H - 8 };
  const GRID = {
    startX: 372, startY: 168, cellW: 172, cellH: 152,
    deskW: 120, deskH: 70, cols: 5, maxRows: 3,
  };
  const LEAD_DESK = { x: 64, y: 168, w: 252, h: 86 };
  const MAX_BUBBLE = 90;
  const BUBBLE_TTL = 3200;
  // Livelier, still calm pacing. Every gap/cooldown below is driven by the
  // deterministic world/agent rngs (seeded, fully reproducible).
  const PACE = {
    // global throttle between two new visible intents (allows deliveries in between)
    intentGapMin: 0.2,
    intentGapMax: 0.45,
    // per-agent idle cooldowns (seconds): the office should feel alive but calm
    coffeeMin: 14, coffeeMax: 24,
    wanderMin: 8, wanderMax: 16,
    stretchMin: 7, stretchMax: 13,
    // special choreographies
    leadReviewMin: 18, leadReviewMax: 32, leadGap: 0.7,
    collabMin: 12, collabMax: 22, collabGap: 1.0,
    boardGap: 0.45,
    sympathyGap: 0.6,
    maxWalkers: 8,
  };
  const AGENT_STATUSES = ['running', 'inactive', 'provisioning', 'failed'];
  const TASK_STATUSES = ['pending', 'in_progress', 'completed'];

  const NAV = { cell: 8, margin: 4 };
  const LEAD_OFFICE = { x: 36, y: 140, w: 300, h: 196 };
  const LOUNGE_ZONE = { x: 36, y: 344, w: 300, h: 248 };
  const KITCHEN_ZONE = { x: 36, y: 592, w: 300, h: 156 };
  const MEETING_ZONE = { x: 936, y: 600, w: 296, h: 144 };
  const WALK_SPEED = 168;
  const BOARD = {
    x: 496, y: 14, w: 548, h: 112,
    cols: [
      { status: 'pending', x: 506, y: 44, w: 172, h: 70 },
      { status: 'in_progress', x: 684, y: 44, w: 172, h: 70 },
      { status: 'completed', x: 862, y: 44, w: 172, h: 70 },
    ],
    cardH: 21, cardGap: 2, maxVisible: 3,
  };
  const WINDOW = { x: 62, y: 18, w: 272, h: 100 };
  const CLOCK = { x: 420, y: 62, r: 19 };
  const SHELF = { x: 1060, y: 20, w: 184, h: 100 };
  // bottom support strip along the right wall (books / armchairs / copier)
  const SIDE_X0 = 1210;
  const SIDE_X1 = 1246;

  // ------------------------------------------------------------------ helpers
  function num(v, fallback) {
    const n = typeof v === 'number' ? v : Number(v);
    return Number.isFinite(n) ? n : fallback;
  }

  function clamp(v, lo, hi) {
    return v < lo ? lo : v > hi ? hi : v;
  }

  function clamp01(v) {
    return clamp(num(v, 0), 0, 1);
  }

  function str(v) {
    if (typeof v === 'string') return v;
    if (v === null || v === undefined) return '';
    return String(v);
  }

  function toInt(v, fallback) {
    const n = Math.floor(num(v, fallback));
    return n < 0 ? 0 : n;
  }

  function hashString(input) {
    const s = str(input);
    let h = 2166136261 >>> 0;
    for (let i = 0; i < s.length; i++) {
      h ^= s.charCodeAt(i);
      h = Math.imul(h, 16777619) >>> 0;
    }
    return h >>> 0;
  }

  function mulberry32(seed) {
    let a = seed >>> 0;
    return function random() {
      a = (a + 0x6d2b79f5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function seededRandom(id, salt) {
    const a = hashString('id:' + str(id));
    const b = hashString('salt:' + str(salt === undefined ? '' : salt));
    return mulberry32((a ^ Math.imul(b, 0x9e3779b1)) >>> 0);
  }

  function pushPt(pts, x, y) {
    if (!Number.isFinite(x) || !Number.isFinite(y)) return;
    const last = pts[pts.length - 1];
    if (last && Math.abs(last.x - x) < 1 && Math.abs(last.y - y) < 1) return;
    pts.push({ x: x, y: y });
  }

  function normalizeStatus(v) {
    return AGENT_STATUSES.indexOf(v) >= 0 ? v : 'inactive';
  }

  function normalizeTaskStatus(v) {
    return TASK_STATUSES.indexOf(v) >= 0 ? v : 'pending';
  }

  function maxChatAt(chat) {
    let max = -Infinity;
    const list = Array.isArray(chat) ? chat : [];
    for (let i = 0; i < list.length; i++) {
      const m = list[i];
      if (!m || typeof m !== 'object') continue;
      const at = num(m.at, 0);
      if (at > max) max = at;
    }
    return max;
  }

  // ------------------------------------------------------------- sanitization
  function sanitizeTask(v) {
    if (!v || typeof v !== 'object' || Array.isArray(v)) return null;
    return {
      id: str(v.id),
      subject: str(v.subject),
      status: normalizeTaskStatus(v.status),
    };
  }

  function sanitizeLastMessage(v) {
    if (!v || typeof v !== 'object') return null;
    const text = str(v.text);
    if (!text) return null;
    return {
      text: text,
      fromName: str(v.fromName),
      toName: str(v.toName),
      direction: v.direction === 'out' ? 'out' : 'in',
      at: num(v.at, 0),
    };
  }

  function sanitizeAgents(input) {
    const list = Array.isArray(input) ? input : [];
    const out = [];
    const seen = Object.create(null);
    for (let i = 0; i < list.length; i++) {
      const a = list[i];
      if (!a || typeof a !== 'object') continue;
      let id = str(a.id);
      if (!id) id = 'agent-' + i;
      if (seen[id]) id = id + '#' + i;
      seen[id] = 1;
      out.push({
        id: id,
        name: str(a.name) || id,
        role: a.role === 'lead' ? 'lead' : 'teammate',
        status: normalizeStatus(a.status),
        error: str(a.error),
        task: sanitizeTask(a.task),
        completed: toInt(a.completed, 0),
        lastMessage: sanitizeLastMessage(a.lastMessage),
        unread: toInt(a.unread, 0),
        model: a.model === undefined ? undefined : str(a.model),
      });
    }
    return out;
  }

  function sanitizeTasks(input) {
    const list = Array.isArray(input) ? input : [];
    const out = [];
    const seen = Object.create(null);
    for (let i = 0; i < list.length; i++) {
      const t = list[i];
      if (!t || typeof t !== 'object') continue;
      let id = str(t.id);
      if (!id) id = 'task-' + i;
      if (seen[id]) id = id + '#' + i;
      seen[id] = 1;
      out.push({
        id: id,
        subject: str(t.subject),
        description: str(t.description),
        status: normalizeTaskStatus(t.status),
        ownerName: str(t.ownerName),
        ready: t.ready !== false,
        blockedBy: Array.isArray(t.blockedBy) ? t.blockedBy.map(str) : [],
        warnings: Array.isArray(t.warnings) ? t.warnings.map(str) : [],
      });
    }
    return out;
  }

  function sanitizeChat(input) {
    const list = Array.isArray(input) ? input : [];
    const out = [];
    for (let i = 0; i < list.length; i++) {
      const m = list[i];
      if (!m || typeof m !== 'object') continue;
      const text = str(m.text);
      if (!text) continue;
      out.push({
        id: str(m.id),
        senderId: str(m.senderId),
        senderName: str(m.senderName) || str(m.fromName),
        targetId: str(m.targetId),
        targetName: str(m.toName),
        text: text,
        at: num(m.at, 0),
        direction: m.direction === 'out' ? 'out' : m.direction === 'in' ? 'in' : undefined,
      });
    }
    return out;
  }

  function sortAgents(list) {
    return list.slice().sort(function (a, b) {
      const al = a.role === 'lead' ? 0 : 1;
      const bl = b.role === 'lead' ? 0 : 1;
      if (al !== bl) return al - bl;
      return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
    });
  }

  const EMPTY_STATE = { agents: [], tasks: [], chat: [], revision: 0 };

  function safeState(state) {
    return state && typeof state === 'object' ? state : EMPTY_STATE;
  }

  // ------------------------------------------------------------------- layout
  function layoutWorld(agents, opts) {
    void opts;
    const list = sortAgents(sanitizeAgents(agents));
    const n = list.length;
    const teammateCount = Math.max(0, n - 1);
    const rows = Math.max(1, Math.min(GRID.maxRows, Math.ceil(teammateCount / GRID.cols) || 1));
    const cols = teammateCount > 0 ? Math.max(1, Math.ceil(teammateCount / rows)) : 0;
    const obstacles = [];
    function pushObs(x, y, w, h, kind) {
      if (!(w > 0) || !(h > 0)) return;
      obstacles.push({ x: x, y: y, w: w, h: h, kind: kind || 'furniture' });
    }

    // ---- desks: the lead in the glass office, teammates in compact pods
    const desks = [];
    for (let i = 0; i < n; i++) {
      const a = list[i];
      const isLeadDesk = i === 0;
      let x, y, w, h, row, col;
      if (isLeadDesk) {
        x = LEAD_DESK.x; y = LEAD_DESK.y; w = LEAD_DESK.w; h = LEAD_DESK.h;
        row = -1; col = -1;
      } else {
        const ti = i - 1;
        row = Math.floor(ti / cols);
        col = ti % cols;
        w = GRID.deskW; h = GRID.deskH;
        x = GRID.startX + col * GRID.cellW + (GRID.cellW - w) / 2;
        y = GRID.startY + row * GRID.cellH;
      }
      const rnd = seededRandom(a.id, 'desk');
      // ±2px seat jitter: the 172px grid stays, the "wallpaper" read goes away
      if (!isLeadDesk) {
        x += Math.floor(rnd() * 5) - 2;
        y += Math.floor(rnd() * 3) - 1;
      }
      const seatX = x + w / 2;
      const seatY = y + h + 30; // chair tucked at the desk: the agent must reach the keyboard
      const desk = {
        index: i, agentId: a.id, name: a.name, role: a.role, isLeadDesk: isLeadDesk,
        row: row, col: col, x: x, y: y, w: w, h: h,
        seatX: seatX, seatY: seatY, aisleY: y + h + 66,
        approachCandidates: [
          { x: seatX + 30, y: seatY + 6 },
          { x: seatX - 30, y: seatY + 6 },
          { x: seatX, y: seatY + 24 },
        ],
        variant: Math.floor(rnd() * 997),
        mug: rnd() < 0.6, plant: rnd() < 0.34, papers: rnd() < 0.55,
        sticky: rnd() < 0.4, books: rnd() < 0.3, lamp: rnd() < 0.45,
        monitorTilt: Math.floor(rnd() * 3),
        finish: Math.floor(rnd() * 3),
        chairTone: Math.floor(rnd() * 3),
        monitorScale: Math.floor(rnd() * 3),
        dualMonitor: !isLeadDesk && rnd() < 0.18,
      };
      desks.push(desk);
      pushObs(x, y, w, h, 'desk');
      pushObs(seatX - 15, seatY - 16, 30, 30, 'chair');
    }
    const deskMap = Object.create(null);
    for (let i = 0; i < desks.length; i++) deskMap[desks[i].agentId] = desks[i];

    // ---- lead corner office: glass partition, one door, opens into the lounge
    const leadOffice = {
      rect: { x: LEAD_OFFICE.x, y: LEAD_OFFICE.y, w: LEAD_OFFICE.w, h: LEAD_OFFICE.h },
      glass: [
        { x: 332, y: 140, w: 4, h: 110 },
        { x: 332, y: 286, w: 4, h: 50 },
        { x: 36, y: 140, w: 4, h: 196 },
        { x: 36, y: 332, w: 114, h: 4 },
      ],
      doors: [{ x: 334, y: 250, w: 24, h: 36 }],
      rug: { x: 58, y: 272, w: 248, h: 50, warm: true },
      shelf: { x: 44, y: 152, w: 16, h: 88 },
      // on the floor beside the rug, not on the desk top (it used to sit under
      // the lead desk footprint and only its light pool stayed visible)
      floorLamp: { x: 64, y: 258, w: 16, h: 16 },
      plant: { x: 302, y: 310, size: 18, seed: 11 },
      desk: LEAD_DESK,
      spot: { x: 240, y: 322 },
    };
    for (const g of leadOffice.glass) pushObs(g.x, g.y, g.w, g.h, 'wall');
    pushObs(leadOffice.shelf.x, leadOffice.shelf.y, leadOffice.shelf.w, leadOffice.shelf.h, 'shelf');
    pushObs(leadOffice.floorLamp.x, leadOffice.floorLamp.y + 6, leadOffice.floorLamp.w, 10, 'lamp');

    // ---- teammate pods: rows of desks with low privacy screens between them
    const pods = [];
    const podDividers = [];
    for (let r = 0; r < rows; r++) {
      const rowY = GRID.startY + r * GRID.cellH;
      let first = -1;
      let last = -1;
      for (let c = 0; c < cols; c++) {
        const ti = r * cols + c;
        if (ti < teammateCount) { if (first < 0) first = c; last = c; }
      }
      if (first < 0) continue;
      const px0 = GRID.startX + first * GRID.cellW;
      const px1 = GRID.startX + (last + 1) * GRID.cellW;
      pods.push({
        row: r, x: px0, y: rowY, w: px1 - px0, h: GRID.deskH + 126,
        rug: { x: px0 + 4, y: rowY + 96, w: px1 - px0 - 8, h: 54 },
        screens: [],
      });
      for (let c = first; c < last; c++) {
        const ti = r * cols + c;
        if (ti + 1 >= teammateCount) continue;
        const dx0 = GRID.startX + (c + 1) * GRID.cellW;
        const div = { x: dx0 - 6, y: rowY + 12, w: 12, h: GRID.deskH - 2 };
        podDividers.push(div);
        pods[pods.length - 1].screens.push(div);
        pushObs(div.x, div.y, div.w, div.h, 'divider');
      }
    }

    // ---- pod variety: small props at the screens' feet + a plant in each row margin
    const podProps = [];
    const rowLastDesk = Object.create(null);
    for (let i = 1; i < desks.length; i++) rowLastDesk[desks[i].row] = desks[i];
    for (let r = 0; r < rows; r++) {
      const rowY = GRID.startY + r * GRID.cellH;
      const podOfRow = pods.filter(function (pp) { return pp.row === r; })[0];
      if (podOfRow) {
        for (let sidx = 0; sidx < podOfRow.screens.length; sidx++) {
          const div = podOfRow.screens[sidx];
          const roll = (r * 3 + sidx) % 3;
          if (roll === 0) {
            const item = { kind: 'plant', x: div.x - 13, y: rowY + 34, size: 11, seed: 90 + r * 7 + sidx };
            podProps.push(item);
            pushObs(item.x - 1, item.y + 4, 9, 8, 'prop');
          } else if (roll === 1) {
            const item = { kind: 'boxes', x: div.x - 15, y: rowY + 40, w: 12, h: 11, seed: 92 + r * 5 + sidx };
            podProps.push(item);
            pushObs(item.x, item.y, item.w, item.h, 'prop');
          } else {
            const item = { kind: 'pedestal', x: div.x - 16, y: rowY + 36, w: 12, h: 14 };
            podProps.push(item);
            pushObs(item.x, item.y, item.w, item.h, 'prop');
          }
        }
      }
      const last = rowLastDesk[r];
      if (last) {
        const item = { kind: 'plant', x: last.x + last.w + 5, y: rowY + 16, size: 17, seed: 96 + r };
        podProps.push(item);
        pushObs(item.x - 1, item.y + 5, 11, 9, 'prop');
      }
    }

    // ---- kitchen block (bottom-left): counters, back cabinets, island bar
    const kitchen = {
      rect: { x: KITCHEN_ZONE.x, y: KITCHEN_ZONE.y, w: KITCHEN_ZONE.w, h: KITCHEN_ZONE.h },
      back: { x: 42, y: 596, w: 250, h: 26 },
      counter: { x: 42, y: 622, w: 210, h: 50 },
      fridge: { x: 256, y: 618, w: 58, h: 78 },
      cooler: { x: 44, y: 676, w: 34, h: 52 },
      island: { x: 120, y: 706, w: 124, h: 26 },
      // top edge stays below the wall cabinets (y=614) so the appliance does
      // not cut through the upper cabinet doors
      coffeeMachine: { x: 50, y: 614, w: 40, h: 38 },
      kettle: { x: 100, y: 626, w: 16, h: 14 },
      microwave: { x: 120, y: 628, w: 36, h: 22 },
      sink: { x: 170, y: 632, w: 44, h: 20 },
      cupShelf: { x: 216, y: 626, w: 36, h: 16 },
      // runner ends at the counter edge (252) so the fridge no longer stands on it
      rug: { x: 76, y: 674, w: 176, h: 34, warm: true },
      spot: { x: 140, y: 690 },
      approach: { x: 300, y: 606 },
    };
    pushObs(kitchen.back.x, kitchen.back.y, kitchen.back.w, kitchen.back.h, 'counter');
    pushObs(kitchen.counter.x, kitchen.counter.y, kitchen.counter.w, kitchen.counter.h, 'counter');
    pushObs(kitchen.fridge.x, kitchen.fridge.y, kitchen.fridge.w, kitchen.fridge.h, 'fridge');
    pushObs(kitchen.cooler.x, kitchen.cooler.y, kitchen.cooler.w, kitchen.cooler.h, 'cooler');
    pushObs(kitchen.island.x, kitchen.island.y, kitchen.island.w, kitchen.island.h, 'counter');
    kitchen.stools = [
      { x: kitchen.island.x + 18, y: kitchen.island.y - 12, w: 18, h: 10 },
      { x: kitchen.island.x + 62, y: kitchen.island.y - 12, w: 18, h: 10 },
    ];
    for (const st of kitchen.stools) pushObs(st.x, st.y, st.w, st.h, 'chair');

    // ---- lounge (left, under the lead office): L-sofa, table, lamp, bookcase
    const lounge = {
      rect: { x: LOUNGE_ZONE.x, y: LOUNGE_ZONE.y, w: LOUNGE_ZONE.w, h: LOUNGE_ZONE.h },
      sofa: { x: 60, y: 360, w: 152, h: 34 },
      sofaL: { x: 60, y: 394, w: 34, h: 96 },
      table: { x: 150, y: 440, w: 72, h: 44 },
      side: { x: 250, y: 452, w: 36, h: 30 },
      shelf: { x: 44, y: 500, w: 20, h: 86 },
      pouf: { x: 240, y: 512, w: 34, h: 28 },
      // sideboard sits right of the sofa, clear of its seat and left arm
      console: { x: 218, y: 350, w: 64, h: 36 },
      floorStack: { x: 300, y: 496, w: 18, h: 26 },
      lamp: { x: 288, y: 372, w: 16, h: 16 },
      plant: { x: 296, y: 544, size: 22, seed: 21 },
      rug: { x: 58, y: 398, w: 246, h: 152, warm: true },
      spot: { x: 170, y: 540 },
    };
    pushObs(lounge.sofa.x, lounge.sofa.y, lounge.sofa.w, lounge.sofa.h, 'sofa');
    pushObs(lounge.sofaL.x, lounge.sofaL.y, lounge.sofaL.w, lounge.sofaL.h, 'sofa');
    pushObs(lounge.table.x, lounge.table.y, lounge.table.w, lounge.table.h, 'table');
    pushObs(lounge.side.x, lounge.side.y, lounge.side.w, lounge.side.h, 'table');
    pushObs(lounge.shelf.x, lounge.shelf.y, lounge.shelf.w, lounge.shelf.h, 'shelf');
    pushObs(lounge.pouf.x, lounge.pouf.y, lounge.pouf.w, lounge.pouf.h, 'sofa');
    pushObs(lounge.console.x, lounge.console.y, lounge.console.w, lounge.console.h, 'cabinet');
    pushObs(lounge.floorStack.x, lounge.floorStack.y, lounge.floorStack.w, lounge.floorStack.h, 'box');
    pushObs(lounge.lamp.x + 2, lounge.lamp.y + 6, 12, 10, 'lamp');

    // ---- meeting room / provisioning bay (bottom-right, glass on all sides)
    const meeting = {
      rect: { x: MEETING_ZONE.x, y: MEETING_ZONE.y, w: MEETING_ZONE.w, h: MEETING_ZONE.h },
      glass: [
        { x: 936, y: 600, w: 296, h: 4 },
        { x: 936, y: 740, w: 296, h: 4 },
        { x: 936, y: 600, w: 4, h: 48 },
        { x: 936, y: 696, w: 4, h: 44 },
        { x: 1228, y: 600, w: 4, h: 140 },
      ],
      doors: [{ x: 934, y: 648, w: 14, h: 48 }],
      table: { x: 1036, y: 650, w: 100, h: 32 },
      chairs: [
        { x: 1044, y: 636, w: 24, h: 12 }, { x: 1072, y: 636, w: 24, h: 12 }, { x: 1100, y: 636, w: 24, h: 12 },
        { x: 1044, y: 684, w: 24, h: 12 }, { x: 1072, y: 684, w: 24, h: 12 }, { x: 1100, y: 684, w: 24, h: 12 },
        { x: 1016, y: 660, w: 12, h: 22 }, { x: 1140, y: 660, w: 12, h: 22 },
      ],
      screen: { x: 1216, y: 608, w: 10, h: 66 },
      // flip-chart moved off the provisioning pads (they used to sit on it)
      flipchart: { x: 944, y: 610, w: 22, h: 30 },
      rug: { x: 946, y: 612, w: 266, h: 118, warm: false },
      spot: { x: 1160, y: 712 },
    };
    for (const g of meeting.glass) pushObs(g.x, g.y, g.w, g.h, 'wall');
    pushObs(meeting.table.x, meeting.table.y, meeting.table.w, meeting.table.h, 'table');
    for (const ch of meeting.chairs) pushObs(ch.x, ch.y, ch.w, ch.h, 'chair');
    pushObs(meeting.screen.x, meeting.screen.y, meeting.screen.w, meeting.screen.h, 'screen');
    pushObs(meeting.flipchart.x, meeting.flipchart.y, meeting.flipchart.w, meeting.flipchart.h, 'easel');
    const provisioning = meeting.rect;
    const padSlots = [
      { x: 954, y: 708 }, { x: 976, y: 708 }, { x: 998, y: 708 }, { x: 1020, y: 708 },
      { x: 954, y: 728 }, { x: 976, y: 728 }, { x: 998, y: 728 }, { x: 1020, y: 728 },
    ];

    // ---- back-office / service corner (bottom centre)
    const archive = { x: 404, y: 664, w: 80, h: 84 };
    const cabinets = { x: 500, y: 700, w: 56, h: 46 };
    const printer = { x: 700, y: 688, w: 102, h: 58 };
    const cart = { x: 820, y: 708, w: 44, h: 36 };
    const rack2 = { x: 616, y: 660, w: 74, h: 30 };
    const mat = { x: 690, y: 744, w: 120, h: 8 };
    const boxes = [
      { x: 560, y: 716, w: 34, h: 28, seed: 1 },
      { x: 588, y: 724, w: 24, h: 18, seed: 2 },
      // spare carton used to sit inside the filing cabinet (x 500..556); park it
      // on the open floor between the box stack and the printer
      { x: 616, y: 734, w: 22, h: 16, seed: 3 },
    ];
    const coatRack = { x: 876, y: 672, w: 22, h: 44 };
    pushObs(archive.x, archive.y, archive.w, archive.h, 'shelf');
    pushObs(cabinets.x, cabinets.y, cabinets.w, cabinets.h, 'cabinet');
    pushObs(printer.x, printer.y, printer.w, printer.h, 'printer');
    pushObs(cart.x, cart.y, cart.w, cart.h, 'cart');
    pushObs(rack2.x, rack2.y, rack2.w, rack2.h, 'shelf');
    for (const b of boxes) pushObs(b.x, b.y, b.w, b.h, 'box');
    pushObs(coatRack.x, coatRack.y, coatRack.w, coatRack.h, 'coatrack');
    // mail-sorting bench in drawServiceZone: solid, agents used to walk through it
    pushObs(512, 664, 76, 30, 'bench');

    // ---- bottom strip balance: accent rug, an extra warm pool and fillers
    const bottomAccentRug = { x: 596, y: 604, w: 244, h: 36, warm: true };
    const bottomFillers = [
      { kind: 'plant', x: 620, y: 706, size: 20, seed: 88 },
      { kind: 'boxes', x: 648, y: 716, w: 30, h: 22, seed: 12 },
    ];
    for (const f of bottomFillers) {
      if (f.kind === 'plant') pushObs(f.x - 1, f.y + 5, 13, 11, 'prop');
      else pushObs(f.x, f.y, f.w, f.h, 'prop');
    }

    // ---- side support strip (only when the pods do not fill the right wall)
    const podRight = GRID.startX + Math.max(1, cols) * GRID.cellW;
    const hasStrip = cols === 0 || cols < GRID.cols;
    // without pods the reading room (x 396..820) owns the middle of the floor;
    // start the support strip to its right so copier/nook do not spear its shelf
    const stripX0 = !hasStrip ? 0 : (cols === 0 ? 840 : podRight + 6);
    const stripX1 = 1246;
    const stripW = hasStrip ? stripX1 - stripX0 : 0;
    const supportParts = [];
    let supportObj = null;
    if (hasStrip && stripW >= 140) {
      const shelf = { x: 1216, y: 186, w: 30, h: 150 };
      pushObs(shelf.x, shelf.y, shelf.w, shelf.h, 'shelf');
      supportParts.push({ kind: 'shelf', rect: shelf });
      if (stripW >= 176) {
        // the nook stops at y=588: the meeting room glass starts at y=600 and
        // the bottom accent rug at y=604, so the carpet must not run past them
        const rug = { x: stripX0 + 6, y: 430, w: Math.min(186, stripW - 20), h: 158, warm: true };
        const chairA = { x: stripX0 + 26, y: 448, w: 46, h: 34 };
        const table = { x: stripX0 + 88, y: 486, w: 44, h: 34 };
        const chairB = { x: stripX0 + 26, y: 526, w: 46, h: 34 };
        pushObs(chairA.x, chairA.y, chairA.w, chairA.h, 'sofa');
        pushObs(table.x, table.y, table.w, table.h, 'table');
        pushObs(chairB.x, chairB.y, chairB.w, chairB.h, 'sofa');
        supportParts.push({ kind: 'nook', rug: rug, chairA: chairA, table: table, chairB: chairB });
        const lamp = { x: stripX0 + Math.min(150, stripW - 50), y: 434, w: 16, h: 16 };
        pushObs(lamp.x, lamp.y, lamp.w, lamp.h, 'lamp');
        supportParts.push({ kind: 'lamp', rect: lamp });
        const art = { x: stripX0 + Math.min(126, stripW - 74), y: 396, w: 34, h: 30 };
        pushObs(art.x, art.y, art.w, art.h, 'easel');
        supportParts.push({ kind: 'leaningart', rect: art });
        const nookPlant = { x: stripX0 + Math.min(146, stripW - 52), y: 566, size: 20, seed: 34 };
        pushObs(nookPlant.x - 2, nookPlant.y + nookPlant.size * 0.3, nookPlant.size * 0.7, nookPlant.size * 0.6, 'plant');
        supportParts.push({ kind: 'plant', plant: nookPlant });
      }
      if (stripW >= 300) {
        const copier = { x: stripX0 + 12, y: 190, w: 72, h: 54 };
        pushObs(copier.x, copier.y, copier.w, copier.h, 'printer');
        supportParts.push({ kind: 'copier', rect: copier });
        const easel = { x: stripX0 + 110, y: 196, w: 46, h: 58 };
        pushObs(easel.x, easel.y, easel.w, easel.h, 'easel');
        supportParts.push({ kind: 'easel', rect: easel });
        const plant2 = { x: stripX0 + 220, y: 210, size: 24, seed: 31 };
        pushObs(plant2.x - 2, plant2.y + plant2.size * 0.3, plant2.size * 0.7, plant2.size * 0.6, 'plant');
        supportParts.push({ kind: 'plant', plant: plant2 });
        if (stripW >= 300 && teammateCount >= 3) {
          const table2 = { x: stripX0 + 170, y: 300, w: 118, h: 44 };
          pushObs(table2.x, table2.y, table2.w, table2.h, 'table');
          supportParts.push({ kind: 'longtable', rect: table2 });
        }
        if (stripW >= 560 && teammateCount >= 8) {
          const salon = {
            rug: { x: stripX0 + 320, y: 300, w: 210, h: 162, warm: true },
            chairA: { x: stripX0 + 344, y: 326, w: 46, h: 34 },
            table: { x: stripX0 + 406, y: 352, w: 44, h: 34 },
            chairB: { x: stripX0 + 344, y: 396, w: 46, h: 34 },
          };
          pushObs(salon.chairA.x, salon.chairA.y, salon.chairA.w, salon.chairA.h, 'sofa');
          pushObs(salon.table.x, salon.table.y, salon.table.w, salon.table.h, 'table');
          pushObs(salon.chairB.x, salon.chairB.y, salon.chairB.w, salon.chairB.h, 'sofa');
          supportParts.push({ kind: 'nook', rug: salon.rug, chairA: salon.chairA, table: salon.table, chairB: salon.chairB });
          const wallShelf = { x: stripX0 + 330, y: 188, w: 150, h: 26 };
          pushObs(wallShelf.x, wallShelf.y, wallShelf.w, wallShelf.h, 'shelf');
          supportParts.push({ kind: 'planeshelf', rect: wallShelf });
          const salonPlant = { x: stripX0 + 566, y: 470, size: 26, seed: 91 };
          supportParts.push({ kind: 'plant', plant: salonPlant });
        }
      }
      supportObj = { x: stripX0, y: 160, w: stripW, h: 430, parts: supportParts };
    }

    // ---- freed band below the pod rows: huddle / planning nook
    const bandTop = GRID.startY + (rows - 1) * GRID.cellH + GRID.deskH + 64;
    const bandX0 = GRID.startX;
    const bandW = Math.max(0, podRight - GRID.startX);
    const bandH = 590 - bandTop;
    let huddle = null;
    if (cols > 0 && bandH >= 120 && bandW >= 320) {
      const tableW = Math.min(112, bandW - 150);
      const tableX = bandX0 + Math.round((bandW - tableW) / 2);
      const tableY = bandTop + Math.round((bandH - 48) / 2) - 6;
      const rugW = Math.min(300, bandW - 44);
      const rugH = Math.min(142, bandH - 30);
      const rug = {
        x: Math.round(tableX + tableW / 2 - rugW / 2),
        y: Math.round(tableY + 24 - rugH / 2),
        w: rugW, h: rugH, warm: true,
      };
      const table = { x: tableX, y: tableY, w: tableW, h: 48 };
      const stools = [
        { x: table.x - 22, y: table.y + 6, w: 16, h: 10 },
        { x: table.x + table.w + 6, y: table.y + 6, w: 16, h: 10 },
        { x: table.x - 22, y: table.y + 34, w: 16, h: 10 },
        { x: table.x + table.w + 6, y: table.y + 34, w: 16, h: 10 },
      ];
      pushObs(table.x, table.y, table.w, table.h, 'table');
      for (const st of stools) pushObs(st.x, st.y, st.w, st.h, 'chair');
      const easel = { x: rug.x + rug.w - 52, y: rug.y + 4, w: 46, h: 58 };
      pushObs(easel.x, easel.y, easel.w, easel.h, 'easel');
      const lowShelf = { x: Math.max(bandX0 + 8, rug.x - 96), y: rug.y + rug.h - 38, w: 84, h: 34 };
      pushObs(lowShelf.x, lowShelf.y, lowShelf.w, lowShelf.h, 'shelf');
      const bandPlant = { x: bandX0 + bandW - 44, y: bandTop + bandH - 46, size: 22, seed: 71 };
      huddle = {
        rug: rug, table: table, stools: stools, easel: easel, lowShelf: lowShelf, plant: bandPlant,
        band: { x: bandX0, y: bandTop, w: bandW, h: bandH },
        collabSpots: [
          // +-18 keeps the left slot clear of the low shelf (it used to stand in it)
          { x: table.x - 18, y: table.y + 58 },
          { x: table.x + table.w + 18, y: table.y + 58 },
        ],
      };
    } else if (cols > 0 && bandH >= 40) {
      const rug = { x: bandX0 + 20, y: bandTop + 8, w: Math.min(240, bandW - 40), h: Math.min(70, bandH - 18), warm: true };
      const bench = { x: bandX0 + 46, y: bandTop + 22, w: Math.min(150, bandW - 120), h: 34 };
      if (bench.w >= 60) pushObs(bench.x, bench.y, bench.w, bench.h, 'table');
      const crates = { x: bandX0 + Math.min(220, bandW - 70), y: bandTop + 16, w: 44, h: 28 };
      if (crates.x + crates.w < bandX0 + bandW - 8) pushObs(crates.x, crates.y, crates.w, crates.h, 'box');
      huddle = { rug: rug, bench: bench, crates: crates, band: { x: bandX0, y: bandTop, w: bandW, h: bandH } };
    }

    // ---- a reading room fills the pod area when there are no teammates yet
    let emptyNook = null;
    if (cols === 0) {
      const rug = { x: 396, y: 214, w: 424, h: 268, warm: true };
      const table = { x: 540, y: 288, w: 150, h: 62 };
      const chairs = [
        { x: 540, y: 258, w: 28, h: 16 }, { x: 622, y: 258, w: 28, h: 16 },
        { x: 540, y: 356, w: 28, h: 16 }, { x: 622, y: 356, w: 28, h: 16 },
      ];
      pushObs(table.x, table.y, table.w, table.h, 'table');
      for (const ch of chairs) pushObs(ch.x, ch.y, ch.w, ch.h, 'chair');
      const shelf = { x: 398, y: 214, w: 26, h: 150 };
      pushObs(shelf.x, shelf.y, shelf.w, shelf.h, 'shelf');
      const shelf2 = { x: 780, y: 214, w: 26, h: 150 };
      pushObs(shelf2.x, shelf2.y, shelf2.w, shelf2.h, 'shelf');
      const plant = { x: 742, y: 398, size: 26, seed: 77 };
      emptyNook = { rug: rug, table: table, chairs: chairs, shelf: shelf, shelf2: shelf2, plant: plant, lamp: { x: 700, y: 330, w: 16, h: 16 } };
    }

    // ---- vacant desk slots (when the roster does not fill its pod grid)
    const vacancies = [];
    if (cols > 0) {
      for (let i = teammateCount; i < rows * cols; i++) {
        const row = Math.floor(i / cols);
        const col = i % cols;
        const sx = GRID.startX + col * GRID.cellW + 26;
        const sy = GRID.startY + row * GRID.cellH;
        const kind = (i % 2 === 0) ? 'plant' : 'boxes';
        if (kind === 'plant') {
          vacancies.push({ kind: kind, x: sx + 34, y: sy + 20, size: 24, seed: 40 + i });
          pushObs(sx + 34, sy + 30, 18, 16, 'plant');
        } else {
          vacancies.push({ kind: kind, x: sx + 24, y: sy + 26, w: 40, h: 28 });
          pushObs(sx + 24, sy + 26, 40, 28, 'box');
        }
      }
    }

    // ---- plants along the floor edges and the pod ends
    const plants = [
      // narrow corner plant: keep it left of the lead-office glass (x=36)
      { x: 18, y: 142, size: 16, seed: 1 },
      { x: 1238, y: 142, size: 20, seed: 2 },
      { x: 18, y: 588, size: 20, seed: 3 },
      { x: 18, y: 728, size: 20, seed: 4 },
      { x: 902, y: 704, size: 20, seed: 5 },
      { x: 570, y: 640, size: 18, seed: 8 },
      // inside the meeting room's bottom-right corner: keeps it off the glass
      // wall (y=600) and away from the nook carpets that reach x~1090
      { x: 1188, y: 706, size: 16, seed: 9 },
      leadOffice.plant,
      lounge.plant,
    ];
    for (const p of plants) pushObs(p.x - 2, p.y + p.size * 0.3, p.size * 0.7, p.size * 0.6, 'plant');
    for (let r = 0; r < rows; r++) {
      const rowY = GRID.startY + r * GRID.cellH;
      const lastColRight = GRID.startX + (cols - 1) * GRID.cellW + (GRID.cellW + GRID.deskW) / 2;
      if (cols > 0) {
        plants.push({ x: lastColRight + 4, y: rowY + 72, size: 16, seed: 60 + r });
        pushObs(lastColRight + 4, rowY + 76, 12, 10, 'plant');
      }
    }
    if (supportObj) {
      for (const part of supportParts) {
        if (part.kind === 'plant') plants.push(part.plant);
      }
    }

    // ---- walk spots used by the idle wander / choreography
    const walkSpots = [];
    const addSpot = function (x, y, kind) { walkSpots.push({ x: x, y: y, kind: kind || 'aisle' }); };
    addSpot(770, 152, 'board');
    addSpot(430, 152, 'aisle');
    addSpot(1120, 152, 'aisle');
    for (let r = 0; r < rows; r++) {
      // without pods this point is inside the reading-room table
      if (cols > 0) addSpot(586, 302 + r * GRID.cellH, 'aisle');
      addSpot(1010, 302 + r * GRID.cellH, 'aisle');
    }
    addSpot(leadOffice.spot.x, leadOffice.spot.y, 'lead');
    addSpot(lounge.spot.x, lounge.spot.y, 'lounge');
    addSpot(kitchen.spot.x, kitchen.spot.y, 'kitchen');
    addSpot(meeting.spot.x, meeting.spot.y, 'meeting');
    addSpot(1004, 700, 'provisioning');
    addSpot(730, 676, 'printer');
    addSpot(340, 640, 'aisle');
    if (huddle) {
      if (huddle.collabSpots) {
        addSpot(huddle.collabSpots[0].x, huddle.collabSpots[0].y, 'huddle');
        addSpot(huddle.collabSpots[1].x, huddle.collabSpots[1].y, 'huddle');
      } else if (huddle.bench) {
        addSpot(huddle.bench.x + huddle.bench.w + 30, huddle.bench.y + 30, 'huddle');
      }
    }
    let nookSpots = null;
    if (supportObj) {
      const nook = supportParts.filter(function (p) { return p.kind === 'nook'; })[0];
      if (nook) {
        nookSpots = [
          { x: nook.table.x + nook.table.w + 26, y: nook.table.y + 56 },
          { x: nook.chairA.x + 23, y: nook.chairA.y + 42 },
        ];
        addSpot(nookSpots[0].x, nookSpots[0].y, 'nook');
        addSpot(nookSpots[1].x, nookSpots[1].y, 'nook');
      }
    }

    // ---- ceiling lamps (positions are also the centres of the light pools)
    const lamps = [
      { x: 770, y: 152, kind: 'corridor' },
      { x: 190, y: 250, kind: 'lead' },
      { x: 190, y: 470, kind: 'lounge' },
      { x: 170, y: 650, kind: 'kitchen' },
      { x: 1084, y: 650, kind: 'meeting' },
      { x: 640, y: 660, kind: 'corridor' },
    ];
    for (let r = 0; r < rows; r++) {
      lamps.push({ x: 600, y: 306 + r * GRID.cellH, kind: 'pod' });
      lamps.push({ x: 1010, y: 306 + r * GRID.cellH, kind: 'pod' });
    }
    if (supportObj) lamps.push({ x: stripX0 + Math.min(90, stripW / 2), y: 250, kind: 'nook' });
    lamps.push({ x: 760, y: 646, kind: 'corridor' });
    if (huddle) lamps.push({ x: huddle.band.x + huddle.band.w / 2, y: huddle.band.y + Math.min(60, huddle.band.h / 2), kind: 'huddle' });

    // ---- floor rugs / runners (drawn only)
    const runners = [
      { x: 396, y: 140, w: 380, h: 22 },
      { x: 800, y: 140, w: 380, h: 22 },
      { x: 342, y: 316, w: 24, h: 258 },
    ];
    if (cols === GRID.cols) runners.push({ x: 1238, y: 200, w: 20, h: 380 });
    const rugs = [leadOffice.rug, lounge.rug, kitchen.rug, meeting.rug];
    if (huddle && huddle.rug) rugs.push(huddle.rug);
    if (supportObj) {
      for (const part of supportParts) if (part.kind === 'nook') rugs.push(part.rug);
    }
    rugs.push(bottomAccentRug);
    if (emptyNook) {
      rugs.push(emptyNook.rug);
      plants.push(emptyNook.plant);
      pushObs(emptyNook.plant.x - 2, emptyNook.plant.y + 8, 18, 16, 'plant');
      lamps.push({ x: emptyNook.lamp.x + 8, y: emptyNook.lamp.y, kind: 'nook' });
      addSpot(emptyNook.table.x + emptyNook.table.w + 34, emptyNook.table.y + 60, 'nook');
    }
    if (huddle && huddle.plant) {
      plants.push(huddle.plant);
      pushObs(huddle.plant.x - 2, huddle.plant.y + 6, 16, 14, 'plant');
    }
    for (const pod of pods) { pod.rug = null; }

    // ---- navigation corridors (carved into the walk grid)
    const carveStrips = [];
    carveStrips.push({ x: 340, y: 136, w: 900, h: 32 });     // wall corridor
    carveStrips.push({ x: 336, y: 136, w: 38, h: 612 });     // left vertical aisle
    carveStrips.push({ x: 1230, y: 136, w: 34, h: 468 });    // right vertical aisle
    for (let r = 0; r < rows; r++) {
      carveStrips.push({ x: 372, y: 294 + r * GRID.cellH, w: 860, h: 24 });  // row aisles
    }
    carveStrips.push({ x: 340, y: 598, w: 600, h: 64 });     // bottom corridor
    carveStrips.push({ x: 76, y: 674, w: 250, h: 30 });      // kitchen aisle
    carveStrips.push({ x: 300, y: 598, w: 40, h: 84 });      // kitchen entry
    carveStrips.push({ x: 48, y: 268, w: 250, h: 76 });      // lead office floor
    carveStrips.push({ x: 330, y: 248, w: 26, h: 40 });      // lead office door
    carveStrips.push({ x: 80, y: 496, w: 220, h: 84 });      // lounge floor
    carveStrips.push({ x: 244, y: 350, w: 32, h: 240 });     // lounge aisle
    carveStrips.push({ x: 942, y: 604, w: 286, h: 136 });    // meeting room floor
    carveStrips.push({ x: 396, y: 648, w: 508, h: 104 });    // service area
    if (supportObj) carveStrips.push({ x: stripX0 + 6, y: 168, w: Math.max(0, stripW - 14), h: 420 });
    if (huddle) carveStrips.push({ x: huddle.band.x + 10, y: huddle.band.y + 8, w: huddle.band.w - 20, h: huddle.band.h - 12 });

    const collabSpots = (huddle && huddle.collabSpots) || nookSpots || [
      { x: meeting.spot.x - 24, y: meeting.spot.y },
      { x: meeting.spot.x + 24, y: meeting.spot.y },
    ];
    const spots = {
      board: { x: 770, y: 152 },
      boardQueue: [{ x: 770, y: 152 }, { x: 736, y: 152 }, { x: 804, y: 152 }],
      kitchenQueue: [{ x: 148, y: 690 }, { x: 200, y: 690 }, { x: 238, y: 690 }],
      collab: collabSpots,
      lead: leadOffice.spot,
      kitchen: kitchen.spot,
      lounge: lounge.spot,
      meeting: meeting.spot,
      provisioning: { x: 1004, y: 700 },
      printer: { x: 730, y: 676 },
      huddle: collabSpots,
      nook: nookSpots,
    };

    return {
      width: WORLD_W, height: WORLD_H, wallH: WALL_H,
      floor: { x: FLOOR.x, y: FLOOR.y, w: FLOOR.w, h: FLOOR.h },
      board: BOARD, window: WINDOW, clock: CLOCK, shelf: SHELF,
      provisioning: provisioning, meeting: meeting,
      coffee: kitchen.rect, kitchen: kitchen, lounge: lounge, leadOffice: leadOffice,
      printer: printer, cabinets: cabinets, bookshelf: lounge.shelf, boxes: boxes, coatRack: coatRack,
      archive: archive, cart: cart, rack2: rack2, mat: mat,
      plants: plants, padSlots: padSlots, walkSpots: walkSpots, lamps: lamps, rugs: rugs, runners: runners,
      carveStrips: carveStrips,
      pods: pods, podDividers: podDividers, podProps: podProps, bottomFillers: bottomFillers, bottomAccentRug: bottomAccentRug,
      support: supportObj, huddle: huddle, vacancies: vacancies, emptyNook: emptyNook,
      spots: spots,
      desks: desks, deskMap: deskMap, obstacles: obstacles,
      meta: {
        agents: n, teammates: teammateCount, rows: rows, cols: cols,
        hasLead: n > 0 && list[0].role === 'lead',
        capacity: 1 + GRID.cols * GRID.maxRows,
        stripX0: stripX0, stripW: stripW,
      },
    };
  }


  function layoutBoardCards(layout, tasks) {
    const safeLayout = layout && layout.board ? layout : { board: BOARD };
    const list = sanitizeTasks(tasks);
    const cards = [];
    const columns = [];
    const cols = safeLayout.board.cols;
    for (let ci = 0; ci < cols.length; ci++) {
      const col = cols[ci];
      const items = [];
      for (let i = 0; i < list.length; i++) if (list[i].status === col.status) items.push(list[i]);
      const total = items.length;
      let visible = items;
      if (col.status === 'completed' && items.length > BOARD.maxVisible) visible = items.slice(items.length - BOARD.maxVisible);
      if (col.status !== 'completed' && items.length > BOARD.maxVisible) visible = items.slice(0, BOARD.maxVisible);
      for (let i = 0; i < visible.length; i++) {
        const t = visible[i];
        cards.push({
          taskId: t.id,
          status: t.status,
          subject: t.subject,
          ownerName: t.ownerName,
          ready: t.ready !== false,
          blocked: Array.isArray(t.blockedBy) ? t.blockedBy.length : 0,
          warnings: Array.isArray(t.warnings) ? t.warnings.length : 0,
          x: col.x,
          y: col.y + i * (BOARD.cardH + BOARD.cardGap),
          w: col.w,
          h: BOARD.cardH,
          col: ci,
          index: i,
        });
      }
      columns.push({ status: col.status, total: total, shown: visible.length, x: col.x, y: col.y, w: col.w });
    }
    return { cards: cards, columns: columns };
  }

  // ------------------------------------------------------- walkability & A*
  function pointBlocked(layout, x, y, pad) {
    const p = pad === undefined ? 1 : pad;
    const obs = layout.obstacles || [];
    for (let i = 0; i < obs.length; i++) {
      const o = obs[i];
      if (x >= o.x - p && x <= o.x + o.w + p && y >= o.y - p && y <= o.y + o.h + p) return true;
    }
    return false;
  }

  function buildWalkGrid(layout) {
    const cell = NAV.cell;
    const cols = Math.floor(WORLD_W / cell);
    const rows = Math.floor(WORLD_H / cell);
    const walk = new Uint8Array(cols * rows);
    const f = layout.floor;
    for (let cy = 0; cy < rows; cy++) {
      for (let cx = 0; cx < cols; cx++) {
        const x = cx * cell + cell / 2;
        const y = cy * cell + cell / 2;
        if (x < f.x || y < f.y || x > f.x + f.w || y > f.y + f.h) continue;
        if (pointBlocked(layout, x, y, NAV.margin)) continue;
        walk[cy * cols + cx] = 1;
      }
    }
    const nav = { cell: cell, cols: cols, rows: rows, walk: walk, layout: layout };
    const carve = function (x, y) {
      if (!Number.isFinite(x) || !Number.isFinite(y)) return;
      if (pointBlocked(layout, x, y, 2)) return;
      const cx = Math.floor(x / cell);
      const cy = Math.floor(y / cell);
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          const nx = cx + dx;
          const ny = cy + dy;
          if (nx < 0 || ny < 0 || nx >= cols || ny >= rows) continue;
          const px = nx * cell + cell / 2;
          const py = ny * cell + cell / 2;
          if (pointBlocked(layout, px, py, 2)) continue;
          walk[ny * cols + nx] = 1;
        }
      }
    };
    for (const d of layout.desks) for (const c of d.approachCandidates) carve(c.x, c.y);
    for (const w of layout.walkSpots) carve(w.x, w.y);
    for (const p of layout.padSlots) carve(p.x, p.y);
    if (layout.leadOffice && layout.leadOffice.doors) {
      for (const d of layout.leadOffice.doors) carve(d.x + d.w / 2, d.y + d.h / 2);
    }
    for (const d of (layout.meeting && layout.meeting.doors) || []) carve(d.x + d.w / 2, d.y + d.h / 2);
    for (const st of layout.carveStrips || []) {
      if (!st.h) continue;
      for (let y = st.y + 2; y <= st.y + st.h; y += cell) {
        for (let x = st.x + 2; x <= st.x + st.w; x += cell) {
          const cx = Math.floor(x / cell);
          const cy = Math.floor(y / cell);
          const px = cx * cell + cell / 2;
          const py = cy * cell + cell / 2;
          if (pointBlocked(layout, px, py, 1)) continue;
          walk[cy * cols + cx] = 1;
        }
      }
    }
    return nav;
  }

  function navFor(world) {
    if (!world.nav || world.nav.layout !== world.layout) world.nav = buildWalkGrid(world.layout);
    return world.nav;
  }

  function cellWalkable(nav, cx, cy) {
    if (cx < 0 || cy < 0 || cx >= nav.cols || cy >= nav.rows) return false;
    return nav.walk[cy * nav.cols + cx] === 1;
  }
  function isWalkableWorld(layout, x, y) {
    const nav = layout.__nav || (layout.__nav = buildWalkGrid(layout));
    return cellWalkable(nav, Math.floor(x / nav.cell), Math.floor(y / nav.cell));
  }
  function nearestWalkable(nav, x, y) {
    let cx = clamp(Math.floor(x / nav.cell), 0, nav.cols - 1);
    let cy = clamp(Math.floor(y / nav.cell), 0, nav.rows - 1);
    if (cellWalkable(nav, cx, cy)) return { cx: cx, cy: cy };
    for (let r = 1; r <= 14; r++) {
      for (let dy = -r; dy <= r; dy++) {
        for (let dx = -r; dx <= r; dx++) {
          if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue;
          const nx = cx + dx;
          const ny = cy + dy;
          if (cellWalkable(nav, nx, ny)) return { cx: nx, cy: ny };
        }
      }
    }
    return null;
  }
  function findPath(nav, sx, sy, tx, ty) {
    const start = nearestWalkable(nav, sx, sy);
    const goal = nearestWalkable(nav, tx, ty);
    if (!start || !goal) return [];
    const cols = nav.cols;
    const startI = start.cy * cols + start.cx;
    const goalI = goal.cy * cols + goal.cx;
    if (startI === goalI) return [{ x: goal.cx * nav.cell + nav.cell / 2, y: goal.cy * nav.cell + nav.cell / 2 }];
    const total = nav.cols * nav.rows;
    const gScore = new Float32Array(total); gScore.fill(Infinity);
    const from = new Int32Array(total); from.fill(-1);
    const closed = new Uint8Array(total);
    const heap = [];
    const hcost = function (i) {
      const cx = i % cols; const cy = (i / cols) | 0;
      const dx = Math.abs(cx - goal.cx); const dy = Math.abs(cy - goal.cy);
      return (dx + dy) + (1.4142 - 2) * Math.min(dx, dy);
    };
    const push = function (i, f) {
      heap.push({ i: i, f: f });
      let n = heap.length - 1;
      while (n > 0) {
        const p = (n - 1) >> 1;
        if (heap[p].f <= heap[n].f) break;
        const t = heap[p]; heap[p] = heap[n]; heap[n] = t; n = p;
      }
    };
    const pop = function () {
      const top = heap[0];
      const last = heap.pop();
      if (heap.length) {
        heap[0] = last;
        let n = 0;
        for (;;) {
          const l = n * 2 + 1; const r = l + 1;
          let m = n;
          if (l < heap.length && heap[l].f < heap[m].f) m = l;
          if (r < heap.length && heap[r].f < heap[m].f) m = r;
          if (m === n) break;
          const t = heap[m]; heap[m] = heap[n]; heap[n] = t; n = m;
        }
      }
      return top;
    };
    gScore[startI] = 0;
    push(startI, hcost(startI));
    while (heap.length) {
      const cur = pop();
      const i = cur.i;
      if (closed[i]) continue;
      closed[i] = 1;
      if (i === goalI) break;
      const cx = i % cols; const cy = (i / cols) | 0;
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          if (!dx && !dy) continue;
          const nx = cx + dx; const ny = cy + dy;
          if (!cellWalkable(nav, nx, ny)) continue;
          if (dx && dy && (!cellWalkable(nav, cx + dx, cy) || !cellWalkable(nav, cx, cy + dy))) continue;
          const ni = ny * cols + nx;
          const step = dx && dy ? 1.4142 : 1;
          const tentative = gScore[i] + step;
          if (tentative < gScore[ni]) {
            gScore[ni] = tentative;
            from[ni] = i;
            push(ni, tentative + hcost(ni));
          }
        }
      }
    }
    if (!closed[goalI]) return [];
    const raw = [];
    let cur = goalI;
    while (cur !== -1) {
      raw.push({ x: (cur % cols) * nav.cell + nav.cell / 2, y: ((cur / cols) | 0) * nav.cell + nav.cell / 2 });
      cur = from[cur];
    }
    raw.reverse();
    // line-of-sight smoothing
    const out = [];
    let i = 0;
    while (i < raw.length) {
      let j = raw.length - 1;
      while (j > i && !lineWalkable(nav, raw[i].x, raw[i].y, raw[j].x, raw[j].y)) j--;
      out.push(raw[j]);
      if (j === i) break;
      i = j;
    }
    return out;
  }
  function lineWalkable(nav, x1, y1, x2, y2) {
    const dist = Math.hypot(x2 - x1, y2 - y1);
    const steps = Math.max(1, Math.ceil(dist / 2));
    const layout = nav.layout || null;
    for (let i = 1; i <= steps; i++) {
      const k = i / steps;
      const x = x1 + (x2 - x1) * k;
      const y = y1 + (y2 - y1) * k;
      // a nav cell can be walkable while its edge clips furniture: reject any
      // smoothing jump whose straight line touches a solid prop
      if (layout && pointBlocked(layout, x, y, 0)) return false;
      if (!cellWalkable(nav, Math.floor(x / nav.cell), Math.floor(y / nav.cell))) return false;
    }
    return true;
  }
  // Seated agents start inside their own chair rect: walk out on the straight
  // line towards the first path waypoint so the first step never clips furniture
  // and always points in the direction the agent is actually heading.
  function stepOutPoint(nav, sx, sy, tx, ty) {
    const dx = tx - sx;
    const dy = ty - sy;
    const dist = Math.sqrt(dx * dx + dy * dy);
    if (!(dist > 1)) return null;
    const steps = Math.max(1, Math.ceil(dist / 6));
    for (let i = 1; i <= steps; i++) {
      const k = i / steps;
      const x = sx + dx * k;
      const y = sy + dy * k;
      const free = !nav.layout || !pointBlocked(nav.layout, x, y, 0);
      if (free && cellWalkable(nav, Math.floor(x / nav.cell), Math.floor(y / nav.cell))) return { x: x, y: y };
    }
    return null;
  }

  function routePoints(world, sx, sy, tx, ty) {
    const nav = navFor(world);
    let path = findPath(nav, sx, sy, tx, ty);
    if (!path.length) return null;
    const pts = [];
    pushPt(pts, sx, sy);
    // Step out of the chair towards the destination, then replan from that exact
    // point, so the very first segment can never clip the desk/chair/screens.
    const out = stepOutPoint(nav, sx, sy, tx, ty);
    if (out) {
      const replanned = findPath(nav, out.x, out.y, tx, ty);
      if (replanned.length) path = replanned;
      pushPt(pts, out.x, out.y);
    }
    for (let i = 0; i < path.length; i++) pushPt(pts, path[i].x, path[i].y);
    pushPt(pts, tx, ty);
    return pts;
  }
  function spotKey(x, y) {
    return Math.round(x / 4) + ':' + Math.round(y / 4);
  }
  function standCandidates(layout, desk) {
    const list = [];
    for (const c of desk.approachCandidates) list.push({ x: c.x, y: c.y });
    list.push({ x: desk.seatX + 34, y: desk.seatY + 18 });
    list.push({ x: desk.seatX - 34, y: desk.seatY + 18 });
    return list;
  }
  function reserveStand(world, desk, agentId) {
    const nav = navFor(world);
    const cands = standCandidates(world.layout, desk);
    for (const c of cands) {
      if (!cellWalkable(nav, Math.floor(c.x / nav.cell), Math.floor(c.y / nav.cell))) continue;
      const key = spotKey(c.x, c.y);
      if (world.reserved[key] && world.reserved[key] !== agentId) continue;
      world.reserved[key] = agentId;
      return { x: c.x, y: c.y, key: key };
    }
    // queue nearby: nearest free walkable cell around the primary approach
    const base = cands[0];
    const near = nearestWalkable(nav, base.x, base.y);
    if (!near) return null;
    for (let r = 1; r <= 8; r++) {
      for (let dy = -r; dy <= r; dy++) {
        for (let dx = -r; dx <= r; dx++) {
          if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue;
          const cx = near.cx + dx; const cy = near.cy + dy;
          if (!cellWalkable(nav, cx, cy)) continue;
          const x = cx * nav.cell + nav.cell / 2; const y = cy * nav.cell + nav.cell / 2;
          const key = spotKey(x, y);
          if (world.reserved[key] && world.reserved[key] !== agentId) continue;
          world.reserved[key] = agentId;
          return { x: x, y: y, key: key };
        }
      }
    }
    return null;
  }
  function releaseStand(world, ent) {
    if (ent.spotKey && world.reserved[ent.spotKey] === ent.id) delete world.reserved[ent.spotKey];
    ent.spotKey = null;
  }

  // -------------------------------------------------------------------- world
  function primeWorld(world, state) {
    const s = safeState(state);
    world.chatSeen = maxChatAt(s.chat);
    const agents = sanitizeAgents(s.agents);
    world.msgBaseline = Object.create(null);
    for (let i = 0; i < agents.length; i++) {
      const a = agents[i];
      const lm = a.lastMessage;
      world.msgBaseline[a.id] = lm ? num(lm.at, 0) : -Infinity;
    }
    const tasks = sanitizeTasks(s.tasks);
    for (let i = 0; i < tasks.length; i++) world.taskStatus[tasks[i].id] = tasks[i].status;
    world.primed = true;
  }

  function createWorld(state, opts) {
    const o = opts || {};
    const world = {
      world: true,
      version: 1,
      width: WORLD_W,
      height: WORLD_H,
      wallH: WALL_H,
      time: 0,
      layout: null,
      agents: [],
      byId: Object.create(null),
      order: [],
      cards: [],
      boardColumns: [],
      bubbles: [],
      bubblePool: [],
      confetti: [],
      confettiPool: [],
      flying: [],
      cheers: [],
      pendingDeliveries: [],
      selectedId: null,
      hoverId: null,
      hoverTaskId: null,
      hoverArea: null,
      hoverPos: null,
      view: { scale: 1, ox: 0, oy: 0, cssW: 0, cssH: 0, zoom: 1, panX: 0, panY: 0, fit: 1 },
      msgKeys: Object.create(null),
      msgKeyCount: 0,
      msgBaseline: Object.create(null),
      chatSeen: -Infinity,
      taskStatus: Object.create(null),
      stateRef: null,
      revision: null,
      reducedMotion: !!o.reducedMotion,
      idle: true,
      lastDeliveryAt: -999,
      stats: { agents: 0, tasks: 0, pending: 0, inProgress: 0, completed: 0, running: 0, failed: 0, provisioning: 0 },
      nextBubbleId: 1,
      choreo: {
        nextAt: 0,
        sympathyId: null,
        sympathyAt: -100,
        collabAt: 6,
        boardQueue: [],
        lastIntent: '',
        intents: 0,
        rng: mulberry32(hashString('choreo') ^ 0x5bd1e995),
      },
      idsSig: '',
      nav: null,
      reserved: Object.create(null),
    };
    primeWorld(world, state);
    stepWorld(world, state, 0, o);
    return world;
  }

  function createAgentRuntime(world, agent, desk) {
    const seed = seededRandom(agent.id, 'agent');
    const rng = mulberry32(hashString('rng:' + agent.id) ^ 0x51ed270b);
    const ent = {
      id: agent.id,
      name: agent.name,
      role: agent.role,
      status: agent.status,
      desk: desk,
      homeX: desk ? desk.seatX : WORLD_W / 2,
      homeY: desk ? desk.seatY : WORLD_H / 2,
      x: desk ? desk.seatX : WORLD_W / 2,
      y: desk ? desk.seatY : WORLD_H / 2,
      phase: 'seat',
      journey: null,
      rng: rng,
      seed: Math.floor(seed() * 1e9),
      hair: Math.floor(seed() * 6),
      shirtKind: Math.floor(seed() * 4),
      skinShade: Math.floor(seed() * 3),
      mug: seed() < 0.6,
      plant: seed() < 0.3,
      typingPhase: seed() * 10,
      walkPhase: 0,
      blinkPhase: seed() * 10,
      // Batch 1: per-agent animation personality (deterministic, seeded)
      speedScale: 0.88 + seed() * 0.24,
      swing: seed() < 0.5 ? 0 : 1,
      appKind: Math.floor(seed() * 4),
      idlePose: Math.floor(seed() * 3),
      idlePoseTtl: 4 + seed() * 7,
      sipTtl: 0,
      cooldown: 2 + seed() * 8,
      waitT: 0,
      spotKey: null,
      coffeeTtl: 0,
      pingTtl: 0,
      alarmAt: -100,
      materialT: 1,
      msgAt: world.msgBaseline[agent.id] === undefined ? -Infinity : world.msgBaseline[agent.id],
      lastMsgKey: '',
      task: null,
      completed: 0,
      error: '',
      unread: 0,
      model: agent.model,
      facing: 0,
      dirX: 0,
      dirY: 0,
      moveDir: 'up',
      pad: null,
      padIndex: -1,
      carry: null,
      lookX: 0,
      lookUp: false,
      lookTtl: 0,
      stretchT: 0,
      chairShift: 0,
      chairVel: 0,
      chairSide: seed() < 0.5 ? -1 : 1,
      reviewCooldown: 9 + seed() * 10,
      intentCooldown: 2 + seed() * 8,
      lastActionAt: -100,
      collabPartner: null,
    };
    if (agent.status === 'provisioning') {
      ent.materialT = 0;
      const slots = world.layout.padSlots;
      ent.pad = slots[0];
      ent.x = ent.pad.x;
      ent.y = ent.pad.y;
    }
    return ent;
  }

  function deskFor(layout, id) {
    return layout && layout.deskMap ? layout.deskMap[id] : null;
  }

  function findByName(world, name) {
    const n = str(name);
    if (!n) return null;
    for (let i = 0; i < world.agents.length; i++) if (world.agents[i].name === n) return world.agents[i];
    return null;
  }

  function reconcile(world, state, opts) {
    const s = safeState(state);
    if (s === world.stateRef && s.revision === world.revision) return;
    world.stateRef = s;
    world.revision = s.revision;

    const agents = sanitizeAgents(s.agents);
    const idsSig = agents.map(function (a) { return a.id; }).sort().join('\u0001');
    if (idsSig !== world.idsSig || !world.layout) {
      world.layout = layoutWorld(agents, opts);
      world.idsSig = idsSig;
      world.nav = null;
      world.reserved = Object.create(null);
    }
    const layout = world.layout;

    // 1. entity creation / home update
    const nextById = Object.create(null);
    const nextAgents = [];
    for (let i = 0; i < agents.length; i++) {
      const a = agents[i];
      let ent = world.byId[a.id];
      const desk = deskFor(layout, a.id);
      if (!ent) {
        const fallbackDesk = desk || layout.desks[Math.min(i, layout.desks.length - 1)] || null;
        ent = createAgentRuntime(world, a, fallbackDesk);
        if (a.status === 'failed') {
          ent.alarmAt = 0;
          spawnBubble(world, ent, a.error || '', 'alarm', 6000);
          if (world.choreo && a.role !== 'lead') {
            world.choreo.sympathyId = ent.id;
            world.choreo.sympathyAt = world.time;
          }
        }
      } else if (desk && desk !== ent.desk) {
        ent.desk = desk;
        ent.homeX = desk.seatX;
        ent.homeY = desk.seatY;
        if (ent.phase === 'seat' && !ent.journey) {
          ent.x = ent.homeX;
          ent.y = ent.homeY;
        }
      }
      nextById[a.id] = ent;
      nextAgents.push(ent);
    }
    world.agents = nextAgents;
    world.byId = nextById;
    world.order = layout.desks.map(function (d) { return nextById[d.agentId]; }).filter(Boolean);
    world.idle = nextAgents.length === 0;

    // 2. new chat messages -> deliveries / bubbles
    const chat = sanitizeChat(s.chat);
    for (let i = 0; i < chat.length; i++) {
      const m = chat[i];
      if (!(m.at > world.chatSeen)) continue;
      noteMessage(world, {
        senderId: m.senderId,
        senderName: m.senderName,
        targetId: m.targetId,
        targetName: m.targetName,
        text: m.text,
        at: m.at,
      }, opts);
    }
    let chatMax = -Infinity;
    for (let i = 0; i < chat.length; i++) if (chat[i].at > chatMax) chatMax = chat[i].at;
    if (Number.isFinite(chatMax)) world.chatSeen = Math.max(world.chatSeen, chatMax);

    // 3. per-agent props, status transitions, lastMessage fallback
    for (let i = 0; i < agents.length; i++) {
      const a = agents[i];
      const ent = nextById[a.id];
      if (ent.status !== a.status) handleStatusChange(world, ent, ent.status, a.status, opts);
      ent.name = a.name;
      ent.role = a.role;
      ent.status = a.status;
      ent.error = a.error;
      ent.task = a.task;
      ent.completed = a.completed;
      ent.unread = a.unread;
      ent.model = a.model;
      const lm = a.lastMessage;
      if (lm && lm.text) {
        const key = 'm' + num(lm.at, 0) + '>' + lm.fromName + '>' + lm.toName + '|' + lm.text.slice(0, 48);
        if (key !== ent.lastMsgKey) {
          ent.lastMsgKey = key;
          const at = num(lm.at, 0);
          if (at > (ent.msgAt || -Infinity)) {
            ent.msgAt = at;
            if (lm.direction === 'in') {
              noteMessage(world, { senderId: '', senderName: lm.fromName, targetId: ent.id, targetName: ent.name, text: lm.text, at: at }, opts);
            } else {
              noteMessage(world, { senderId: ent.id, senderName: ent.name, targetId: '', targetName: lm.toName, text: lm.text, at: at }, opts);
            }
          }
        }
      }
    }

    // 4. provisioning pads
    const provs = [];
    for (let i = 0; i < nextAgents.length; i++) if (nextAgents[i].status === 'provisioning') provs.push(nextAgents[i]);
    provs.sort(function (a, b) { return a.id < b.id ? -1 : a.id > b.id ? 1 : 0; });
    for (let i = 0; i < provs.length; i++) {
      const p = provs[i];
      p.padIndex = i;
      p.pad = layout.padSlots[i % layout.padSlots.length];
      p.x = p.pad.x;
      p.y = p.pad.y;
    }

    // 5. tasks, board cards, celebrations
    const tasks = sanitizeTasks(s.tasks);
    const board = layoutBoardCards(layout, tasks);
    world.cards = board.cards;
    world.boardColumns = board.columns;
    for (let i = 0; i < tasks.length; i++) {
      const t = tasks[i];
      const prev = world.taskStatus[t.id];
      if (prev !== 'completed' && t.status === 'completed') celebrate(world, t, opts);
      if (prev !== undefined && prev !== t.status) {
        if (t.status === 'in_progress') queueBoardIntent(world, t, 'claim');
        else if (t.status === 'completed') queueBoardIntent(world, t, 'complete');
      }
      world.taskStatus[t.id] = t.status;
    }

    // 6. stats
    const stats = world.stats;
    stats.agents = nextAgents.length;
    stats.tasks = tasks.length;
    stats.pending = 0; stats.inProgress = 0; stats.completed = 0;
    stats.running = 0; stats.failed = 0; stats.provisioning = 0;
    for (let i = 0; i < tasks.length; i++) {
      if (tasks[i].status === 'pending') stats.pending++;
      else if (tasks[i].status === 'in_progress') stats.inProgress++;
      else stats.completed++;
    }
    for (let i = 0; i < nextAgents.length; i++) {
      const st = nextAgents[i].status;
      if (st === 'running') stats.running++;
      else if (st === 'failed') stats.failed++;
      else if (st === 'provisioning') stats.provisioning++;
    }
  }

  function handleStatusChange(world, ent, prev, next, opts) {
    if (next === 'failed') {
      ent.alarmAt = world.time;
      ent.phase = 'seat';
      ent.journey = null;
      ent.x = ent.homeX;
      ent.y = ent.homeY;
      releaseStand(world, ent);
      ent.carry = null;
      ent.lookX = 0;
      ent.lookUp = false;
      spawnBubble(world, ent, ent.error || '', 'alarm', 6000);
      if (world.choreo && ent.role !== 'lead') {
        world.choreo.sympathyId = ent.id;
        world.choreo.sympathyAt = world.time;
      }
      return;
    }
    if (next === 'provisioning') {
      ent.materialT = 0;
      ent.phase = 'seat';
      ent.journey = null;
      releaseStand(world, ent);
      ent.pingTtl = 1.1;
      ent.carry = null;
      ent.lookX = 0;
      ent.lookUp = false;
      return;
    }
    ent.alarmAt = -100;
    if (prev === 'provisioning') {
      ent.materialT = 1;
      ent.pingTtl = 1.2;
      if (world.reducedMotion) {
        ent.x = ent.homeX;
        ent.y = ent.homeY;
        return;
      }
      const startX = ent.pad ? ent.pad.x : ent.x;
      const startY = ent.pad ? ent.pad.y : ent.y;
      const stand = reserveStand(world, ent.desk, ent.id);
      const dest = stand || (ent.desk ? ent.desk.approachCandidates[0] : { x: ent.homeX, y: ent.homeY + 40 });
      const pts = routePoints(world, startX, startY, dest.x, dest.y);
      ent.x = startX;
      ent.y = startY;
      if (pts && pts.length > 1) {
        if (stand) ent.spotKey = stand.key;
        pushPt(pts, ent.homeX, ent.homeY);
        ent.journey = { kind: 'arrive', points: pts, idx: 0, stage: 'to', timer: 0, speed: 150 };
        ent.phase = 'walk';
        faceTowards(ent, pts);
      }
      return;
    }
    if (next === 'running') ent.typingPhase = 0;
    void opts;
  }

  // ------------------------------------------------------------------ bubbles
  function clampBubbleText(text, max) {
    let s = typeof text === 'string' ? text : text === null || text === undefined ? '' : String(text);
    s = s.replace(/\s+/g, ' ').trim();
    const limit = Math.max(1, Math.floor(num(max, MAX_BUBBLE)));
    if (s.length <= limit) return s;
    if (limit === 1) return '…';
    let cut = s.slice(0, limit - 1);
    const space = cut.lastIndexOf(' ');
    if (space > limit * 0.45) cut = cut.slice(0, space);
    cut = cut.replace(/[\s,.;:!?\-—–]+$/, '');
    return cut + '…';
  }

  function spawnBubble(world, agent, text, kind, ttlMs) {
    if (!agent) return null;
    const clean = clampBubbleText(text, MAX_BUBBLE);
    if (!clean && kind !== 'alarm') return null;
    for (let i = world.bubbles.length - 1; i >= 0; i--) {
      const b = world.bubbles[i];
      if (b.agentId === agent.id && b.kind !== 'alarm') {
        world.bubbles.splice(i, 1);
        world.bubblePool.push(b);
      }
    }
    let b = world.bubblePool.pop();
    if (!b) b = {};
    b.id = world.nextBubbleId++;
    b.agentId = agent.id;
    b.text = clean;
    b.kind = kind || 'chat';
    b.ttl = Math.max(400, num(ttlMs, BUBBLE_TTL));
    b.maxTtl = b.ttl;
    b.born = world.time;
    world.bubbles.push(b);
    if (world.bubbles.length > 14) {
      const old = world.bubbles.shift();
      if (old) world.bubblePool.push(old);
    }
    return b;
  }

  function stepBubbles(world, dt) {
    const list = world.bubbles;
    for (let i = list.length - 1; i >= 0; i--) {
      const b = list[i];
      b.ttl -= dt;
      if (b.ttl <= 0 || !world.byId[b.agentId]) {
        list.splice(i, 1);
        world.bubblePool.push(b);
      }
    }
  }

  // ------------------------------------------------------------------ messages
  function noteMessage(world, msg, opts) {
    const text = clampBubbleText(msg && msg.text, MAX_BUBBLE);
    if (!text) return;
    const at = num(msg.at, world.time);
    const key = at + '|' + str(msg.senderId) + '|' + str(msg.targetId) + '|' + text.slice(0, 60);
    if (world.msgKeys[key]) return;
    world.msgKeys[key] = 1;
    world.msgKeyCount++;
    if (world.msgKeyCount > 600) {
      world.msgKeys = Object.create(null);
      world.msgKeyCount = 0;
    }
    let speaker = msg.senderId ? world.byId[msg.senderId] : null;
    if (!speaker && msg.senderName) speaker = findByName(world, msg.senderName);
    let target = msg.targetId ? world.byId[msg.targetId] : null;
    if (!target && msg.targetName) target = findByName(world, msg.targetName);
    if (speaker) speaker.msgAt = Math.max(speaker.msgAt === undefined ? -Infinity : speaker.msgAt, at);
    if (target) target.msgAt = Math.max(target.msgAt === undefined ? -Infinity : target.msgAt, at);
    // do not animate deliveries/bubbles while someone is still materialising
    if ((speaker && speaker.status === 'provisioning') || (target && target.status === 'provisioning')) return;
    if (!speaker) {
      if (target) {
        target.lookX = 0;
        spawnBubble(world, target, text, 'in', 3400);
      }
      return;
    }
    if (!target || target === speaker) {
      spawnBubble(world, speaker, text, 'chat', 3400);
      return;
    }
    if (world.reducedMotion || (opts && opts.reducedMotion)) {
      spawnBubble(world, speaker, text, 'chat', 3000);
      target.pingTtl = 1.4;
      return;
    }
    if (world.pendingDeliveries.length >= 8) world.pendingDeliveries.shift();
    world.pendingDeliveries.push({ speakerId: speaker.id, targetId: target.id, text: text, at: at });
  }

  function beginDelivery(world, speaker, target, text, opts) {
    if (!speaker || !target || world.reducedMotion || (opts && opts.reducedMotion)) {
      if (speaker) spawnBubble(world, speaker, text, 'chat', 3000);
      if (target) target.pingTtl = 1.4;
      return;
    }
    const stand = reserveStand(world, target.desk, speaker.id);
    if (!stand) {
      spawnBubble(world, speaker, text, 'chat', 3000);
      target.pingTtl = 1.4;
      return;
    }
    const pts = routePoints(world, speaker.x, speaker.y, stand.x, stand.y);
    if (!pts || pts.length < 2) {
      releaseStand(world, speaker);
      spawnBubble(world, speaker, text, 'chat', 3000);
      target.pingTtl = 1.4;
      return;
    }
    speaker.spotKey = stand.key;
    speaker.carry = 'envelope';
    speaker.journey = {
      kind: 'message',
      points: pts,
      idx: 0,
      stage: 'to',
      timer: 0,
      speed: WALK_SPEED * num(speaker.speedScale, 1),
      targetId: target.id,
      text: text,
    };
    speaker.phase = 'walk';
    speaker.walkPhase = (speaker.seed % 7) * 0.9;
    faceTowards(speaker, pts);
  }

  function stepPendingDeliveries(world, opts) {
    if (!world.pendingDeliveries.length) return;
    if (world.time - world.lastDeliveryAt < 0.4) return;
    for (let i = 0; i < world.pendingDeliveries.length; i++) {
      const d = world.pendingDeliveries[i];
      const speaker = world.byId[d.speakerId];
      const target = world.byId[d.targetId];
      if (!speaker || !target) {
        world.pendingDeliveries.splice(i, 1);
        i--;
        continue;
      }
      if (speaker.journey || speaker.status === 'provisioning' || speaker.status === 'failed') continue;
      world.pendingDeliveries.splice(i, 1);
      world.lastDeliveryAt = world.time;
      beginDelivery(world, speaker, target, d.text, opts);
      break;
    }
  }

  function setMoveDirection(ent, dx, dy) {
    if (!Number.isFinite(dx) || !Number.isFinite(dy)) return;
    if (Math.abs(dx) < 0.2 && Math.abs(dy) < 0.2) return;
    if (Math.abs(dx) >= Math.abs(dy)) {
      ent.facing = dx > 0 ? 1 : -1;
      ent.dirX = ent.facing;
      ent.dirY = 0;
      ent.moveDir = ent.facing > 0 ? 'right' : 'left';
    } else {
      ent.facing = 0;
      ent.dirX = 0;
      ent.dirY = dy > 0 ? 1 : -1;
      ent.moveDir = dy > 0 ? 'down' : 'up';
    }
  }

  function faceTowards(ent, points) {
    if (!points || !points.length) return;
    for (let i = 0; i < points.length; i++) {
      const dx = points[i].x - ent.x;
      const dy = points[i].y - ent.y;
      if (Math.abs(dx) + Math.abs(dy) > 0.5) {
        setMoveDirection(ent, dx, dy);
        return;
      }
    }
  }

  // ------------------------------------------------------------------- walking
  function pickWalkSpot(world, ent) {
    const spots = world.layout.walkSpots || [];
    if (!spots.length) return null;
    for (let tries = 0; tries < 6; tries++) {
      const idx = Math.floor(ent.rng() * spots.length) % spots.length;
      const s = spots[idx];
      if (Math.abs(s.x - ent.homeX) + Math.abs(s.y - ent.homeY) > 80) return s;
    }
    return null;
  }

  function startWander(world, ent, spot) {
    const pts = routePoints(world, ent.x, ent.y, spot.x, spot.y);
    if (!pts || pts.length < 2) {
      ent.cooldown = 4;
      return;
    }
    ent.journey = {
      kind: 'wander',
      points: pts,
      idx: 0,
      stage: 'to',
      timer: 0,
      speed: (118 + ent.rng() * 44) * num(ent.speedScale, 1),
      spot: spot,
    };
    ent.phase = 'walk';
    ent.walkPhase = (ent.seed % 7) * 0.9;
    faceTowards(ent, pts);
  }

  function finishJourney(world, ent) {
    releaseStand(world, ent);
    ent.journey = null;
    ent.phase = 'seat';
    ent.x = ent.homeX;
    ent.y = ent.homeY;
    ent.cooldown = 5 + ent.rng() * 9;
    ent.intentCooldown = Math.max(num(ent.intentCooldown, 0), 0.8 + ent.rng() * 1.6);
    ent.walkPhase = 0;
    ent.facing = 0;
    ent.dirX = 0;
    ent.dirY = 0;
    ent.carry = null;
    ent.collabPartner = null;
    ent.lookX = 0;
    ent.lookUp = false;
    ent.moveDir = 'up'; // seated agents face their monitor (up-screen)
  }

  function lookAtPoint(ent, x, y) {
    if (!Number.isFinite(x) || !Number.isFinite(y)) return;
    ent.lookX = x < ent.x - 6 ? -1 : x > ent.x + 6 ? 1 : 0;
    ent.lookTtl = 2.6;
  }

  function arrive(world, ent) {
    const j = ent.journey;
    if (!j) return;
    if (j.stage === 'back' || j.kind === 'arrive') {
      finishJourney(world, ent);
      return;
    }
    const data = j.data || {};
    if (j.kind === 'message') {
      spawnBubble(world, ent, j.text, 'chat', 3400);
      ent.carry = null;
      const target = world.byId[j.targetId];
      if (target) {
        target.pingTtl = 1.6;
        target.msgAt = Math.max(target.msgAt === undefined ? -Infinity : target.msgAt, world.time);
        lookAtPoint(target, ent.x, ent.y);
        lookAtPoint(ent, target.x, target.y);
      }
      j.stage = 'pause';
      j.timer = 2.4;
      return;
    }
    if (j.kind === 'claim' || j.kind === 'complete') {
      const card = world.cards.filter(function (c) { return c.taskId === data.taskId; })[0];
      const bx = card ? card.x + card.w / 2 : world.layout.board.x + 100;
      const by = card ? card.y + card.h / 2 : world.layout.board.y + 60;
      if (!world.reducedMotion) {
        world.flying.push({
          kind: 'sticky', taskId: data.taskId, subject: '', ownerId: ent.id,
          x0: ent.x, y0: ent.y - 30, x1: bx, y1: by, t: 0, dur: 720,
        });
        if (world.flying.length > 10) world.flying.shift();
      }
      if (j.kind === 'complete') {
        burst(world, bx, by, 12);
        world.cheers.push({ x: bx, y: by, ttl: 1400, maxTtl: 1400, kind: 'check' });
        if (world.cheers.length > 12) world.cheers.shift();
        spawnBubble(world, ent, '✓ ' + clampBubbleText(data.subject, 60), 'done', 3200);
      } else {
        spawnBubble(world, ent, '✓', 'claim', 2600);
      }
      ent.lookUp = true;
      ent.lookTtl = 2.4;
      j.stage = 'pause';
      j.timer = j.kind === 'complete' ? 2.8 : 2.2;
      return;
    }
    if (j.kind === 'coffee') {
      ent.coffeeTtl = 3.6;
      ent.carry = 'mug';
      spawnBubble(world, ent, '~', 'coffee', 2200);
      j.stage = 'pause';
      j.timer = 3.4;
      return;
    }
    if (j.kind === 'collab') {
      const partner = world.byId[data.partnerId];
      if (partner) lookAtPoint(ent, partner.x, partner.y);
      spawnBubble(world, ent, '…', 'chat', 2600);
      j.stage = 'pause';
      j.timer = 2.8;
      return;
    }
    if (j.kind === 'review') {
      ent.lookUp = true;
      ent.lookX = -1;
      ent.lookTtl = 3.4;
      j.stage = 'pause';
      j.timer = 3.6;
      return;
    }
    if (j.kind === 'visit' || j.kind === 'sympathy') {
      const target = world.byId[data.targetId];
      if (target) lookAtPoint(ent, target.x, target.y);
      spawnBubble(world, ent, '!', 'concern', 2800);
      if (target) target.pingTtl = 1.4;
      j.stage = 'pause';
      j.timer = 2.6;
      return;
    }
    j.stage = 'pause';
    j.timer = 1.8 + ent.rng() * 1.6;
  }

  function advanceJourney(world, ent, dtSec) {
    const j = ent.journey;
    if (!j) return;
    if (j.stage === 'to' || j.stage === 'back') {
      ent.phase = 'walk';
      const pt = j.points[j.idx];
      if (!pt) {
        arrive(world, ent);
        return;
      }
      const dx = pt.x - ent.x;
      const dy = pt.y - ent.y;
      const dist = Math.sqrt(dx * dx + dy * dy);
      const stepLen = num(j.speed, WALK_SPEED) * dtSec;
      if (dist <= Math.max(0.6, stepLen)) {
        ent.x = pt.x;
        ent.y = pt.y;
        j.idx++;
        if (j.idx >= j.points.length) arrive(world, ent);
      } else if (dist > 0.0001) {
        const nx = ent.x + (dx / dist) * stepLen;
        const ny = ent.y + (dy / dist) * stepLen;
        let blocked = false;
        for (let a = 0; a < world.agents.length; a++) {
          const other = world.agents[a];
          if (other === ent) continue;
          if (other.phase !== 'walk' && other.status !== 'provisioning') continue;
          const ox = nx - other.x; const oy = ny - other.y;
          if (ox * ox + oy * oy < 100) { blocked = true; break; }
        }
        if (blocked) {
          ent.waitT = (ent.waitT || 0) + dtSec;
          if (ent.waitT < 1.2) return;
        } else {
          ent.waitT = Math.max(0, (ent.waitT || 0) - dtSec * 2);
        }
        ent.x = nx;
        ent.y = ny;
        setMoveDirection(ent, dx, dy);
      }
      ent.walkPhase += dtSec * 9;
      return;
    }
    // pause stage: small head-turn / look-at acting while waiting
    j.timer -= dtSec;
    if (j.kind === 'review') {
      const tick = Math.floor((j.pause - j.timer) / 0.7);
      ent.lookX = tick % 2 === 0 ? -1 : 1;
      ent.lookUp = tick % 2 === 0;
      ent.lookTtl = 1.0;
    } else if (j.kind === 'collab' || j.kind === 'visit' || j.kind === 'sympathy') {
      const data = j.data || {};
      const other = data.partnerId ? world.byId[data.partnerId] : data.targetId ? world.byId[data.targetId] : null;
      if (other) {
        lookAtPoint(ent, other.x, other.y);
        ent.lookTtl = 1.2;
      }
    }
    if (j.timer > 0) return;
    if (j.kind === 'arrive') {
      finishJourney(world, ent);
      return;
    }
    const rev = [];
    for (let i = j.points.length - 1; i >= 0; i--) pushPt(rev, j.points[i].x, j.points[i].y);
    pushPt(rev, ent.homeX, ent.homeY);
    j.points = rev;
    j.idx = 0;
    j.stage = 'back';
    j.timer = 0;
  }

  function stepAgent(world, ent, dt, dtSec, opts) {
    if (!Number.isFinite(ent.x) || !Number.isFinite(ent.y)) {
      ent.x = ent.homeX;
      ent.y = ent.homeY;
      ent.journey = null;
      ent.phase = 'seat';
    }
    ent.typingPhase += dtSec * (ent.status === 'running' ? 7 : 1.4);
    ent.blinkPhase += dtSec;
    if (ent.pingTtl > 0) ent.pingTtl = Math.max(0, ent.pingTtl - dtSec);
    if (ent.coffeeTtl > 0) ent.coffeeTtl = Math.max(0, ent.coffeeTtl - dtSec);

    if (ent.status === 'provisioning') {
      ent.materialT = clamp01(num(ent.materialT, 0) + dt / 900);
      ent.moveDir = 'up';
      ent.dirX = 0;
      ent.dirY = 0;
      const pad = ent.pad || world.layout.padSlots[0];
      if (pad) {
        ent.x = pad.x;
        ent.y = pad.y;
      }
      ent.phase = 'seat';
      ent.journey = null;
      return;
    }
    if (ent.status === 'failed') {
      ent.journey = null;
      ent.phase = 'seat';
      ent.x = ent.homeX;
      ent.y = ent.homeY;
      if (world.time - ent.alarmAt > 7) {
        ent.alarmAt = world.time;
        spawnBubble(world, ent, ent.error || '', 'alarm', 5200);
      }
      return;
    }

    if (ent.journey) {
      advanceJourney(world, ent, dtSec);
    } else {
      ent.phase = 'seat';
      if (!Number.isFinite(ent.x)) ent.x = ent.homeX;
      if (!Number.isFinite(ent.y)) ent.y = ent.homeY;
      if (ent.status === 'inactive' && !world.reducedMotion) {
        ent.cooldown = num(ent.cooldown, 1.2) - dtSec;
      } else if (ent.status === 'inactive') {
        if (ent.coffeeTtl > 0) ent.coffeeTtl = 0;
        ent.cooldown = 6 + ent.rng() * 6;
      }
      if (ent.status === 'inactive' && !world.reducedMotion) {
        // intents are picked by the global choreography pass
        ent.cooldown = Math.min(num(ent.cooldown, 1), 1.2);
      }
      if (ent.phase === 'seat' && !ent.journey) {
        ent.x = ent.homeX;
        ent.y = ent.homeY;
      }
    }

    if (ent.journey) {
      ent.x = clamp(ent.x, 8, WORLD_W - 8);
      ent.y = clamp(ent.y, WALL_H + 6, WORLD_H - 6);
    }
    void dt;
    void opts;
  }

  // ---------------------------------------------------------------- particles
  function burst(world, x, y, count, opts) {
    if (world.reducedMotion) return;
    const rnd = world.burstRng || (world.burstRng = mulberry32(0x5eed1234));
    const n = Math.max(0, Math.min(60, Math.floor(num(count, 16))));
    for (let i = 0; i < n; i++) {
      let p = world.confettiPool.pop();
      if (!p) p = {};
      p.x = num(x, 0) + (rnd() * 2 - 1) * 18;
      p.y = num(y, 0) + (rnd() * 2 - 1) * 6;
      p.vx = (rnd() * 2 - 1) * 150;
      p.vy = -70 - rnd() * 150;
      p.g = 360 + rnd() * 120;
      p.life = 800 + rnd() * 800;
      p.ttl = p.life;
      p.colorIndex = Math.floor(rnd() * 16);
      p.size = 2 + Math.floor(rnd() * 3);
      p.spin = (rnd() * 2 - 1) * 12;
      p.rot = rnd() * 6.28;
      world.confetti.push(p);
    }
    if (world.confetti.length > 260) world.confetti.splice(0, world.confetti.length - 260);
    void opts;
  }

  function stepConfetti(world, dt) {
    const list = world.confetti;
    const dtS = dt / 1000;
    for (let i = list.length - 1; i >= 0; i--) {
      const p = list[i];
      p.ttl -= dt;
      if (p.ttl <= 0) {
        list.splice(i, 1);
        world.confettiPool.push(p);
        continue;
      }
      p.vy += p.g * dtS;
      p.x += p.vx * dtS;
      p.y += p.vy * dtS;
      p.rot += p.spin * dtS;
    }
  }

  function celebrate(world, task, opts) {
    const card = world.cards.filter(function (c) { return c.taskId === task.id; })[0] || null;
    const bx = card ? card.x + card.w / 2 : world.layout.board.x + world.layout.board.w / 2;
    const by = card ? card.y + card.h / 2 : world.layout.board.y + world.layout.board.h / 2;
    const owner = task.ownerName ? findByName(world, task.ownerName) : null;
    world.cheers.push({ x: bx, y: by, ttl: 1600, maxTtl: 1600, kind: 'check' });
    if (world.cheers.length > 12) world.cheers.shift();
    if (!world.reducedMotion) {
      burst(world, bx, by, 18);
      if (owner) {
        world.flying.push({
          taskId: task.id,
          subject: task.subject,
          ownerId: owner.id,
          x0: bx, y0: by,
          x1: owner.homeX, y1: owner.homeY - 12,
          t: 0,
          dur: 1050,
        });
        if (world.flying.length > 8) world.flying.shift();
      }
    }
    if (owner) {
      spawnBubble(world, owner, '✓ ' + task.subject, 'done', 3800);
      owner.pingTtl = 1.8;
      owner.cooldown = 4;
    }
    void opts;
  }

  function stepFlying(world, dt, opts) {
    const list = world.flying;
    for (let i = list.length - 1; i >= 0; i--) {
      const f = list[i];
      f.t += dt;
      const p = clamp01(f.t / (f.dur || 1));
      if (p >= 1) {
        const owner = world.byId[f.ownerId];
        if (owner) {
          burst(world, owner.homeX, owner.homeY - 10, 14);
          owner.pingTtl = 1.4;
        } else {
          burst(world, f.x1, f.y1, 10);
        }
        list.splice(i, 1);
        void opts;
      }
    }
  }

  function stepCheers(world, dt) {
    const list = world.cheers;
    for (let i = list.length - 1; i >= 0; i--) {
      list[i].ttl -= dt;
      if (list[i].ttl <= 0) list.splice(i, 1);
    }
  }

  // ------------------------------------------------------------- choreography
  // Every intent below drives the SAME A* navigation as deliveries: agents stand
  // up, walk along real paths, reserve a standing spot and come back. Intents are
  // globally throttled so 16 agents never replan on the same frame.
  function reservePoint(world, x, y, id) {
    if (!Number.isFinite(x) || !Number.isFinite(y)) return null;
    const key = spotKey(x, y);
    if (world.reserved[key] && world.reserved[key] !== id) return null;
    world.reserved[key] = id;
    return { x: x, y: y, key: key };
  }

  function pickFreePoint(world, spots, id) {
    const list = spots || [];
    for (let i = 0; i < list.length; i++) {
      const sp = reservePoint(world, list[i].x, list[i].y, id);
      if (sp) return sp;
    }
    return null;
  }

  function releasePoint(world, sp) {
    if (sp && sp.key && world.reserved[sp.key] !== undefined) delete world.reserved[sp.key];
  }

  function startTravel(world, ent, kind, destX, destY, opts) {
    if (!ent || ent.status === 'failed' || ent.status === 'provisioning') return null;
    if (ent.journey) return null;
    const o = opts || {};
    const pts = routePoints(world, ent.x, ent.y, destX, destY);
    if (!pts || pts.length < 2) return null;
    ent.journey = {
      kind: kind,
      points: pts,
      idx: 0,
      stage: 'to',
      timer: 0,
      pause: num(o.pause, 2.4),
      speed: num(o.speed, WALK_SPEED) * num(ent.speedScale, 1),
      data: o.data || null,
      text: o.text || '',
      targetId: o.targetId || '',
    };
    if (o.key) ent.spotKey = o.key;
    if (o.carry) ent.carry = o.carry;
    ent.phase = 'walk';
    ent.walkPhase = (ent.seed % 7) * 0.9;
    ent.lookX = 0;
    ent.lookUp = false;
    faceTowards(ent, pts);
    return ent.journey;
  }

  function queueBoardIntent(world, task, kind) {
    if (!world || !world.choreo || !task) return;
    const owner = task.ownerName ? findByName(world, task.ownerName) : null;
    if (!owner || owner.status === 'provisioning' || owner.status === 'failed') return;
    const q = world.choreo.boardQueue;
    if (q.length >= 6) q.shift();
    q.push({ agentId: owner.id, kind: kind, taskId: task.id, subject: task.subject, at: world.time });
  }

  function stepBoardQueue(world) {
    const ch = world.choreo;
    const q = ch.boardQueue;
    if (!q.length) return;
    if (world.time < ch.nextAt) return;
    const item = q[0];
    const ent = world.byId[item.agentId];
    if (!ent) { q.shift(); return; }
    if (ent.journey || ent.status === 'failed' || ent.status === 'provisioning') return;
    const dest = pickFreePoint(world, world.layout.spots.boardQueue, ent.id);
    if (!dest) return;
    q.shift();
    const j = startTravel(world, ent, item.kind, dest.x, dest.y, {
      key: dest.key,
      pause: item.kind === 'complete' ? 3.0 : 2.4,
      data: item,
    });
    if (!j) { releasePoint(world, dest); return; }
    ch.nextAt = world.time + PACE.boardGap;
    ch.lastIntent = item.kind;
    ch.intents++;
  }

  function stepSympathy(world) {
    const ch = world.choreo;
    const id = ch.sympathyId;
    if (!id) return;
    const failed = world.byId[id];
    if (!failed || failed.status !== 'failed') { ch.sympathyId = null; return; }
    if (world.time - ch.sympathyAt < 1.5) return;
    if (world.time < ch.nextAt) return;
    const free = function (a) {
      return a && a !== failed && a.status !== 'failed' && a.status !== 'provisioning' && !a.journey;
    };
    let visitor = null;
    const lead = world.agents.filter(function (a) { return a.role === 'lead'; })[0];
    if (lead && free(lead)) visitor = lead;
    if (!visitor) {
      let best = Infinity;
      for (let i = 0; i < world.agents.length; i++) {
        const a = world.agents[i];
        if (!free(a) || a.status !== 'inactive') continue;
        const d = Math.abs(a.x - failed.x) + Math.abs(a.y - failed.y);
        if (d < best) { best = d; visitor = a; }
      }
    }
    if (!visitor) return;
    if (activeWalkers(world) >= PACE.maxWalkers) return;
    const desk = failed.desk || world.layout.deskMap[failed.id];
    if (!desk) { ch.sympathyId = null; return; }
    const stand = reserveStand(world, desk, visitor.id);
    if (!stand) return;
    const kind = visitor.role === 'lead' ? 'visit' : 'sympathy';
    const j = startTravel(world, visitor, kind, stand.x, stand.y, {
      key: stand.key,
      pause: 2.8,
      data: { targetId: failed.id },
    });
    if (!j) { releaseStand(world, visitor); return; }
    ch.sympathyId = null;
    ch.nextAt = world.time + PACE.sympathyGap;
    ch.lastIntent = kind;
    ch.intents++;
  }

  function stepCollab(world) {
    const ch = world.choreo;
    if (world.time < num(ch.collabAt, 6)) return;
    if (world.time < ch.nextAt) return;
    if (activeWalkers(world) + 2 > PACE.maxWalkers) return;
    const spots = world.layout.spots.collab;
    if (!spots || spots.length < 2) { ch.collabAt = world.time + 10; return; }
    const idle = world.agents.filter(function (a) { return a.status === 'inactive' && !a.journey; });
    if (idle.length < 2) { ch.collabAt = world.time + 5; return; }
    const roll = idle[0].rng();
    const a = idle[Math.floor(roll * idle.length) % idle.length];
    let b = null;
    for (let i = 0; i < idle.length; i++) if (idle[i] !== a) { b = idle[i]; break; }
    if (!b) { ch.collabAt = world.time + 8; return; }
    const sa = pickFreePoint(world, [spots[0]], a.id);
    const sb = pickFreePoint(world, [spots[1]], b.id);
    if (!sa || !sb) { releasePoint(world, sa); releasePoint(world, sb); ch.collabAt = world.time + 6; return; }
    const ja = startTravel(world, a, 'collab', sa.x, sa.y, { key: sa.key, pause: 2.6, data: { partnerId: b.id } });
    const jb = startTravel(world, b, 'collab', sb.x, sb.y, { key: sb.key, pause: 2.6, data: { partnerId: a.id } });
    if (!ja || !jb) {
      if (!ja) releasePoint(world, sa); else releaseStand(world, a);
      if (!jb) releasePoint(world, sb); else releaseStand(world, b);
      if (ja) finishJourney(world, a);
      if (jb) finishJourney(world, b);
      ch.collabAt = world.time + 8;
      return;
    }
    a.collabPartner = b.id;
    b.collabPartner = a.id;
    ch.collabAt = world.time + PACE.collabMin + a.rng() * (PACE.collabMax - PACE.collabMin);
    ch.nextAt = world.time + PACE.collabGap;
    ch.lastIntent = 'collab';
    ch.intents++;
  }

  function stepIdleIntent(world, ent, dtSec) {
    if (ent.journey) return;
    const ch = world.choreo;
    const isLead = ent.role === 'lead';
    if (isLead) {
      if (ent.status === 'failed' || ent.status === 'provisioning') return;
      if (num(ent.reviewCooldown, 0) > 0) return;
      ent.reviewCooldown = PACE.leadReviewMin + ent.rng() * (PACE.leadReviewMax - PACE.leadReviewMin);
      if (world.time < ch.nextAt) return;
      if (activeWalkers(world) >= PACE.maxWalkers) return;
      const dest = pickFreePoint(world, world.layout.spots.boardQueue, ent.id);
      if (!dest) return;
      const j = startTravel(world, ent, 'review', dest.x, dest.y, { key: dest.key, pause: 3.6 });
      if (!j) { releasePoint(world, dest); return; }
      ch.nextAt = world.time + PACE.leadGap;
      ch.lastIntent = 'review';
      ch.intents++;
      return;
    }
    if (ent.status !== 'inactive') return;
    if (num(ent.intentCooldown, 0) > 0) return;
    if (world.time < ch.nextAt) { ent.intentCooldown = 0.3; return; }
    if (activeWalkers(world) >= PACE.maxWalkers) { ent.intentCooldown = 0.5; return; }
    const r = ent.rng();
    // coffee run: walk to the kitchen, drink, carry the mug back
    if (r < 0.46) {
      const dest = pickFreePoint(world, world.layout.spots.kitchenQueue, ent.id);
      if (dest) {
        const j = startTravel(world, ent, 'coffee', dest.x, dest.y, { key: dest.key, pause: 2.6 });
        if (j) {
          ent.carry = null;
          ent.intentCooldown = PACE.coffeeMin + ent.rng() * (PACE.coffeeMax - PACE.coffeeMin);
          ch.nextAt = world.time + paceGap(world);
          ch.lastIntent = 'coffee';
          ch.intents++;
          return;
        }
        releasePoint(world, dest);
      }
    }
    // wander to a far walk spot
    if (r < 0.78) {
      const spot = pickWalkSpot(world, ent);
      if (spot) {
        startWander(world, ent, spot);
        ent.intentCooldown = PACE.wanderMin + ent.rng() * (PACE.wanderMax - PACE.wanderMin);
        ch.nextAt = world.time + paceGap(world);
        ch.lastIntent = 'wander';
        ch.intents++;
        return;
      }
    }
    // stretch / look around at the desk
    ent.stretchT = 1.4 + ent.rng() * 1.0;
    ent.lookX = ent.rng() < 0.5 ? -1 : 1;
    ent.lookTtl = 2.2;
    ent.intentCooldown = PACE.stretchMin + ent.rng() * (PACE.stretchMax - PACE.stretchMin);
    ch.nextAt = world.time + paceGap(world);
    ch.lastIntent = 'stretch';
  }

  function activeWalkers(world) {
    let n = 0;
    for (let i = 0; i < world.agents.length; i++) if (world.agents[i].phase === 'walk') n++;
    return n;
  }

  function paceGap(world, min, max) {
    const ch = world.choreo;
    const a = num(min, PACE.intentGapMin);
    const b = Math.max(a, num(max, PACE.intentGapMax));
    const r = ch && ch.rng ? ch.rng() : 0.5;
    return a + r * (b - a);
  }

  // Damped spring: the chair rolls back with a small overshoot on stand-up and
  // eases under the desk again when the agent sits down. Deterministic (no rng).
  function stepChairRoll(ent, dtSec) {
    const target = ent.phase === 'walk' ? 10 : 0;
    const stiffness = 60;
    const damping = 6;
    const vel = num(ent.chairVel, 0) + (target - num(ent.chairShift, 0)) * stiffness * dtSec
      - num(ent.chairVel, 0) * damping * dtSec;
    ent.chairVel = clamp(vel, -160, 160);
    ent.chairShift = clamp(num(ent.chairShift, 0) + ent.chairVel * dtSec, -3, 14);
  }

  function stepChoreography(world, dtSec) {
    const ch = world.choreo;
    if (!ch) return;
    for (let i = 0; i < world.agents.length; i++) {
      const ent = world.agents[i];
      if (ent.lookTtl > 0) {
        ent.lookTtl -= dtSec;
        if (ent.lookTtl <= 0) { ent.lookX = 0; ent.lookUp = false; }
      }
      if (ent.stretchT > 0) ent.stretchT = Math.max(0, ent.stretchT - dtSec);
      if (ent.sipTtl > 0) ent.sipTtl = Math.max(0, ent.sipTtl - dtSec);
      // seated idle micro-poses: look-around / lean-back-sip, no journey needed
      if (!ent.journey && ent.status === 'inactive' && !world.reducedMotion) {
        ent.idlePoseTtl = num(ent.idlePoseTtl, 6) - dtSec;
        if (ent.idlePoseTtl <= 0) {
          ent.idlePose = (num(ent.idlePose, 0) + 1) % 3;
          ent.idlePoseTtl = 6 + ent.rng() * 8;
          if (ent.idlePose === 1) {
            ent.lookX = ent.rng() < 0.5 ? -1 : 1;
            ent.lookTtl = 2.2;
          } else if (ent.idlePose === 2) {
            ent.sipTtl = 1.8;
            ent.lookUp = false;
            ent.lookX = 0;
          }
        }
      }
      if (ent.status !== 'provisioning' && ent.status !== 'failed') {
        if (ent.role === 'lead') ent.reviewCooldown = Math.max(0, num(ent.reviewCooldown, 10) - dtSec);
        ent.intentCooldown = Math.max(0, num(ent.intentCooldown, 4) - dtSec);
      }
      stepChairRoll(ent, dtSec);
      if (ent.status === 'provisioning' || ent.status === 'failed') {
        ent.lookX = 0;
        ent.lookUp = false;
        ent.carry = null;
      }
    }
    if (world.reducedMotion) return;
    stepSympathy(world);
    stepBoardQueue(world);
    stepCollab(world);
    for (let i = 0; i < world.agents.length; i++) {
      stepIdleIntent(world, world.agents[i], dtSec);
    }
  }

  // -------------------------------------------------------------------- step
  function stepWorld(world, state, dtMs, opts) {
    if (!world || world.world !== true) return world;
    const o = opts || {};
    if (o.reducedMotion !== undefined) world.reducedMotion = !!o.reducedMotion;
    const speed = clamp(num(o.speed, 1), 0.25, 4);
    const dt = clamp(num(dtMs, 0), 0, 100) * speed;
    reconcile(world, state, o);
    const dtSec = dt / 1000;
    world.time += dtSec;
    world.idle = world.agents.length === 0;
    for (let i = 0; i < world.agents.length; i++) stepAgent(world, world.agents[i], dt, dtSec, o);
    stepChoreography(world, dtSec);
    stepPendingDeliveries(world, o);
    stepBubbles(world, dt);
    stepConfetti(world, dt);
    stepFlying(world, dt, o);
    stepCheers(world, dt);
    return world;
  }

  // --------------------------------------------------------------- view / hit
  function updateView(world, cssW, cssH, zoom, panX, panY) {
    if (!world) return null;
    const cw = Math.max(1, num(cssW, 1));
    const ch = Math.max(1, num(cssH, 1));
    const z = clamp(num(zoom, 1), 0.2, 3);
    const fit = Math.min(cw / WORLD_W, ch / WORLD_H);
    const scale = Math.max(0.05, fit * z);
    const maxPanX = Math.max(0, (WORLD_W * scale - cw) / 2 / scale);
    const maxPanY = Math.max(0, (WORLD_H * scale - ch) / 2 / scale);
    const px = clamp(num(panX, 0), -maxPanX, maxPanX);
    const py = clamp(num(panY, 0), -maxPanY, maxPanY);
    const v = world.view;
    v.cssW = cw;
    v.cssH = ch;
    v.zoom = z;
    v.fit = fit;
    v.scale = scale;
    v.panX = px;
    v.panY = py;
    v.ox = (cw - WORLD_W * scale) / 2 + px * scale;
    v.oy = (ch - WORLD_H * scale) / 2 + py * scale;
    return v;
  }

  function worldToScreen(world, x, y) {
    const v = world && world.view ? world.view : { scale: 1, ox: 0, oy: 0 };
    return { x: num(x, 0) * v.scale + v.ox, y: num(y, 0) * v.scale + v.oy };
  }

  function screenToWorld(world, x, y) {
    const v = world && world.view ? world.view : { scale: 1, ox: 0, oy: 0 };
    return { x: (num(x, 0) - v.ox) / v.scale, y: (num(y, 0) - v.oy) / v.scale };
  }

  function hitTest(world, x, y) {
    if (!world || !Number.isFinite(x) || !Number.isFinite(y)) return null;
    for (let i = world.cards.length - 1; i >= 0; i--) {
      const c = world.cards[i];
      if (x >= c.x && x <= c.x + c.w && y >= c.y && y <= c.y + c.h) {
        return { type: 'task', taskId: c.taskId, task: c };
      }
    }
    const list = world.order && world.order.length ? world.order : world.agents;
    for (let i = list.length - 1; i >= 0; i--) {
      const a = list[i];
      if (!a) continue;
      if (x >= a.x - 18 && x <= a.x + 18 && y >= a.y - 44 && y <= a.y + 16) {
        return { type: 'agent', agentId: a.id, agent: a };
      }
    }
    const L = world.layout;
    if (!L) return null;
    if (L.board && x >= L.board.x && x <= L.board.x + L.board.w && y >= L.board.y && y <= L.board.y + L.board.h) {
      return { type: 'board' };
    }
    const areas = [
      ['coffee', L.coffee],
      ['provisioning', L.provisioning],
      ['lounge', L.lounge],
      ['window', L.window],
    ];
    for (let i = 0; i < areas.length; i++) {
      const r = areas[i][1];
      if (r && x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h) return { type: 'area', area: areas[i][0] };
    }
    return null;
  }

  // ------------------------------------------------------------------ activity
  function classifyActivity(agent) {
    if (!agent || typeof agent !== 'object') return 'idle';
    const status = normalizeStatus(agent.status);
    if (status === 'running') return 'typing';
    if (status === 'failed') return 'failed';
    if (status === 'provisioning') return 'provisioning';
    const r = seededRandom(str(agent.id || agent.name || 'agent'), 'idle')();
    return r < 0.34 ? 'wander' : r < 0.62 ? 'coffee' : 'idle';
  }

  // -------------------------------------------------------------------- export
  O.sceneModel = {
    WORLD: { w: WORLD_W, h: WORLD_H, wall: WALL_H },
    FLOOR: FLOOR,
    BOARD: BOARD,
    layoutWorld: layoutWorld,
    layoutBoardCards: layoutBoardCards,
    createWorld: createWorld,
    stepWorld: stepWorld,
    PACE: PACE,
    hitTest: hitTest,
    worldToScreen: worldToScreen,
    screenToWorld: screenToWorld,
    updateView: updateView,
    clampBubbleText: clampBubbleText,
    classifyActivity: classifyActivity,
    buildWalkGrid: buildWalkGrid,
    navFor: navFor,
    findPath: findPath,
    routePoints: routePoints,
    isWalkableWorld: isWalkableWorld,
    pointBlocked: pointBlocked,
    releaseStand: releaseStand,
    seededRandom: seededRandom,
    hashString: hashString,
    sanitizeAgents: sanitizeAgents,
    sanitizeTasks: sanitizeTasks,
    num: num,
    clamp: clamp,
  };
})();
