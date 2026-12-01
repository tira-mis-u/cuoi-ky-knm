import { fmtNum, fmtCostExpr, fmtPathSum, buildStepExplain, getColumnHint } from './explanations.js';

const MAX_STEPS = 500;

function buildGraph(spec) {
  const hMap = new Map(), adj = new Map();
  for (const node of spec?.nodes || []) {
    const hVal = node.h != null && Number.isFinite(Number(node.h)) ? Number(node.h) : 0;
    hMap.set(node.id, spec?.hasHeuristic ? hVal : 0);
    adj.set(node.id, []);
  }
  for (const e of spec?.edges || []) {
    const w = spec?.hasEdgeWeights && e.weight != null && Number.isFinite(Number(e.weight)) ? Number(e.weight) : 1;
    if (!adj.has(e.from)) adj.set(e.from, []);
    adj.get(e.from).push({ to: e.to, w });
    if (!spec?.directed && e.from !== e.to) {
      if (!adj.has(e.to)) adj.set(e.to, []);
      adj.get(e.to).push({ to: e.from, w });
    }
  }
  return {
    start: spec?.start,
    goals: new Set(spec?.goals || []),
    order: spec?.options?.heuristicOrder === 'max' ? 'max' : 'min',
    adj,
    hOf: (id) => hMap.get(id) ?? 0,
  };
}

const makeCols = (defs, algo) => defs.map(([key, label]) => ({ key, label, hint: getColumnHint(key, algo) }));
const cmpH = (order) => (a, b) => (order === 'max' ? b.h - a.h : a.h - b.h);
const fmtHList = (items) => (items.length ? items.map((x) => `${x.id}(${fmtNum(x.h)})`).join(', ') : '∅');
const edgeOf = (path) => (path.length >= 2 ? { from: path[path.length - 2], to: path[path.length - 1] } : null);

function recordStep(rows, steps, cells, opts) {
  const idx = rows.length;
  const isGoal = Boolean(opts.isGoal), isPruned = Boolean(opts.isPruned);
  rows.push({ stepIdx: idx, cells, isGoal, isPruned });
  steps.push({
    rowIdx: idx, stepIndex: idx, cells, isGoal, isPruned,
    activeNode: opts.activeNode ?? null, activeLabel: opts.activeLabel ?? opts.activeNode ?? null,
    activeEdge: opts.activeEdge ?? null, openIds: opts.openIds ?? [], closedIds: opts.closedIds ?? [],
    prunedIds: opts.prunedIds ?? [], prunedEdges: opts.prunedEdges ?? [], pathIds: opts.pathIds ?? [],
    explain: opts.explain,
  });
}

function finalize(algorithm, spec, columns, rows, steps, { found, solutionPath, visitOrder, cost, truncated, admissibilityNote, aliasNotes }) {
  const path = found ? solutionPath : [];
  const totalCost = !found ? null : (spec?.hasEdgeWeights ? cost : Math.max(0, path.length - 1));
  return {
    algorithm, columns, rows, steps,
    summary: {
      found, solutionPath: path, pathIds: path, cost: totalCost, totalCost,
      pathCostExpr: found ? fmtPathSum(spec, path) : '—', visitOrder,
      stepCount: steps.length, truncated: Boolean(truncated),
      admissibilityNote: admissibilityNote || null, aliasNotes: aliasNotes || [],
    },
  };
}

function expandWeighted(u, g, rawEntries, seqRef) {
  const children = [];
  for (const edge of g.adj.get(u.id) || []) {
    if (u.path.includes(edge.to)) continue;
    const ng = u.g + edge.w, hv = g.hOf(edge.to);
    const child = { id: edge.to, path: [...u.path, edge.to], g: ng, h: hv, f: ng + hv, w: edge.w, seq: seqRef.v++ };
    children.push(child);
    rawEntries.push(child);
  }
  return children;
}

function solveGreedyList(spec, g, mode) {
  const isHill = mode === 'hill-climbing', listName = isHill ? 'L' : 'OPEN';
  const l1Title = g.order === 'max' ? 'L1 (Kề xếp giảm h)' : 'L1 (Kề xếp tăng h)';
  const columns = makeCols(
    isHill
      ? [['lay_u', 'Lấy u'], ['l1', l1Title], ['l_list', 'L (sau khi ghép đầu)']]
      : [['s_col', 'S'], ['p_adj', 'P'], ['open', 'OPEN'], ['closed', 'Closed']],
    mode
  );
  const rows = [], steps = [], visitOrder = [], s = g.start, hs = g.hOf(s);
  let frontier = [{ id: s, h: hs, path: [s] }];
  const frontierSet = new Set([s]), closed = [], closedSet = new Set(), sortByH = cmpH(g.order);
  const rowCells = (uCol, adjCol, listStr) => (isHill
    ? { lay_u: uCol, l1: adjCol, l_list: listStr }
    : { s_col: uCol, p_adj: adjCol, open: listStr, closed: closed.length ? closed.join(', ') : '∅' });

  if (g.goals.has(s)) {
    recordStep(rows, steps, rowCells('—', '—', `${s}(${fmtNum(hs)})`), {
      isGoal: true, activeNode: s, openIds: [s], pathIds: [s],
      explain: buildStepExplain('E02', { label: s, listName, openText: `${s}(${fmtNum(hs)})`, goalsText: [...g.goals].join(', ') }),
    });
    return finalize(mode, spec, columns, rows, steps, { found: true, solutionPath: [s], visitOrder: [s] });
  }

  recordStep(rows, steps, rowCells('—', '—', `${s}(${fmtNum(hs)})`), {
    activeNode: s, openIds: [s], pathIds: [s],
    explain: buildStepExplain('E01', { label: s, listName, openText: `${s}(${fmtNum(hs)})` }),
  });

  let foundPath = null, truncated = false;
  while (frontier.length) {
    if (steps.length >= MAX_STEPS) { truncated = true; break; }
    const u = frontier.shift();
    frontierSet.delete(u.id); closed.push(u.id); closedSet.add(u.id); visitOrder.push(u.id);

    if (g.goals.has(u.id)) {
      foundPath = u.path;
      const explain = buildStepExplain(isHill ? 'E08' : 'E07', { label: u.id, h: u.h, heuristicOrder: g.order, adjText: 'Đích', l1Text: 'Đích' });
      explain.updateAndCalc = `Đã rút trúng đích ${u.id} — dừng tìm kiếm và truy vết ngược nghiệm ${u.path.join(' → ')}.`;
      recordStep(rows, steps, rowCells(u.id, 'Đích', fmtHList(frontier)), {
        isGoal: true, activeNode: u.id, activeEdge: edgeOf(u.path),
        openIds: frontier.map((x) => x.id), closedIds: [...closedSet], pathIds: u.path, explain,
      });
      break;
    }

    const added = [];
    for (const edge of g.adj.get(u.id) || []) {
      if (closedSet.has(edge.to) || frontierSet.has(edge.to)) continue;
      frontierSet.add(edge.to);
      added.push({ id: edge.to, h: g.hOf(edge.to), path: [...u.path, edge.to] });
    }
    if (isHill) { added.sort(sortByH); frontier = [...added, ...frontier]; }
    else { frontier.push(...added); frontier.sort(sortByH); }

    const scenario = !frontier.length ? 'E14' : (!added.length ? 'E13' : (isHill ? 'E08' : 'E07'));
    recordStep(rows, steps, rowCells(u.id, fmtHList(added), fmtHList(frontier)), {
      activeNode: u.id, activeEdge: edgeOf(u.path), openIds: frontier.map((x) => x.id), closedIds: [...closedSet], pathIds: u.path,
      explain: buildStepExplain(scenario, { label: u.id, h: u.h, heuristicOrder: g.order, listName, adjText: fmtHList(added), l1Text: fmtHList(added), found: false }),
    });
  }
  return finalize(mode, spec, columns, rows, steps, { found: Boolean(foundPath), solutionPath: foundPath || [], visitOrder, truncated });
}

function solveBeam(spec, g) {
  const k = Math.max(1, Number(spec?.options?.beamK ?? 2) || 2);
  const columns = makeCols([['muc', 'Mức'], ['candidates', 'Ứng viên theo h'], ['kept', 'Giữ lại']], 'beam');
  const rows = [], steps = [], s = g.start, hs = g.hOf(s), sortByH = cmpH(g.order);
  let beam = [{ id: s, h: hs, path: [s] }];
  const visitOrder = [s], closedSet = new Set(), droppedHistory = [];

  if (g.goals.has(s)) {
    recordStep(rows, steps, { muc: '0', candidates: `${s}(${fmtNum(hs)})`, kept: `${s} → gặp đích` }, {
      isGoal: true, activeNode: s, openIds: [s], pathIds: [s],
      explain: buildStepExplain('E02', { label: s, listName: 'Giữ lại', openText: s, goalsText: [...g.goals].join(', ') }),
    });
    return finalize('beam', spec, columns, rows, steps, { found: true, solutionPath: [s], visitOrder });
  }

  recordStep(rows, steps, { muc: '0', candidates: `${s}(${fmtNum(hs)})`, kept: s }, {
    activeNode: s, openIds: [s], pathIds: [s],
    explain: buildStepExplain('E01', { label: s, listName: 'Giữ lại', openText: `${s}(${fmtNum(hs)})` }),
  });

  let foundItem = null, truncated = false, depth = 0;
  while (beam.length) {
    if (steps.length >= MAX_STEPS) { truncated = true; break; }
    depth += 1;
    const seenLevel = new Set(), candidates = [];
    for (const parent of beam) {
      closedSet.add(parent.id);
      for (const edge of g.adj.get(parent.id) || []) {
        if (parent.path.includes(edge.to) || seenLevel.has(edge.to)) continue;
        seenLevel.add(edge.to);
        candidates.push({ id: edge.to, h: g.hOf(edge.to), path: [...parent.path, edge.to] });
      }
    }
    candidates.sort(sortByH);
    const kept = candidates.slice(0, k), dropped = candidates.slice(k);
    for (const d of dropped) droppedHistory.push(d.id);
    for (const item of kept) if (!visitOrder.includes(item.id)) visitOrder.push(item.id);

    foundItem = kept.find((x) => g.goals.has(x.id)) || null;
    const keptText = kept.length ? kept.map((x) => x.id).join(', ') : '∅';
    const focus = foundItem || kept[0] || null;
    const explain = !candidates.length
      ? buildStepExplain('E14', { listName: 'Ứng viên', found: false })
      : buildStepExplain('E09', { k, depth, keptText: foundItem ? `${keptText} → gặp đích` : keptText, droppedText: dropped.length ? fmtHList(dropped) : '' });
    if (foundItem) {
      explain.updateAndCalc = `Giữ lại top ${k}: [${keptText}] chứa đích ${foundItem.id} — dừng ở mức ${depth}, nghiệm ${foundItem.path.join(' → ')}.`;
    }
    recordStep(rows, steps, { muc: String(depth), candidates: fmtHList(candidates), kept: foundItem ? `${keptText} → gặp đích` : keptText }, {
      isGoal: Boolean(foundItem), activeNode: focus?.id ?? null, activeEdge: focus ? edgeOf(focus.path) : null,
      openIds: kept.map((x) => x.id), closedIds: [...closedSet], prunedIds: [...new Set(droppedHistory)],
      pathIds: focus?.path ?? [], explain,
    });
    if (foundItem || !kept.length) break;
    beam = kept;
  }

  const winSet = new Set(foundItem ? foundItem.path : []);
  for (const st of steps) {
    const keepSet = new Set(st.openIds);
    st.prunedIds = st.prunedIds.filter((id) => !winSet.has(id) && !keepSet.has(id));
  }
  return finalize('beam', spec, columns, rows, steps, { found: Boolean(foundItem), solutionPath: foundItem ? foundItem.path : [], visitOrder, truncated });
}

function solveAstar(spec, g, helpers) {
  const showClosed = Boolean(spec?.options?.showClosedCol), tieMode = spec?.options?.astarTieBreak === 'h' ? 'h' : 'fifo';
  const colDefs = [['u', 'u'], ['ke_u', 'Kề u'], ['g', 'g(v) = g(u) + k(u,v)'], ['f', 'f(v) = g(v) + h(v)'], ['l_list', 'L']];
  if (showClosed) colDefs.push(['closed', 'CLOSED']);
  const columns = makeCols(colDefs, 'astar');

  const s = g.start, hs = g.hOf(s), seqRef = { v: 0 };
  const startItem = { id: s, path: [s], g: 0, h: hs, f: hs, seq: seqRef.v++ };
  const rawEntries = [startItem], L = [startItem], rawSteps = [], closedSet = new Set(), closedList = [];
  let foundItem = null, truncated = false;

  const cmpAstar = (a, b) => {
    if (Math.abs(a.f - b.f) > 1e-9) return a.f - b.f;
    if (tieMode === 'h' && Math.abs(a.h - b.h) > 1e-9) return a.h - b.h;
    return a.seq - b.seq;
  };

  if (g.goals.has(s)) {
    rawSteps.push({ kind: 'start-goal', u: startItem, openSnap: [startItem], closedSnap: [], closedNames: [] });
    foundItem = startItem;
  } else {
    rawSteps.push({ kind: 'init', u: startItem, openSnap: [startItem], closedSnap: [], closedNames: [] });
    while (L.length) {
      if (rawSteps.length >= MAX_STEPS) { truncated = true; break; }
      const u = L.shift();
      closedSet.add(u.id); closedList.push(u);
      if (g.goals.has(u.id)) {
        foundItem = u;
        rawSteps.push({ kind: 'goal', u, openSnap: [...L], closedSnap: [...closedSet], closedNames: [...closedList] });
        break;
      }
      const children = expandWeighted(u, g, rawEntries, seqRef);
      L.push(...children); L.sort(cmpAstar);
      rawSteps.push({ kind: 'expand', u, children, openSnap: [...L], closedSnap: [...closedSet], closedNames: [...closedList] });
    }
  }

  const { labelMap, aliasNotes } = helpers.assignSubscripts(rawEntries);
  const lbl = (item) => labelMap.get(item.path.join('\0')) ?? item.id;
  const fmtF = (items) => (items.length ? items.map((x) => `${lbl(x)}(${fmtNum(x.f)})`).join(', ') : '∅');
  const rows = [], steps = [], visitOrder = [];

  rawSteps.forEach((rs, idx) => {
    const u = rs.u, ul = lbl(u);
    if (idx > 0) visitOrder.push(ul);
    let cells, explain;
    if (rs.kind === 'init' || rs.kind === 'start-goal') {
      cells = { u: '—', ke_u: '—', g: fmtCostExpr('g0', ul, null, null, 0), f: fmtCostExpr('f', ul, 0, u.h, u.f), l_list: rs.kind === 'start-goal' ? 'Dừng' : fmtF(rs.openSnap) };
      explain = rs.kind === 'start-goal'
        ? buildStepExplain('E02', { label: ul, listName: 'L', openText: `${ul}(${fmtNum(u.f)})`, goalsText: [...g.goals].join(', ') })
        : buildStepExplain('E01', { label: ul, listName: 'L', openText: `${ul}(${fmtNum(u.f)})`, h: u.h, f: u.f });
    } else if (rs.kind === 'goal') {
      cells = { u: ul, ke_u: 'Đích', g: fmtCostExpr('g0', ul, null, null, u.g), f: fmtCostExpr('f', ul, u.g, u.h, u.f), l_list: 'Dừng' };
      explain = buildStepExplain('E10', { label: ul, g: u.g, h: u.h, f: u.f });
      explain.title = `A* rút được đỉnh đích ${ul} ở đầu L`;
      explain.updateAndCalc = `Đích ${ul} đứng đầu L với f(${ul}) = ${fmtNum(u.f)} — dừng và kết luận nghiệm tối ưu ${u.path.join(' → ')} (chi phí ${fmtNum(u.g)}).`;
    } else {
      const ch = rs.children;
      cells = {
        u: ul, ke_u: ch.length ? ch.map(lbl).join(', ') : '∅',
        g: ch.length ? ch.map((c) => fmtCostExpr('g', lbl(c), u.g, c.w, c.g)).join('\n') : '—',
        f: ch.length ? ch.map((c) => fmtCostExpr('f', lbl(c), c.g, c.h, c.f)).join('\n') : '—',
        l_list: fmtF(rs.openSnap),
      };
      const scenario = !rs.openSnap.length ? 'E14' : (!ch.length ? 'E13' : 'E10');
      explain = buildStepExplain(scenario, {
        label: ul, g: u.g, h: u.h, f: u.f, listName: 'L', found: false,
        adjCalcText: ch.length ? ch.map((c) => `${fmtCostExpr('g', lbl(c), u.g, c.w, c.g)}; ${fmtCostExpr('f', lbl(c), c.g, c.h, c.f)}`).join(' · ') : '',
      });
    }
    if (showClosed) cells.closed = rs.closedNames.length ? rs.closedNames.map(lbl).join(', ') : '∅';
    recordStep(rows, steps, cells, {
      isGoal: rs.kind === 'goal' || rs.kind === 'start-goal', activeNode: u.id, activeLabel: ul,
      activeEdge: idx > 0 ? edgeOf(u.path) : null, openIds: [...new Set(rs.openSnap.map((x) => x.id))],
      closedIds: rs.closedSnap, pathIds: u.path, explain,
    });
  });

  return finalize('astar', spec, columns, rows, steps, {
    found: Boolean(foundItem), solutionPath: foundItem ? foundItem.path : [], visitOrder,
    cost: foundItem ? foundItem.g : null, truncated, admissibilityNote: helpers.checkAdmissibility(spec), aliasNotes,
  });
}

function solveBranchBound(spec, g, helpers) {
  const columns = makeCols([
    ['u', 'u'], ['ke_u', 'Kề u'], ['g', 'g(v) = g(u) + k(u,v)'], ['f', 'f(v) = g(v) + h(v)'],
    ['l_list', 'L'], ['open', 'OPEN'], ['min', 'min'],
  ], 'branch-bound');

  const s = g.start, hs = g.hOf(s), seqRef = { v: 0 };
  const startItem = { id: s, path: [s], g: 0, h: hs, f: hs, seq: seqRef.v++ };
  const rawEntries = [startItem], closedSet = new Set(), prunedSet = new Set(), prunedEdges = [];
  let OPEN = [startItem], minVal = Infinity, best = null, truncated = false;
  const rawSteps = [{ kind: 'init', u: startItem, openSnap: [...OPEN], minAfter: Infinity, closedSnap: [], prunedSnap: [], prunedEdgesSnap: [] }];

  while (OPEN.length) {
    if (rawSteps.length >= MAX_STEPS) { truncated = true; break; }
    const u = OPEN.shift();
    if (u.f > minVal + 1e-9) {
      prunedSet.add(u.id);
      if (u.path.length >= 2) prunedEdges.push(edgeOf(u.path));
      rawSteps.push({ kind: 'cut', u, minBefore: minVal, minAfter: minVal, openSnap: [...OPEN], closedSnap: [...closedSet], prunedSnap: [...prunedSet], prunedEdgesSnap: [...prunedEdges] });
      continue;
    }
    closedSet.add(u.id);
    if (g.goals.has(u.id)) {
      const oldMin = minVal;
      if (u.g <= minVal + 1e-9) { best = u; minVal = u.g; }
      rawSteps.push({ kind: 'goal', u, minBefore: oldMin, minAfter: minVal, openSnap: [...OPEN], closedSnap: [...closedSet], prunedSnap: [...prunedSet], prunedEdgesSnap: [...prunedEdges] });
      continue;
    }
    const keOrder = expandWeighted(u, g, rawEntries, seqRef);
    const L = [...keOrder].sort((a, b) => a.f - b.f);
    OPEN = [...L, ...OPEN];
    rawSteps.push({ kind: 'expand', u, keOrder, L, minBefore: minVal, minAfter: minVal, openSnap: [...OPEN], closedSnap: [...closedSet], prunedSnap: [...prunedSet], prunedEdgesSnap: [...prunedEdges] });
  }

  const { labelMap, aliasNotes } = helpers.assignSubscripts(rawEntries);
  const lbl = (item) => labelMap.get(item.path.join('\0')) ?? item.id;
  const fmtList = (items, sep = ', ') => (items.length ? items.map((x) => `${lbl(x)}(${fmtNum(x.f)})`).join(sep) : '∅');
  const rows = [], steps = [], visitOrder = [];

  rawSteps.forEach((rs, idx) => {
    const u = rs.u, ul = lbl(u);
    if (idx > 0) visitOrder.push(ul);
    const openDone = rs.openSnap.length ? fmtList(rs.openSnap) : '∅ (Dừng)';
    let cells, explain;
    if (rs.kind === 'init') {
      cells = { u: '—', ke_u: '—', g: fmtCostExpr('g0', ul, null, null, 0), f: fmtCostExpr('f', ul, 0, u.h, u.f), l_list: '∅', open: fmtList(rs.openSnap), min: '+∞' };
      explain = buildStepExplain('E01', { label: ul, listName: 'OPEN', openText: `${ul}(${fmtNum(u.f)})`, h: u.h, f: u.f });
    } else if (rs.kind === 'goal') {
      cells = { u: ul, ke_u: 'Đích', g: fmtCostExpr('g0', ul, null, null, u.g), f: fmtCostExpr('f', ul, u.g, u.h, u.f), l_list: '∅', open: openDone, min: fmtNum(rs.minAfter) };
      explain = buildStepExplain('E11', { label: ul, f: u.f, h: u.h, oldMin: rs.minBefore, newMin: rs.minAfter });
    } else if (rs.kind === 'cut') {
      cells = { u: ul, ke_u: fmtCostExpr('cut', ul, u.f, rs.minBefore), g: '—', f: '—', l_list: '∅', open: openDone, min: fmtNum(rs.minAfter) };
      explain = buildStepExplain('E12', { label: ul, f: u.f, min: rs.minBefore });
    } else {
      const ke = rs.keOrder;
      cells = {
        u: ul, ke_u: ke.length ? ke.map(lbl).join(', ') : '∅',
        g: ke.length ? ke.map((c) => fmtCostExpr('g', lbl(c), u.g, c.w, c.g)).join('\n') : '—',
        f: ke.length ? ke.map((c) => fmtCostExpr('f', lbl(c), c.g, c.h, c.f)).join('\n') : '—',
        l_list: fmtList(rs.L, '\n'), open: openDone, min: fmtNum(rs.minAfter),
      };
      const scenario = !rs.openSnap.length ? 'E14' : (!ke.length ? 'E13' : 'E10');
      explain = buildStepExplain(scenario, {
        label: ul, g: u.g, h: u.h, f: u.f, listName: 'OPEN', found: Boolean(best), min: rs.minAfter,
        adjCalcText: ke.length ? ke.map((c) => `${fmtCostExpr('g', lbl(c), u.g, c.w, c.g)}; ${fmtCostExpr('f', lbl(c), c.g, c.h, c.f)}`).join(' · ') : '',
      });
      if (scenario === 'E10') {
        explain.title = `Nhánh & Cận mở rộng ${ul} (f = ${fmtNum(u.f)})`;
        explain.updateAndCalc = `Tính g, f cho các kề của ${ul}, sắp tăng vào L = [${fmtList(rs.L)}] rồi ghép L lên ĐẦU OPEN.`;
        explain.slideRef = 'Slide 129–132';
      }
    }
    recordStep(rows, steps, cells, {
      isGoal: rs.kind === 'goal', isPruned: rs.kind === 'cut', activeNode: u.id, activeLabel: ul,
      activeEdge: idx > 0 ? edgeOf(u.path) : null, openIds: [...new Set(rs.openSnap.map((x) => x.id))],
      closedIds: rs.closedSnap, prunedIds: rs.prunedSnap, prunedEdges: rs.prunedEdgesSnap, pathIds: u.path, explain,
    });
  });

  return finalize('branch-bound', spec, columns, rows, steps, {
    found: Boolean(best), solutionPath: best ? best.path : [], visitOrder,
    cost: best ? best.g : null, truncated, admissibilityNote: helpers.checkAdmissibility(spec), aliasNotes,
  });
}

export function solveInformed(spec, helpers) {
  const g = buildGraph(spec);
  switch (spec?.algorithm) {
    case 'best-first':
    case 'hill-climbing': return solveGreedyList(spec, g, spec.algorithm);
    case 'beam': return solveBeam(spec, g);
    case 'astar': return solveAstar(spec, g, helpers);
    case 'branch-bound': return solveBranchBound(spec, g, helpers);
    default: throw new Error(`Thuật toán kinh nghiệm không được hỗ trợ: ${spec?.algorithm}`);
  }
}
