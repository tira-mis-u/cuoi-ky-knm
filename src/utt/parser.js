import { getAlgorithmMeta } from './presets.js';

/**
 * Bộ phân tích đề UTT "dễ tính" (Forgiving Parser), đồng bộ Form 2 chiều và tự dàn tầng đồ thị.
 */

export const DEFAULT_OPTIONS = {
  beamK: 2,
  depthLimit: 1,
  heuristicOrder: 'min',
  dfsCheckMode: 'pop',
  astarTieBreak: 'fifo',
  showClosedCol: false,
};

function asciiFold(text) {
  return String(text || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .trim()
    .toLowerCase();
}

function parseNumberStrict(raw) {
  if (raw == null || raw === '') return null;
  const num = Number(String(raw).replace(',', '.').trim());
  return Number.isFinite(num) ? num : NaN;
}

function parseAlgorithmValue(raw) {
  const s = asciiFold(raw).replace(/\s+/g, ' ');
  if (!s) return null;
  if (s === 'bfs' || s.includes('chieu rong')) return 'bfs';
  if (s === 'dfs' || s.includes('chieu sau')) return 'dfs';
  if (s === 'dls' || s.includes('gioi han do sau')) return 'dls';
  if (s === 'ids' || s.includes('sau dan')) return 'ids';
  if (s.includes('best') || s.includes('tot nhat')) return 'best-first';
  if (s.includes('hill') || s.includes('leo doi')) return 'hill-climbing';
  if (s.includes('beam') || s.includes('chum')) return 'beam';
  if (s === 'a*' || s === 'astar' || s === 'a sao' || /^a\*(\b|\s|$)/.test(s)) return 'astar';
  if (s.includes('branch') || s.includes('nhanh') || s === 'bnb') return 'branch-bound';
  return null;
}

function parseDirectionValue(raw) {
  const s = asciiFold(raw);
  if (!s) return null;
  if (s.includes('vo huong') || s.includes('undirected') || s.includes('khong huong')) return false;
  if (s.includes('co huong') || s.includes('directed')) return true;
  return null;
}

function parseParams(raw, options, warnings, line) {
  const clean = asciiFold(raw);
  for (const part of clean.split(/[,;\s]+/).filter(Boolean)) {
    const kMatch = /^k\s*[=:]\s*([-+]?\d+(?:\.\d+)?)$/.exec(part);
    if (kMatch) {
      const val = Number(kMatch[1]);
      if (!Number.isInteger(val) || val < 1) {
        warnings.push({ line, message: `Tham số k="${kMatch[1]}" phải là số nguyên ≥ 1.` });
      }
      options.beamK = val;
      continue;
    }
    const lMatch = /^(?:l|ℓ|limit|depth)\s*[=:]\s*([-+]?\d+(?:\.\d+)?)$/.exec(part);
    if (lMatch) {
      const val = Number(lMatch[1]);
      if (!Number.isInteger(val) || val < 0) {
        warnings.push({ line, message: `Giới hạn ℓ="${lMatch[1]}" phải là số nguyên ≥ 0.` });
      }
      options.depthLimit = val;
      continue;
    }
    const hMatch = /^h\s*[=:]\s*(min|max|nho|lon)$/.exec(part);
    if (hMatch) {
      options.heuristicOrder = (hMatch[1] === 'max' || hMatch[1] === 'lon') ? 'max' : 'min';
      continue;
    }
    const tieMatch = /^tie\s*[=:]\s*(fifo|h)$/.exec(part);
    if (tieMatch) {
      options.astarTieBreak = tieMatch[1];
    }
  }
}

function parseNodeEntries(raw, nodeMap, nodeOrder, line, errors) {
  const text = String(raw || '').trim();
  if (!text) return;
  const parts = text.split(/[,\n;]+/).map((p) => p.trim()).filter(Boolean);
  for (const part of parts) {
    // Dạng A(14), A = 14, A:14, A 14, hoặc chỉ tên đỉnh Z
    const m = /^([^\s:=(),]+)\s*(?:\(\s*([-+]?\d+(?:[.,]\d+)?)\s*\)|[:=]\s*([-+]?\d+(?:[.,]\d+)?)|\s+([-+]?\d+(?:[.,]\d+)?))?$/.exec(part);
    if (!m) {
      errors.push({ line, message: `Không đọc được trọng số đỉnh "${part}". Dùng dạng A(14) hoặc A:14.` });
      continue;
    }
    const id = m[1];
    const numStr = m[2] ?? m[3] ?? m[4] ?? null;
    const h = numStr !== null ? parseNumberStrict(numStr) : null;
    if (numStr !== null && Number.isNaN(h)) {
      errors.push({ line, message: `Giá trị h(${id}) = "${numStr}" không phải số hợp lệ.` });
      continue;
    }
    if (!nodeMap.has(id)) {
      nodeMap.set(id, { id, h });
      nodeOrder.push(id);
    } else if (h !== null) {
      nodeMap.get(id).h = h;
    }
  }
}

function parseTargetToken(token, line, errors) {
  const m = /^([^\s:=,()]+)(?:\s*(?:[:=]|\s+)\s*([-+]?\d+(?:[.,]\d+)?))?$/.exec(token.trim());
  if (!m) {
    errors.push({ line, message: `Không đọc được đỉnh đích trong cạnh "${token.trim()}".` });
    return null;
  }
  const to = m[1];
  const weight = m[2] !== undefined ? parseNumberStrict(m[2]) : null;
  if (m[2] !== undefined && Number.isNaN(weight)) {
    errors.push({ line, message: `Trọng số cạnh tới "${to}" không hợp lệ ("${m[2]}").` });
    return null;
  }
  return { to, weight };
}

function parseEdgeLine(raw, line, results, errors) {
  const text = raw.trim();
  if (!text) return;

  // 1) Dạng (A, C) = 9 hoặc (A, C): 9 hoặc (A, C)
  const paren = /^\(\s*([^\s,()]+)\s*,\s*([^\s,()]+)\s*\)\s*(?:[:=]\s*([-+]?\d+(?:[.,]\d+)?))?$/.exec(text);
  if (paren) {
    const w = paren[3] !== undefined ? parseNumberStrict(paren[3]) : null;
    if (paren[3] !== undefined && Number.isNaN(w)) {
      errors.push({ line, message: `Trọng số cạnh (${paren[1]}, ${paren[2]}) không hợp lệ.` });
      return;
    }
    results.push({ from: paren[1], to: paren[2], weight: w, line, isArrow: false });
    return;
  }

  // 2) Dạng có mũi tên hoặc dấu gạch ngang: ưu tiên -> / → trước, sau đó mới xét -- / — / -
  const arrowRel = /^([^\s:=(),]+?)\s*(->|→)\s*(.+)$/.exec(text);
  const dashRel = !arrowRel && /^([^\s:=(),-]+)\s*(?:--|—|-)\s*(.+)$/.exec(text);
  const rel = arrowRel || dashRel;
  if (rel) {
    const from = rel[1];
    const isArrow = Boolean(arrowRel);
    const rhsParts = rel[arrowRel ? 3 : 2].split(',').map((s) => s.trim()).filter(Boolean);
    if (!rhsParts.length) {
      errors.push({ line, message: `Thiếu đỉnh đích sau "${from} ${isArrow ? '→' : '-'}".` });
      return;
    }
    for (const part of rhsParts) {
      const parsed = parseTargetToken(part, line, errors);
      if (parsed) results.push({ from, to: parsed.to, weight: parsed.weight, line, isArrow });
    }
    return;
  }

  // 3) Dạng cách khoảng trắng: A C 9 hoặc A C
  const spaced = /^([^\s,:=-]+)\s+([^\s,:=-]+)(?:\s*[:=]?\s*([-+]?\d+(?:[.,]\d+)?))?$/.exec(text);
  if (spaced) {
    const w = spaced[3] !== undefined ? parseNumberStrict(spaced[3]) : null;
    if (spaced[3] !== undefined && Number.isNaN(w)) {
      errors.push({ line, message: `Trọng số cạnh "${text}" không hợp lệ.` });
      return;
    }
    results.push({ from: spaced[1], to: spaced[2], weight: w, line, isArrow: null });
    return;
  }

  errors.push({ line, message: `Cú pháp cạnh không nhận diện được: "${text}". Ví dụ đúng: A -> B:5.` });
}

const SECTION_RE = /^([^:]+?)\s*:\s*(.*)$/;

function matchHeaderKey(rawKey) {
  const k = asciiFold(rawKey);
  if (k === 'thuat toan' || k === 'algorithm' || k === 'algo') return 'algorithm';
  if (k === 'loai' || k === 'type' || k === 'huong') return 'type';
  if (k === 'dau' || k === 'start' || k === 'xuat phat') return 'start';
  if (k === 'dich' || k === 'goal' || k === 'goals' || k === 'ket thuc') return 'goals';
  if (k === 'tham so' || k === 'params' || k === 'options') return 'params';
  if (k === 'dinh' || k === 'node' || k === 'nodes' || k === 'heuristic') return 'nodes';
  if (k === 'canh' || k === 'edge' || k === 'edges') return 'edges';
  if (k === 'ghi chu' || k === 'note' || k === 'notes' || k === 'luu y') return 'note';
  return null;
}

/**
 * Tự sắp xếp tọa độ đỉnh theo tầng trái→phải, giữ nguyên vị trí đã kéo-thả trong existingPosMap.
 */
export function layoutLayered(spec, existingPosMap = null) {
  const nodes = spec.nodes || [];
  if (!nodes.length) return [];

  const getSavedPos = (id) => {
    if (!existingPosMap) return null;
    const p = existingPosMap instanceof Map ? existingPosMap.get(id) : existingPosMap[id];
    return p && Number.isFinite(p.x) && Number.isFinite(p.y) ? { x: p.x, y: p.y } : null;
  };

  const adjOut = new Map(nodes.map((n) => [n.id, []]));
  const adjAll = new Map(nodes.map((n) => [n.id, []]));
  for (const edge of spec.edges || []) {
    if (adjOut.has(edge.from) && adjOut.has(edge.to)) {
      adjOut.get(edge.from).push(edge.to);
      adjAll.get(edge.from).push(edge.to);
      adjAll.get(edge.to).push(edge.from);
    }
  }

  const level = new Map();
  const root = spec.start && adjOut.has(spec.start) ? spec.start : nodes[0].id;
  const queue = [root];
  level.set(root, 0);

  // Pass 1: BFS theo chiều hợp lệ của đồ thị
  for (let i = 0; i < queue.length; i++) {
    const u = queue[i];
    const next = spec.directed ? adjOut.get(u) : adjAll.get(u);
    for (const v of next) {
      if (!level.has(v)) {
        level.set(v, level.get(u) + 1);
        queue.push(v);
      }
    }
  }

  // Pass 2: BFS vô hướng cho các đỉnh nối ngược chiều chưa tới được từ gốc
  for (let i = 0; i < queue.length; i++) {
    const u = queue[i];
    for (const v of adjAll.get(u)) {
      if (!level.has(v)) {
        level.set(v, level.get(u) + 1);
        queue.push(v);
      }
    }
  }

  // Pass 3: thành phần rời rạc / đỉnh hoàn toàn cô lập xếp xuống hàng phụ dưới cùng
  const isolated = nodes.filter((n) => !level.has(n.id)).map((n) => n.id);
  const layers = new Map();
  for (const n of nodes) {
    if (!level.has(n.id)) continue;
    const lv = level.get(n.id);
    if (!layers.has(lv)) layers.set(lv, []);
    layers.get(lv).push(n.id);
  }

  const maxLayer = Math.max(0, ...layers.keys());
  const width = 800;
  const height = isolated.length ? 365 : 440;
  const padX = 85;
  const padY = 65;
  const computed = new Map();

  for (const [lv, ids] of layers.entries()) {
    const x = maxLayer === 0
      ? width / 2
      : padX + (lv / maxLayer) * (width - padX * 2);
    ids.forEach((id, idx) => {
      const y = ids.length === 1
        ? height / 2
        : padY + (idx / (ids.length - 1)) * (height - padY * 2);
      computed.set(id, { x: Math.round(x), y: Math.round(y) });
    });
  }

  if (isolated.length) {
    const yBottom = 425;
    isolated.forEach((id, idx) => {
      const x = isolated.length === 1
        ? width / 2
        : padX + (idx / (isolated.length - 1)) * (width - padX * 2);
      computed.set(id, { x: Math.round(x), y: yBottom });
    });
  }

  return nodes.map((n) => {
    const saved = getSavedPos(n.id) || (Number.isFinite(n.x) && Number.isFinite(n.y) ? { x: n.x, y: n.y } : null);
    const pos = saved || computed.get(n.id) || { x: 400, y: 230 };
    return { ...n, x: pos.x, y: pos.y };
  });
}

/**
 * Parse UTT Plain Spec (bao gồm output thô từ AI) về GraphSpec chuẩn.
 */
export function parsePlainSpec(rawText, fallback = {}) {
  const errors = [];
  const warnings = [];
  const aiNotes = [];
  const options = { ...DEFAULT_OPTIONS, ...(fallback.options || {}) };

  let algorithm = fallback.algorithm || 'bfs';
  let directed = typeof fallback.directed === 'boolean' ? fallback.directed : null;
  let start = fallback.start || '';
  let goals = Array.isArray(fallback.goals) ? [...fallback.goals] : [];
  let goalsDeclared = false;
  let section = null;
  let seenAnyHeader = false;

  const nodeMap = new Map();
  const nodeOrder = [];
  const rawEdges = [];

  const rawLines = String(rawText || '').replace(/\r\n?/g, '\n').split('\n');
  for (let i = 0; i < rawLines.length; i++) {
    const lineNo = i + 1;
    const trimmed = rawLines[i].trim();

    if (!trimmed || trimmed.startsWith('```') || trimmed.startsWith('//') || trimmed.startsWith('#')) {
      continue;
    }

    const headerMatch = SECTION_RE.exec(trimmed);
    const headerKey = headerMatch ? matchHeaderKey(headerMatch[1]) : null;
    if (headerKey) {
      seenAnyHeader = true;
      const val = headerMatch[2].trim();
      if (headerKey === 'algorithm') {
        const parsedAlgo = parseAlgorithmValue(val);
        if (parsedAlgo) algorithm = parsedAlgo;
        else if (val) warnings.push({ line: lineNo, message: `Chưa nhận ra thuật toán "${val}", tạm giữ ${algorithm}.` });
        section = null;
      } else if (headerKey === 'type') {
        const dir = parseDirectionValue(val);
        if (dir !== null) directed = dir;
        else if (val) warnings.push({ line: lineNo, message: `Chưa rõ loại đồ thị "${val}" (dùng Có hướng / Vô hướng).` });
        section = null;
      } else if (headerKey === 'start') {
        start = val.replace(/^\{|\}$/g, '').trim();
        section = null;
      } else if (headerKey === 'goals') {
        goalsDeclared = true;
        const clean = val.replace(/^\{|\}$/g, '').trim();
        goals = clean && asciiFold(clean) !== 'khong' && clean !== '∅'
          ? clean.split(/[,\s]+/).map((s) => s.trim()).filter(Boolean)
          : [];
        section = null;
      } else if (headerKey === 'params') {
        parseParams(val, options, warnings, lineNo);
        section = null;
      } else if (headerKey === 'nodes') {
        section = 'nodes';
        if (val) parseNodeEntries(val, nodeMap, nodeOrder, lineNo, errors);
      } else if (headerKey === 'edges') {
        section = 'edges';
        if (val) parseEdgeLine(val, lineNo, rawEdges, errors);
      } else if (headerKey === 'note') {
        section = 'note';
        if (val) aiNotes.push(val);
      }
      continue;
    }

    if (section === 'note') {
      aiNotes.push(trimmed);
      continue;
    }

    // Bỏ qua lời chào/mở đầu của AI trước khi thấy header đầu tiên (trừ dòng cạnh thuần)
    if (!seenAnyHeader && !/(->|→|\([^)]+,[^)]+\))/.test(trimmed)) {
      continue;
    }

    if (section === 'nodes') {
      parseNodeEntries(trimmed, nodeMap, nodeOrder, lineNo, errors);
    } else {
      parseEdgeLine(trimmed, lineNo, rawEdges, errors);
    }
  }

  // Tự suy luận hướng nếu user không ghi dòng Loại:
  if (directed === null) {
    const hasArrow = rawEdges.some((e) => e.isArrow === true);
    const hasUndir = rawEdges.some((e) => e.isArrow === false);
    directed = hasArrow || !hasUndir;
  }

  const ensureNode = (id) => {
    if (!id) return;
    if (!nodeMap.has(id)) {
      nodeMap.set(id, { id, h: null });
      nodeOrder.push(id);
    }
  };
  if (start) ensureNode(start);
  for (const g of goals) ensureNode(g);

  // Dedupe cạnh (đặc biệt cho đồ thị vô hướng), giữ nguyên thứ tự nhập
  const edges = [];
  const seenUndirected = new Map();
  for (const edge of rawEdges) {
    if (edge.from === edge.to) {
      warnings.push({ line: edge.line, message: `Bỏ qua cạnh tự nối chính nó (${edge.from} → ${edge.from}).` });
      continue;
    }
    ensureNode(edge.from);
    ensureNode(edge.to);
    if (!directed) {
      const key = [edge.from, edge.to].sort().join('\0');
      if (seenUndirected.has(key)) {
        const prev = seenUndirected.get(key);
        if (prev.weight !== edge.weight) {
          errors.push({
            line: edge.line,
            message: `Cạnh vô hướng giữa ${edge.from} và ${edge.to} bị ghi 2 lần với trọng số khác nhau (${prev.weight} ≠ ${edge.weight}).`,
          });
        }
        continue;
      }
      seenUndirected.set(key, edge);
    }
    edges.push({ from: edge.from, to: edge.to, weight: edge.weight });
  }

  const nodes = nodeOrder.map((id) => nodeMap.get(id));
  const weightedCount = edges.filter((e) => e.weight !== null).length;
  const hasEdgeWeights = weightedCount > 0;
  const hasHeuristic = nodes.some((n) => n.h !== null);

  if (weightedCount > 0 && weightedCount < edges.length) {
    errors.push({ line: 1, message: 'Một số cạnh có trọng số nhưng số khác lại thiếu — hãy điền đủ hoặc bỏ trống đồng bộ.' });
  }

  const algoMeta = getAlgorithmMeta(algorithm) || getAlgorithmMeta('bfs');
  if (!start) {
    errors.push({ line: 1, message: 'Thiếu đỉnh bắt đầu (ví dụ: Đầu: A).' });
  }
  if (!nodes.length) {
    errors.push({ line: 1, message: 'Chưa có đỉnh nào trong đồ thị.' });
  }
  if (!algoMeta.allowEmptyGoals && (!goals.length || (goalsDeclared && goals.length === 0))) {
    errors.push({ line: 1, message: `Thuật toán ${algoMeta.name} cần ít nhất 1 đỉnh đích (ví dụ: Đích: B).` });
  }

  if (algoMeta.hasBeamK && (!Number.isInteger(options.beamK) || options.beamK < 1)) {
    errors.push({ line: 1, message: 'Tham số bề rộng chùm k phải là số nguyên ≥ 1.' });
  }
  if (algoMeta.hasDepthLimit && (!Number.isInteger(options.depthLimit) || options.depthLimit < 0)) {
    errors.push({ line: 1, message: 'Giới hạn độ sâu ℓ phải là số nguyên ≥ 0.' });
  }

  for (const n of nodes) {
    if (n.h !== null && n.h < 0) {
      errors.push({ line: 1, message: `Trọng số đỉnh h(${n.id}) = ${n.h} không được âm.` });
    }
  }
  if (algoMeta.needsHeuristic) {
    const missingH = nodes.filter((n) => n.h === null).map((n) => n.id);
    if (missingH.length) {
      errors.push({ line: 1, message: `Thuật toán ${algoMeta.name} thiếu h(u) tại đỉnh: ${missingH.join(', ')}.` });
    }
    const nonZeroGoals = goals.filter((g) => nodeMap.get(g)?.h > 0);
    if (nonZeroGoals.length) {
      warnings.push({ line: 1, message: `Đỉnh đích ${nonZeroGoals.join(', ')} đang có h > 0 (thường quy ước h(đích) = 0).` });
    }
  }

  if (algoMeta.needsEdgeWeights && (!edges.length || !hasEdgeWeights)) {
    errors.push({ line: 1, message: `Thuật toán ${algoMeta.name} cần đủ trọng số cạnh k(u,v) (ví dụ: A -> B:5).` });
  }
  if (algoMeta.needsEdgeWeights) {
    const negEdge = edges.find((e) => e.weight !== null && e.weight < 0);
    if (negEdge) {
      errors.push({
        line: 1,
        message: `Cạnh ${negEdge.from} → ${negEdge.to} có trọng số âm (${negEdge.weight}); ${algoMeta.name} yêu cầu k(u,v) ≥ 0.`,
      });
    }
  }

  const baseSpec = {
    algorithm,
    directed,
    start,
    goals,
    hasEdgeWeights,
    hasHeuristic,
    nodes,
    edges,
    options,
  };
  baseSpec.nodes = layoutLayered(baseSpec, fallback.posMap || null);

  return {
    ok: errors.length === 0,
    spec: baseSpec,
    errors,
    warnings,
    aiNotes,
  };
}

/**
 * Chuyển ngược GraphSpec sang văn bản UTT Plain Spec gọn gàng (bảo toàn thứ tự cạnh & đỉnh cô lập).
 */
export function formatPlainSpec(spec, opts = {}) {
  const algoNames = {
    bfs: 'BFS',
    dfs: 'DFS',
    dls: 'DLS',
    ids: 'IDS',
    'best-first': 'Best-First',
    'hill-climbing': 'Leo đồi',
    beam: 'Beam',
    astar: 'A*',
    'branch-bound': 'Nhánh-cận',
  };
  const lines = [];
  if (opts.includeHeader !== false) {
    lines.push(`Thuật toán: ${algoNames[spec.algorithm] || spec.algorithm}`);
    lines.push(`Loại: ${spec.directed ? 'Có hướng' : 'Vô hướng'}`);
  }
  lines.push(`Đầu: ${spec.start || ''}`);
  lines.push(`Đích: ${(spec.goals || []).join(', ')}`);

  const params = [];
  const o = spec.options || DEFAULT_OPTIONS;
  if (spec.algorithm === 'beam') params.push(`k=${o.beamK ?? 2}`);
  if (spec.algorithm === 'dls') params.push(`l=${o.depthLimit ?? 1}`);
  if (o.heuristicOrder === 'max') params.push('h=max');
  if (o.astarTieBreak === 'h' && spec.algorithm === 'astar') params.push('tie=h');
  if (params.length) lines.push(`Tham số: ${params.join(', ')}`);

  const hasH = (spec.nodes || []).some((n) => n.h !== null);
  const edgeNodes = new Set();
  for (const edge of spec.edges || []) {
    edgeNodes.add(edge.from);
    edgeNodes.add(edge.to);
  }
  const isolatedSet = new Set(
    (spec.nodes || [])
      .map((n) => n.id)
      .filter((id) => id !== spec.start && !(spec.goals || []).includes(id) && !edgeNodes.has(id)),
  );

  if (hasH || isolatedSet.size > 0) {
    const nodeTokens = (spec.nodes || [])
      .filter((n) => n.h !== null || isolatedSet.has(n.id))
      .map((n) => (n.h !== null ? `${n.id}(${n.h})` : n.id));
    if (nodeTokens.length) lines.push(`Đỉnh: ${nodeTokens.join(', ')}`);
  }

  lines.push('Cạnh:');
  const conn = spec.directed ? '->' : '-';
  const edgeList = spec.edges || [];
  let i = 0;
  while (i < edgeList.length) {
    const curFrom = edgeList[i].from;
    const targets = [];
    while (i < edgeList.length && edgeList[i].from === curFrom) {
      const edge = edgeList[i];
      targets.push(edge.weight !== null ? `${edge.to}:${edge.weight}` : edge.to);
      i++;
      if (!spec.directed) break;
    }
    lines.push(`${curFrom} ${conn} ${targets.join(', ')}`);
  }

  return lines.join('\n');
}
