/* ---- src/office-data.js — pure derivation of the office state ---- */
/*
 * dsh-agent-office — browser half.
 *
 * `O.deriveOfficeState({ team, members, office, runningSignature, selectedSessionId, now })`
 * merges the host projections into the "office state" that both the pixel scene
 * and the DOM panels consume:
 *
 *   team    — the stock `agentTeam` wire view (task board; DSH ≥ 0.2.2 no longer
 *             carries a roster in it);
 *   members — the roster: `O.buildRoster(subagentCatalog)` or any
 *             `{ id, name, role, phase }[]`; legacy callers may omit it and let
 *             `team.members` (DSH ≤ 0.2.1) supply the roster;
 *   office  — our `agentOffice` wire view (the Lead-session team chat);
 *   runningSignature — '0'/'1' per agent, in roster order;
 *   selectedSessionId / selectedAgentId — optional initial selection.
 *
 * The function is total (every input may be missing/partial) and pure: it never
 * touches the DOM, never starts timers and never mutates its arguments. The only
 * module-level state is the revision counter, kept so `revision` grows whenever
 * the meaningful content changes (a monotonic hint for the scene) while staying
 * stable across no-op updates.
 */
(function () {
  'use strict';

  const O = (globalThis.__DSH_OFFICE__ = globalThis.__DSH_OFFICE__ || {});

  /** Task statuses understood by the board. */
  const TASK_STATUSES = ['pending', 'in_progress', 'completed'];
  /** Host-side "task no longer exists" statuses: skipped entirely. */
  const REMOVED_STATUSES = ['deleted', 'removed', 'cancelled', 'canceled'];
  /** Member phases from the `agentTeam` wire view. */
  const MEMBER_PHASES = ['provisioning', 'active', 'failed'];
  /** Scene capacity: one lead desk + the 5x3 pod grid (see office-model GRID). */
  const AGENT_CAP = 16;

  const has = (value) => value !== undefined && value !== null;
  const isRecord = (value) => typeof value === 'object' && value !== null && !Array.isArray(value);
  const list = (value) => (Array.isArray(value) ? value : []);
  const asText = (value) => {
    if (typeof value === 'string') return value;
    if (typeof value === 'number' && Number.isFinite(value)) return String(value);
    return '';
  };
  const trimmed = (value) => {
    const text = asText(value).trim();
    return text === '' ? undefined : text;
  };
  const asNumber = (value, fallback) => {
    if (typeof value === 'number') return Number.isFinite(value) ? value : fallback;
    if (typeof value === 'string' && value.trim() !== '') {
      const parsed = Number(value);
      return Number.isFinite(parsed) ? parsed : fallback;
    }
    return fallback;
  };
  const asCount = (value, fallback) => {
    const number = asNumber(value, fallback);
    return number >= 0 ? Math.floor(number) : fallback;
  };
  const truthyFlag = (value) => value === true || value === 1 || value === '1';

  /** Read a model field that the host may carry as a string or as `{ id, name }`. */
  function modelOf(member) {
    const direct = trimmed(member.model) || trimmed(member.modelName);
    if (direct !== undefined) return direct;
    const model = member.model;
    if (isRecord(model)) return trimmed(model.name) || trimmed(model.id) || trimmed(model.model);
    return undefined;
  }

  /** Stable string keys for a list of ids/names, tolerating junk entries. */
  function stringList(value) {
    const result = [];
    for (const entry of list(value)) {
      const text = trimmed(entry);
      if (text !== undefined) result.push(text);
    }
    return result;
  }

  /**
   * Normalize a roster into the internal member shape.
   *
   * Prefers the explicit `members` input (built from `subagentCatalog` by
   * `buildRoster`) and falls back to `team.members` for the legacy `agentTeam`
   * wire view. Lead first, then teammates in source order; ids made unique
   * (DOM keys).
   * @param team - `agentTeam` wire view or undefined.
   * @param supplied - optional roster override (array of raw member records).
   * @returns internal members (with source index for the running signature).
   */
  function normalizeMembers(team, supplied) {
    const raw = Array.isArray(supplied)
      ? supplied
      : isRecord(team) ? list(team.members) : [];
    const usedIds = Object.create(null);
    const members = [];
    for (let index = 0; index < raw.length; index += 1) {
      const entry = raw[index];
      if (!isRecord(entry)) continue;
      const rawId = trimmed(entry.id) || trimmed(entry.name) || `agent-${index}`;
      let id = rawId;
      let duplicate = 1;
      while (usedIds[id] === true) {
        duplicate += 1;
        id = `${rawId}~${duplicate}`;
      }
      usedIds[id] = true;
      const name = trimmed(entry.name) || rawId;
      const role = entry.role === 'lead' ? 'lead' : 'teammate';
      const phase = MEMBER_PHASES.indexOf(trimmed(entry.phase)) === -1
        ? 'active'
        : trimmed(entry.phase);
      members.push({
        sourceIndex: index,
        rawId,
        id,
        name,
        role,
        phase,
        error: trimmed(entry.error),
        model: modelOf(entry),
      });
    }
    const leads = members.filter((member) => member.role === 'lead');
    const teammates = members.filter((member) => member.role !== 'lead');
    // the scene has exactly 16 desks; extra members would overflow the canvas
    return leads.concat(teammates).slice(0, AGENT_CAP);
  }

  /**
   * Build the office roster from the Lead Session's `subagentCatalog` wire view.
   *
   * DSH 0.2.2 moved the Agent Teams roster out of `agentTeam` into the
   * Lead-owned subagent catalog; each entry carries `{ id, name?, label?,
   * mode?, createdAt }`. Continuable entries are the teammates the office
   * visualizes. One-shot research children and external agents are not Team
   * members, so they are skipped; unknown legacy modes stay included.
   * @param catalog - `subagentCatalog` wire view (array) or undefined.
   * @returns raw member records accepted by `normalizeMembers`/`deriveOfficeState`.
   */
  function buildRoster(catalog) {
    const raw = list(catalog);
    const used = Object.create(null);
    const roster = [];
    for (const entry of raw) {
      if (!isRecord(entry)) continue;
      const rawId = trimmed(entry.id) || trimmed(entry.childId);
      if (rawId === undefined || used[rawId] === true) continue;
      const mode = trimmed(entry.mode);
      if (mode === 'one-shot' || mode === 'external') continue;
      used[rawId] = true;
      const name = trimmed(entry.name) || trimmed(entry.label) || rawId;
      roster.push({
        id: rawId,
        name,
        role: 'teammate',
        phase: 'active',
      });
      if (roster.length >= AGENT_CAP) break;
    }
    return roster;
  }

  /**
   * Parse `runningSignature` into a boolean per raw member slot.
   * Accepts the documented digit string ("011" / "0/1" — separators ignored),
   * an array of flags, or an id -> flag record. Unknown input means "not running".
   * @param signature - runningSignature value.
   * @param members - internal members.
   * @returns flags indexed by `sourceIndex`.
   */
  function parseRunningSignature(signature, members) {
    const count = members.length;
    const flags = new Array(count).fill(false);
    const bySource = new Map();
    for (const member of members) bySource.set(member.sourceIndex, member);

    if (Array.isArray(signature)) {
      for (let index = 0; index < count && index < signature.length; index += 1) {
        flags[index] = truthyFlag(signature[index]);
      }
      return flags;
    }
    if (typeof signature === 'string') {
      const digits = signature.replace(/[^01]/g, '');
      for (let index = 0; index < count && index < digits.length; index += 1) {
        const member = bySource.get(index);
        if (member !== undefined) flags[member.sourceIndex] = digits[index] === '1';
      }
      return flags;
    }
    if (isRecord(signature)) {
      const running = signature.running;
      if (Array.isArray(running)) {
        for (let index = 0; index < count && index < running.length; index += 1) {
          const member = bySource.get(index);
          if (member !== undefined) flags[member.sourceIndex] = truthyFlag(running[index]);
        }
        return flags;
      }
      const map = isRecord(running) ? running : signature;
      for (const member of members) {
        const value = has(map[member.rawId]) ? map[member.rawId] : map[member.id];
        flags[member.sourceIndex] = truthyFlag(value);
      }
    }
    return flags;
  }

  /** Effective status of one member: phase wins over the live running flag. */
  function statusOf(member, flags) {
    if (member.phase === 'provisioning') return 'provisioning';
    if (member.phase === 'failed') return 'failed';
    return flags[member.sourceIndex] === true ? 'running' : 'inactive';
  }

  /** Lookup tables mapping ids/names from the task board back to the roster. */
  function buildOwnerIndex(members) {
    const byId = new Map();
    const byName = new Map();
    for (const member of members) {
      if (!byId.has(member.rawId)) byId.set(member.rawId, member);
      if (!byId.has(member.id)) byId.set(member.id, member);
      if (!byName.has(member.name)) byName.set(member.name, member);
    }
    return { byId, byName };
  }

  /**
   * Normalize `team.tasks` (internal shape keeps revision/owner resolution).
   * Deleted tasks are skipped; malformed fields degrade to safe defaults.
   */
  function normalizeTasks(team, ownerIndex) {
    const raw = isRecord(team) ? list(team.tasks) : [];
    const usedIds = Object.create(null);
    const tasks = [];
    for (let index = 0; index < raw.length; index += 1) {
      const entry = raw[index];
      if (!isRecord(entry)) continue;
      if (entry.deleted === true) continue;
      const rawStatus = trimmed(entry.status);
      const statusKey = rawStatus === undefined ? '' : rawStatus.toLowerCase();
      if (REMOVED_STATUSES.indexOf(statusKey) !== -1) continue;
      const status = TASK_STATUSES.indexOf(statusKey) === -1 ? 'pending' : statusKey;

      const rawId = trimmed(entry.id) || `task-${index}`;
      let id = rawId;
      let duplicate = 1;
      while (usedIds[id] === true) {
        duplicate += 1;
        id = `${rawId}~${duplicate}`;
      }
      usedIds[id] = true;

      const subject = trimmed(entry.subject) || trimmed(entry.title) || rawId;
      const description = trimmed(entry.description);
      const blockedBy = stringList(entry.blockedBy);
      const warnings = stringList(entry.writeScopeWarnings);

      const ownerId = trimmed(entry.ownerId) || trimmed(entry.owner);
      let ownerMember = ownerId === undefined ? undefined : ownerIndex.byId.get(ownerId);
      let ownerName = trimmed(entry.ownerName);
      if (ownerMember === undefined && ownerName !== undefined) {
        ownerMember = ownerIndex.byName.get(ownerName);
      }
      if (ownerName === undefined && ownerMember !== undefined) ownerName = ownerMember.name;
      if (ownerName === undefined && ownerId !== undefined) ownerName = ownerId;

      tasks.push({
        index,
        id,
        subject,
        description,
        status,
        ownerName,
        ownerMemberId: ownerMember === undefined ? undefined : ownerMember.id,
        ready: typeof entry.ready === 'boolean' ? entry.ready : blockedBy.length === 0,
        blockedBy,
        warnings,
        revision: asNumber(entry.revision, index),
      });
    }
    return tasks;
  }

  /** Resolve the display name of a chat participant id, if the roster knows it. */
  function makeNameLookup(members) {
    const names = new Map();
    for (const member of members) {
      if (!names.has(member.rawId)) names.set(member.rawId, member.name);
      if (!names.has(member.id)) names.set(member.id, member.name);
    }
    return (id) => {
      if (id === undefined || id === '') return undefined;
      return names.get(id);
    };
  }

  /**
   * Normalize `office.messages` into the chat feed.
   * Adds resolved `fromName`/`toName` and a `direction` relative to the selected
   * agent, sorted chronologically (stable on equal `at`).
   */
  function normalizeChat(office, members, selectedAgent) {
    const raw = Array.isArray(office) ? office : isRecord(office) ? list(office.messages) : [];
    const nameOf = makeNameLookup(members);
    const usedIds = Object.create(null);
    const chat = [];
    for (let index = 0; index < raw.length; index += 1) {
      const entry = raw[index];
      if (!isRecord(entry)) continue;
      const senderId = trimmed(entry.senderId) || trimmed(entry.fromId) || '';
      const targetId = trimmed(entry.targetId) || trimmed(entry.toId) || '';
      const senderName = trimmed(entry.senderName) || trimmed(entry.fromName)
        || nameOf(senderId) || senderId || '?';
      const targetName = trimmed(entry.targetName) || trimmed(entry.toName)
        || nameOf(targetId) || targetId || '';
      const text = asText(entry.text) || asText(entry.body) || asText(entry.message);
      if (senderId === '' && targetId === '' && text === '') continue;
      const at = asNumber(entry.at, asNumber(entry.seq, asNumber(entry.time, index)));

      const rawId = trimmed(entry.id) || `msg-${index}`;
      let id = rawId;
      let duplicate = 1;
      while (usedIds[id] === true) {
        duplicate += 1;
        id = `${rawId}~${duplicate}`;
      }
      usedIds[id] = true;

      let direction = 'none';
      if (selectedAgent !== undefined) {
        const fromSelected = senderId !== ''
          ? senderId === selectedAgent.rawId || senderId === selectedAgent.id
          : senderName === selectedAgent.name;
        const toSelected = targetId !== ''
          ? targetId === selectedAgent.rawId || targetId === selectedAgent.id
          : targetName === selectedAgent.name;
        if (fromSelected && !toSelected) direction = 'out';
        else if (toSelected && !fromSelected) direction = 'in';
      }

      chat.push({
        index,
        id,
        senderId,
        senderName,
        targetId,
        fromName: senderName,
        toName: targetName,
        text,
        at,
        direction,
      });
    }
    chat.sort((left, right) => left.at - right.at || left.index - right.index);
    return chat;
  }

  /** Does this chat row travel from the agent? (id first, name as fallback) */
  function isOutgoing(row, member) {
    if (row.senderId !== '') {
      return row.senderId === member.rawId || row.senderId === member.id;
    }
    return row.fromName !== '' && row.fromName === member.name;
  }

  /** Does this chat row travel to the agent? (id first, name as fallback) */
  function isIncoming(row, member) {
    if (row.targetId !== '') {
      return row.targetId === member.rawId || row.targetId === member.id;
    }
    return row.toName !== '' && row.toName === member.name;
  }

  /** Pick the most recently touched task among candidates. */
  function latestTask(candidates) {
    let best;
    for (const task of candidates) {
      if (best === undefined) {
        best = task;
        continue;
      }
      if (task.revision > best.revision
        || (task.revision === best.revision && task.index > best.index)) {
        best = task;
      }
    }
    return best;
  }

  /** Per-agent aggregation: task, completed count, last message, unread. */
  function deriveAgent(member, tasks, chat, flags) {
    const owned = tasks.filter((task) => task.ownerMemberId === member.id);
    const completedTasks = owned.filter((task) => task.status === 'completed');
    const inProgress = owned.filter((task) => task.status === 'in_progress');
    const current = latestTask(inProgress) || latestTask(completedTasks);

    let lastMessage = null;
    let lastOutgoingIndex = -1;
    let unread = 0;
    for (let index = 0; index < chat.length; index += 1) {
      const row = chat[index];
      const outgoing = isOutgoing(row, member);
      const incoming = isIncoming(row, member);
      if (outgoing) {
        lastOutgoingIndex = index;
        lastMessage = {
          text: row.text,
          fromName: row.fromName,
          toName: row.toName,
          direction: 'out',
          at: row.at,
        };
      } else if (incoming) {
        lastMessage = {
          text: row.text,
          fromName: row.fromName,
          toName: row.toName,
          direction: 'in',
          at: row.at,
        };
      }
    }
    for (let index = lastOutgoingIndex + 1; index < chat.length; index += 1) {
      const row = chat[index];
      if (isIncoming(row, member) && !isOutgoing(row, member)) unread += 1;
    }

    const agent = {
      id: member.id,
      name: member.name,
      role: member.role,
      status: statusOf(member, flags),
      task: current === undefined
        ? null
        : { id: current.id, subject: current.subject, status: current.status },
      completed: completedTasks.length,
      lastMessage,
      unread,
    };
    if (member.error !== undefined) agent.error = member.error;
    if (member.model !== undefined) agent.model = member.model;
    return agent;
  }

  /** Public task shape (no internal bookkeeping fields). */
  function publicTask(task) {
    const output = {
      id: task.id,
      subject: task.subject,
      status: task.status,
      ready: task.ready,
      blockedBy: task.blockedBy.slice(),
      warnings: task.warnings.slice(),
    };
    if (task.description !== undefined) output.description = task.description;
    if (task.ownerName !== undefined) output.ownerName = task.ownerName;
    return output;
  }

  /** Public chat shape (adds names/direction, keeps the wire fields intact). */
  function publicMessage(row) {
    return {
      id: row.id,
      senderId: row.senderId,
      senderName: row.senderName,
      targetId: row.targetId,
      text: row.text,
      at: row.at,
      fromName: row.fromName,
      toName: row.toName,
      direction: row.direction,
    };
  }

  /** Monotonic revision counter; bumped only when the meaningful content changes. */
  let lastSignature = null;
  let revisionCounter = 0;

  /** Content signature that deliberately excludes `now` (which ticks every call). */
  function contentSignature(agents, tasks, chat, selectedAgentId, failure, dropped) {
    const agentPart = agents.map((agent) => [
      agent.id,
      agent.status,
      agent.task === null ? '-' : `${agent.task.id}/${agent.task.status}`,
      agent.completed,
      agent.unread,
      agent.lastMessage === null ? '-' : agent.lastMessage.at,
    ].join(':')).join('|');
    const taskPart = tasks.map((task) => [
      task.id,
      task.status,
      task.ready ? '1' : '0',
      task.ownerName === undefined ? '' : task.ownerName,
      task.blockedBy.join(','),
      task.warnings.length,
    ].join(':')).join('|');
    const chatPart = chat.map((row) => [
      row.id,
      row.senderId,
      row.targetId,
      row.at,
      row.text.length,
      row.direction,
    ].join(':')).join('|');
    return [
      agentPart,
      taskPart,
      chatPart,
      selectedAgentId === undefined ? '' : selectedAgentId,
      failure === undefined ? '' : failure,
      String(dropped),
    ].join('§');
  }

  /**
   * Derive the normalized office state.
   * @param input - `{ team, members, office, runningSignature,
   *   selectedSessionId, selectedAgentId, now }`; every field is optional.
   * @returns OfficeState — always a fresh, fully populated object.
   */
  function deriveOfficeState(input) {
    const params = isRecord(input) ? input : {};
    const team = isRecord(params.team) ? params.team : undefined;
    const office = isRecord(params.office) ? params.office : (Array.isArray(params.office) ? params.office : undefined);

    const members = normalizeMembers(team, params.members);
    const flags = parseRunningSignature(params.runningSignature, members);
    const ownerIndex = buildOwnerIndex(members);
    const tasksInternal = normalizeTasks(team, ownerIndex);

    const wantedSelection = trimmed(params.selectedAgentId) || trimmed(params.selectedSessionId);
    const selectedAgent = wantedSelection === undefined
      ? undefined
      : members.find((member) => member.id === wantedSelection || member.rawId === wantedSelection);

    const chat = normalizeChat(office, members, selectedAgent);
    const agents = members.map((member) => deriveAgent(member, tasksInternal, chat, flags));
    const tasks = tasksInternal.map(publicTask);
    const chatView = chat.map(publicMessage);

    const failure = trimmed(team === undefined ? undefined : team.failure)
      || trimmed(office === undefined || Array.isArray(office) ? undefined : office.failure);
    const dropped = asCount(office === undefined || Array.isArray(office) ? undefined : office.dropped, 0);
    const now = asNumber(params.now, Date.now());

    const chosenId = selectedAgent === undefined ? undefined : selectedAgent.id;
    const revision = (() => {
      const signature = contentSignature(agents, tasks, chatView, chosenId, failure, dropped);
      if (signature !== lastSignature) {
        lastSignature = signature;
        revisionCounter += 1;
      }
      return revisionCounter;
    })();

    const state = {
      agents,
      tasks,
      chat: chatView,
      revision,
      now,
    };
    if (chosenId !== undefined) state.selectedAgentId = chosenId;
    if (failure !== undefined) state.failure = failure;
    if (dropped > 0) state.dropped = dropped;
    return state;
  }

  O.buildRoster = buildRoster;
  O.deriveOfficeState = deriveOfficeState;
})();
