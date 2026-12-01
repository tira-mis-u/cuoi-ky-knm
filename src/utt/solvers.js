import { fmtNum } from './explanations.js';
import { solveBlind } from './solvers-blind.js';
import { solveInformed } from './solvers-informed.js';

export { fmtNum };

const SUBSCRIPT_DIGITS = '₀₁₂₃₄₅₆₇₈₉';
const SUB_LPAREN = '₍';
const SUB_RPAREN = '₎';
const BLIND_ALGOS = new Set(['bfs', 'dfs', 'dls', 'ids']);
const INFORMED_ALGOS = new Set(['best-first', 'hill-climbing', 'beam', 'astar', 'branch-bound']);

function formatAlias(id, index) {
  const sub = String(index).replace(/\d/g, (d) => SUBSCRIPT_DIGITS[Number(d)]);
  return /\d$/.test(id) ? `${id}${SUB_LPAREN}${sub}${SUB_RPAREN}` : `${id}${sub}`;
}

/** Đánh chỉ số phụ 2-pass cho các trạng thái xuất hiện ở >= 2 đường đi khác nhau. */
export function assignSubscripts(rawEntries = []) {
  const byNode = new Map();
  const parsed = (rawEntries || []).map((entry) => {
    const id = String(entry?.id ?? entry?.node ?? entry?.nodeId ?? '');
    const path = Array.isArray(entry?.path) && entry.path.length ? entry.path.map(String) : [id];
    const pathKey = path.join('\0');
    if (!byNode.has(id)) byNode.set(id, new Map());
    const paths = byNode.get(id);
    if (!paths.has(pathKey)) paths.set(pathKey, path);
    return { entry, id, pathKey };
  });

  const labelMap = new Map(), aliasNotes = [];
  for (const [id, paths] of byNode.entries()) {
    if (paths.size < 2) {
      for (const pathKey of paths.keys()) labelMap.set(pathKey, id);
      continue;
    }
    let idx = 1;
    const parts = [];
    for (const [pathKey, path] of paths.entries()) {
      const label = formatAlias(id, idx++);
      labelMap.set(pathKey, label);
      parts.push(`${label}: ${path.join(' → ')}`);
    }
    aliasNotes.push(parts.join(' · '));
  }

  const labels = parsed.map((p) => labelMap.get(p.pathKey) ?? p.id);
  const entries = parsed.map((p, i) => ({ ...p.entry, label: labels[i] }));
  return { entries, labels, labelMap, aliasNotes };
}

/** Kiểm tra 0 <= h(u) <= h*(u) bằng Dijkstra ngược từ tập đích; không chặn chạy. */
export function checkAdmissibility(spec) {
  if (!spec?.hasHeuristic || !spec?.goals?.length) return null;
  if (spec.algorithm !== 'astar' && spec.algorithm !== 'branch-bound') return null;

  const dist = new Map(), revAdj = new Map();
  for (const n of spec.nodes || []) { dist.set(n.id, Infinity); revAdj.set(n.id, []); }
  for (const e of spec.edges || []) {
    const w = spec.hasEdgeWeights && e.weight != null && Number.isFinite(Number(e.weight)) ? Number(e.weight) : 1;
    if (w < 0) return null;
    if (revAdj.has(e.to)) revAdj.get(e.to).push({ to: e.from, w });
    if (!spec.directed && e.from !== e.to && revAdj.has(e.from)) revAdj.get(e.from).push({ to: e.to, w });
  }

  const pq = [];
  for (const g of spec.goals) {
    if (dist.has(g)) { dist.set(g, 0); pq.push({ id: g, d: 0 }); }
  }
  while (pq.length) {
    let bestIdx = 0;
    for (let i = 1; i < pq.length; i++) if (pq[i].d < pq[bestIdx].d) bestIdx = i;
    const { id: u, d } = pq.splice(bestIdx, 1)[0];
    if (d > dist.get(u)) continue;
    for (const { to, w } of revAdj.get(u) || []) {
      if (d + w < (dist.get(to) ?? Infinity)) { dist.set(to, d + w); pq.push({ id: to, d: d + w }); }
    }
  }

  const violations = [];
  for (const n of spec.nodes || []) {
    if (n.h == null || !Number.isFinite(Number(n.h))) continue;
    const hVal = Number(n.h), hStar = dist.get(n.id) ?? Infinity;
    if (hVal < -1e-9) violations.push({ id: n.id, h: hVal, hStar, neg: true });
    else if (Number.isFinite(hStar) && hVal > hStar + 1e-9) violations.push({ id: n.id, h: hVal, hStar, neg: false });
  }
  if (!violations.length) return null;

  const shown = violations.slice(0, 3).map((v) => (
    v.neg ? `h(${v.id}) = ${fmtNum(v.h)} < 0` : `h(${v.id}) = ${fmtNum(v.h)} > h*(${v.id}) = ${fmtNum(v.hStar)}`
  ));
  const extra = violations.length > 3 ? ` (+${violations.length - 3} đỉnh khác)` : '';
  return `Lưu ý Slide 117: ${shown.join(', ')}${extra} — heuristic chưa chấp nhận được (h > h*), A* / Nhánh–cận không còn bảo đảm tối ưu tuyệt đối trong mọi trường hợp.`;
}

/** Facade giải bài toán UTT cho cả 9 thuật toán. */
export function solveUtt(spec) {
  if (BLIND_ALGOS.has(spec?.algorithm)) return solveBlind(spec);
  if (INFORMED_ALGOS.has(spec?.algorithm)) return solveInformed(spec, { assignSubscripts, checkAdmissibility });
  throw new Error(`Thuật toán không được hỗ trợ: ${spec?.algorithm}`);
}
