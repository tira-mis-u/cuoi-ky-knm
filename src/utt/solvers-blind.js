import { getColumnHint, buildStepExplain, fmtPathSum } from './explanations.js';

const MAX_STEPS = 500;

function buildAdj(spec) {
  const adj = new Map();
  const push = (u, v) => {
    if (!u || !v || u === v) return;
    let list = adj.get(u);
    if (!list) adj.set(u, (list = []));
    if (!list.includes(v)) list.push(v);
  };
  for (const e of spec?.edges || []) {
    push(e.from, e.to);
    if (!spec?.directed) push(e.to, e.from);
  }
  return adj;
}

function computeTotalCost(spec, pathIds) {
  if (!spec?.hasEdgeWeights || !pathIds?.length) return null;
  if (pathIds.length === 1) return 0;
  let sum = 0;
  for (let i = 0; i < pathIds.length - 1; i++) {
    const u = pathIds[i], v = pathIds[i + 1], weights = [];
    for (const e of spec.edges || []) {
      if (((e.from === u && e.to === v) || (!spec.directed && e.from === v && e.to === u))
          && e.weight != null && Number.isFinite(Number(e.weight))) weights.push(Number(e.weight));
    }
    if (!weights.length) return null;
    sum += Math.min(...weights);
  }
  return sum;
}

const fmtList = (arr) => (arr.length ? arr.map((x) => (typeof x === 'string' ? x : x.node)).join(', ') : '∅');
const makeCols = (defs, alg) => defs.map(([key, label]) => ({ key, label, hint: getColumnHint(key, alg) }));

function record(rows, steps, cells, opts) {
  const rowIdx = rows.length;
  rows.push({ stepIdx: rowIdx, cells, isGoal: !!opts.isGoal, isPruned: !!opts.isPruned });
  steps.push({
    rowIdx, activeNode: opts.activeNode ?? null, activeLabel: opts.activeNode ?? null,
    activeEdge: opts.activeEdge ?? null, openIds: (opts.open || []).map((x) => x.node),
    closedIds: [...(opts.closed || [])], prunedIds: [...(opts.pruned || [])], prunedEdges: [],
    pathIds: [...(opts.path || [])], explain: opts.explain,
  });
}

function finalizeResult(spec, columns, rows, steps, visitOrder, solutionPath, found, extra = {}) {
  const path = found ? solutionPath : [];
  return {
    columns, rows, steps,
    summary: {
      visitOrder, solutionPath: path,
      totalCost: found ? computeTotalCost(spec, path) : null,
      pathCostExpr: fmtPathSum(spec, path),
      aliasNotes: [], admissibilityNote: null, found,
    },
    ...extra,
  };
}

function initBlind(spec, columns, initCells, extra = {}) {
  const start = spec?.start;
  if (!start) return { done: finalizeResult(spec, columns, [], [], [], [], false, extra) };
  const goals = spec.goals || [];
  const goalSet = new Set(goals);
  const open = [{ node: start, parent: null, depth: 0, path: [start] }];
  const rows = [], steps = [];
  if (goalSet.has(start)) {
    const explain = buildStepExplain('E02', { label: start, goalsText: goals.join(', '), openText: start });
    record(rows, steps, initCells, { isGoal: true, activeNode: start, open, path: [start], explain });
    return { done: finalizeResult(spec, columns, rows, steps, [start], [start], true, extra) };
  }
  record(rows, steps, initCells, {
    activeNode: start, open, path: [start], explain: buildStepExplain('E01', { label: start, openText: start }),
  });
  return { start, goalSet, open, rows, steps };
}

function solveBfs(spec, adj) {
  const columns = makeCols([['p', 'p'], ['ke_p', 'Kề(p)'], ['open', 'OPEN'], ['closed', 'CLOSED']], 'bfs');
  const ctx = initBlind(spec, columns, { p: '—', ke_p: '—', open: spec?.start || '∅', closed: '∅' });
  if (ctx.done) return ctx.done;

  const { goalSet, open, rows, steps } = ctx;
  const openSet = new Set([ctx.start]);
  const closed = [], closedSet = new Set(), visitOrder = [];
  let found = false, solutionPath = [];

  while (open.length > 0 && steps.length < MAX_STEPS) {
    const u = open.shift();
    openSet.delete(u.node);
    visitOrder.push(u.node);
    closed.push(u.node);
    closedSet.add(u.node);
    const activeEdge = u.parent ? { from: u.parent, to: u.node } : null;

    if (goalSet.has(u.node)) {
      const explain = buildStepExplain('E03', { label: u.node, adjText: 'Đích (dừng)' });
      record(rows, steps, { p: u.node, ke_p: 'Đích', open: fmtList(open), closed: fmtList(closed) }, { isGoal: true, activeNode: u.node, activeEdge, open, closed, path: u.path, explain });
      found = true; solutionPath = u.path; break;
    }

    const added = [];
    for (const v of adj.get(u.node) || []) {
      if (closedSet.has(v) || openSet.has(v)) continue;
      open.push({ node: v, parent: u.node, path: [...u.path, v] });
      openSet.add(v);
      added.push(v);
    }
    const keText = added.length ? added.join(', ') : '∅';
    const explain = buildStepExplain(added.length ? 'E03' : 'E13', { label: u.node, adjText: keText, listName: 'OPEN' });
    record(rows, steps, { p: u.node, ke_p: keText, open: fmtList(open), closed: fmtList(closed) }, { activeNode: u.node, activeEdge, open, closed, path: u.path, explain });
  }

  if (!found && open.length === 0 && steps.length < MAX_STEPS) {
    record(rows, steps, { p: '—', ke_p: '—', open: '∅', closed: fmtList(closed) }, { open, closed, explain: buildStepExplain('E14', { listName: 'OPEN', found: false }) });
  }
  return finalizeResult(spec, columns, rows, steps, visitOrder, solutionPath, found);
}

function solveDfs(spec, adj) {
  const columns = makeCols([['u', 'u'], ['ke_u', 'Kề(u)'], ['open', 'OPEN'], ['closed', 'CLOSED']], 'dfs');
  const ctx = initBlind(spec, columns, { u: '—', ke_u: '—', open: spec?.start || '∅', closed: '∅' });
  if (ctx.done) return ctx.done;

  let { open } = ctx;
  const { goalSet, rows, steps } = ctx;
  const checkOnPush = spec?.options?.dfsCheckMode === 'push';
  const closed = [], closedSet = new Set(), visitOrder = [];
  let found = false, solutionPath = [];

  while (open.length > 0 && steps.length < MAX_STEPS) {
    const u = open.shift();
    const activeEdge = u.parent ? { from: u.parent, to: u.node } : null;

    // Slide 30 (pop mode): skip stale duplicate already in CLOSED without polluting TTD
    if (closedSet.has(u.node)) {
      record(rows, steps, { u: u.node, ke_u: '∅ (đã xét)', open: fmtList(open), closed: fmtList(closed) }, { activeNode: u.node, activeEdge, open, closed, path: u.path, explain: buildStepExplain('E13', { label: u.node, listName: 'OPEN' }) });
      continue;
    }

    visitOrder.push(u.node);
    closed.push(u.node);
    closedSet.add(u.node);

    if (goalSet.has(u.node)) {
      const explain = buildStepExplain('E04', { label: u.node, adjText: 'Đích (dừng)' });
      record(rows, steps, { u: u.node, ke_u: 'Đích', open: fmtList(open), closed: fmtList(closed) }, { isGoal: true, activeNode: u.node, activeEdge, open, closed, path: u.path, explain });
      found = true; solutionPath = u.path; break;
    }

    const openIds = checkOnPush ? new Set(open.map((x) => x.node)) : null;
    const added = [];
    for (const v of adj.get(u.node) || []) {
      if (closedSet.has(v) || u.path.includes(v) || (checkOnPush && openIds.has(v))) continue;
      added.push({ node: v, parent: u.node, path: [...u.path, v] });
    }
    if (added.length) open = [...added, ...open];
    const keText = added.length ? added.map((x) => x.node).join(', ') : '∅';
    const explain = buildStepExplain(added.length ? 'E04' : 'E13', { label: u.node, adjText: keText, listName: 'OPEN' });
    record(rows, steps, { u: u.node, ke_u: keText, open: fmtList(open), closed: fmtList(closed) }, { activeNode: u.node, activeEdge, open, closed, path: u.path, explain });
  }

  if (!found && open.length === 0 && steps.length < MAX_STEPS) {
    record(rows, steps, { u: '—', ke_u: '—', open: '∅', closed: fmtList(closed) }, { open, closed, explain: buildStepExplain('E14', { listName: 'OPEN', found: false }) });
  }
  return finalizeResult(spec, columns, rows, steps, visitOrder, solutionPath, found);
}

function solveDls(spec, adj, maxSteps = MAX_STEPS) {
  const columns = makeCols([['u', 'u'], ['muc', 'Mức'], ['ke_u', 'Kề(u)'], ['open', 'OPEN']], 'dls');
  const ctx = initBlind(spec, columns, { u: '—', muc: '—', ke_u: '—', open: spec?.start || '∅' }, { cutoffOccurred: false });
  if (ctx.done) return ctx.done;

  let { open } = ctx;
  const { goalSet, rows, steps } = ctx;
  const rawLimit = spec?.options?.depthLimit ?? 1;
  const limit = Number.isFinite(Number(rawLimit)) ? Math.max(0, Math.trunc(Number(rawLimit))) : 1;
  const closed = [], closedSet = new Set(), pruned = [], visitOrder = [];
  let found = false, cutoffOccurred = false, solutionPath = [];

  while (open.length > 0 && steps.length < maxSteps) {
    const u = open.shift();
    visitOrder.push(u.node);
    if (!closedSet.has(u.node)) { closed.push(u.node); closedSet.add(u.node); }
    const activeEdge = u.parent ? { from: u.parent, to: u.node } : null;

    if (goalSet.has(u.node)) {
      const explain = buildStepExplain('E04', { label: u.node, adjText: 'Đích (dừng)' });
      record(rows, steps, { u: u.node, muc: String(u.depth), ke_u: 'Đích', open: fmtList(open) }, { isGoal: true, activeNode: u.node, activeEdge, open, closed, pruned, path: u.path, explain });
      found = true; solutionPath = u.path; break;
    }

    if (u.depth >= limit) {
      cutoffOccurred = true;
      if (!pruned.includes(u.node)) pruned.push(u.node);
      const explain = buildStepExplain('E05', { label: u.node, depth: u.depth, limit });
      record(rows, steps, { u: u.node, muc: String(u.depth), ke_u: `Cắt (mức ${limit})`, open: fmtList(open) }, { isPruned: true, activeNode: u.node, activeEdge, open, closed, pruned, path: u.path, explain });
      continue;
    }

    const added = [];
    for (const v of adj.get(u.node) || []) {
      if (!u.path.includes(v)) added.push({ node: v, parent: u.node, depth: u.depth + 1, path: [...u.path, v] });
    }
    if (added.length) open = [...added, ...open];
    const keText = added.length ? added.map((x) => x.node).join(', ') : '∅';
    const explain = buildStepExplain(added.length ? 'E04' : 'E13', { label: u.node, adjText: keText, listName: 'OPEN' });
    record(rows, steps, { u: u.node, muc: String(u.depth), ke_u: keText, open: fmtList(open) }, { activeNode: u.node, activeEdge, open, closed, pruned, path: u.path, explain });
  }

  if (!found && open.length === 0 && steps.length < maxSteps) {
    record(rows, steps, { u: '—', muc: '—', ke_u: '—', open: '∅' }, { open, closed, pruned, explain: buildStepExplain('E14', { listName: 'OPEN', found: false }) });
  }
  return finalizeResult(spec, columns, rows, steps, visitOrder, solutionPath, found, { cutoffOccurred });
}

function solveIds(spec, adj) {
  const columns = makeCols([['limit', 'Giới hạn (ℓ)'], ['ttd', 'Thứ tự duyệt']], 'ids');
  const start = spec?.start;
  if (!start) return finalizeResult(spec, columns, [], [], [], [], false);

  const rows = [], steps = [];
  let found = false, lastRes = null;

  for (let limit = 0; steps.length < MAX_STEPS; limit++) {
    const res = solveDls({ ...spec, options: { ...spec.options, depthLimit: limit } }, adj, MAX_STEPS - steps.length);
    const rowIdx = rows.length;
    rows.push({
      stepIdx: steps.length,
      cells: { limit: String(limit), ttd: res.summary.visitOrder.join(', ') || '∅' },
      isGoal: res.summary.found,
      isPruned: !res.summary.found && res.cutoffOccurred,
      detailTable: { columns: res.columns, rows: res.rows, limit },
    });
    res.steps.forEach((s, idx) => {
      steps.push({ ...s, rowIdx, explain: limit > 0 && idx === 0 ? buildStepExplain('E06', { label: start, limit }) : s.explain });
    });
    lastRes = res;
    if (res.summary.found) { found = true; break; }
    if (!res.cutoffOccurred) break;
  }

  return finalizeResult(spec, columns, rows, steps, lastRes?.summary.visitOrder || [], found ? lastRes.summary.solutionPath : [], found);
}

export function solveBlind(spec) {
  const adj = buildAdj(spec);
  switch (spec?.algorithm) {
    case 'bfs': return solveBfs(spec, adj);
    case 'dfs': return solveDfs(spec, adj);
    case 'dls': return solveDls(spec, adj);
    case 'ids': return solveIds(spec, adj);
    default: throw new Error(`Thuật toán tìm kiếm mù không hợp lệ: ${spec?.algorithm}`);
  }
}
