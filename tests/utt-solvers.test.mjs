import test from 'node:test';
import assert from 'node:assert/strict';

import { UTT_ALGORITHMS, UTT_PRESETS, getAlgorithmMeta, getPresetSpec } from '../src/utt/presets.js';
import { parsePlainSpec, formatPlainSpec, layoutLayered } from '../src/utt/parser.js';
import {
  AI_PROMPT_TEMPLATE,
  loadDraft,
  saveDraft,
  clearDraft,
  listSavedProblems,
  saveProblem,
  renameProblem,
  deleteProblem,
  encodeShareHash,
  decodeShareHash,
} from '../src/utt/storage.js';

function createMockStorage() {
  const map = new Map();
  return {
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => map.set(k, String(v)),
    removeItem: (k) => map.delete(k),
  };
}

test('Task 1 · UTT_ALGORITHMS và 7 bộ đề mẫu chuẩn lớp học', () => {
  assert.equal(UTT_ALGORITHMS.length, 9);
  assert.equal(UTT_PRESETS.length, 7);
  assert.equal(getAlgorithmMeta('branch-bound')?.group, 'optimal');

  const expectedCounts = {
    'p1-sg-bfs-dfs': { nodes: 5, edges: 6, hasEdgeWeights: true, hasHeuristic: false },
    'p2-tree-dls-ids': { nodes: 10, edges: 9, hasEdgeWeights: false, hasHeuristic: false },
    'p3-ab-heuristic': { nodes: 10, edges: 14, hasEdgeWeights: false, hasHeuristic: true },
    'p4-ay-undirected': { nodes: 10, edges: 13, hasEdgeWeights: false, hasHeuristic: true },
    'p5-tree-astar-ln': { nodes: 15, edges: 14, hasEdgeWeights: true, hasHeuristic: true },
    'p6-ab-astar-bb': { nodes: 10, edges: 15, hasEdgeWeights: true, hasHeuristic: true },
    'p7-hn-v-map': { nodes: 12, edges: 18, hasEdgeWeights: true, hasHeuristic: true },
  };

  for (const preset of UTT_PRESETS) {
    const exp = expectedCounts[preset.id];
    const { spec } = preset;
    assert.equal(spec.nodes.length, exp.nodes, `${preset.id} node count`);
    assert.equal(spec.edges.length, exp.edges, `${preset.id} edge count`);
    assert.equal(spec.hasEdgeWeights, exp.hasEdgeWeights, `${preset.id} hasEdgeWeights`);
    assert.equal(spec.hasHeuristic, exp.hasHeuristic, `${preset.id} hasHeuristic`);

    const ids = new Set(spec.nodes.map((n) => n.id));
    assert.ok(ids.has(spec.start), `${preset.id} start exists`);
    for (const g of spec.goals) assert.ok(ids.has(g), `${preset.id} goal ${g} exists`);
    for (const edge of spec.edges) {
      assert.ok(ids.has(edge.from) && ids.has(edge.to), `${preset.id} edge ${edge.from}->${edge.to}`);
    }
  }

  // Kiểm tra các cạnh từng hay nhầm từ slide gốc
  const p3 = getPresetSpec('p3-ab-heuristic');
  assert.ok(p3.edges.some((e) => e.from === 'G' && e.to === 'H'));
  assert.ok(p3.edges.some((e) => e.from === 'H' && e.to === 'B'));
  p3.start = 'MUTATED';
  assert.equal(getPresetSpec('p3-ab-heuristic').start, 'A');

  const p6 = getPresetSpec('p6-ab-astar-bb');
  assert.equal(p6.edges.find((e) => e.from === 'F' && e.to === 'I')?.weight, 6);
  assert.equal(p6.edges.find((e) => e.from === 'I' && e.to === 'K')?.weight, 9);
});

test('Task 2 · Forgiving Parser xử lý 4 kiểu đề, AI noise, thập phân và lỗi biên', () => {
  // 1) Output AI có code fence, lời mở đầu, không dấu, thập phân 0.5 và Ghi chú:
  const aiRaw = `Đây là đề mình trích xuất từ ảnh nhé:
\`\`\`text
Thuat toan: A*
Loai: Vo huong
Dau: S
Dich: G
Tham so: tie=h
Dinh: S(2.5), A(1.5), G(0)
Canh:
S - A:0.5
A - S:0.5
(A, G) = 1.5
Ghi chu: Cạnh (A, G) hơi mờ ở góc dưới.
\`\`\``;

  const res = parsePlainSpec(aiRaw);
  assert.equal(res.ok, true);
  assert.equal(res.spec.algorithm, 'astar');
  assert.equal(res.spec.directed, false);
  assert.equal(res.spec.options.astarTieBreak, 'h');
  assert.equal(res.spec.hasEdgeWeights, true);
  assert.equal(res.spec.hasHeuristic, true);
  assert.equal(res.spec.edges.length, 2); // gộp trùng S-A và A-S
  assert.equal(res.spec.edges[0].weight, 0.5);
  assert.deepEqual(res.aiNotes, ['Cạnh (A, G) hơi mờ ở góc dưới.']);

  // 2) Tìm kiếm mù cho phép để trống Đích
  const blind = parsePlainSpec('Thuật toán: BFS\nĐầu: S\nĐích:\nCạnh:\nS -> A, B');
  assert.equal(blind.ok, true);
  assert.equal(blind.spec.hasEdgeWeights, false);
  assert.equal(blind.spec.hasHeuristic, false);
  assert.deepEqual(blind.spec.goals, []);

  // 3) Kiểm tra lỗi trọng số âm và thiếu Đích với A*
  const bad = parsePlainSpec('Thuật toán: A*\nĐầu: A\nĐích: B\nĐỉnh: A(5), B(0)\nCạnh:\nA -> B:-2');
  assert.equal(bad.ok, false);
  assert.ok(bad.errors.some((e) => e.message.includes('không được âm') || e.message.includes('trọng số âm')));

  // 4) Kiểm tra cảnh báo h(đích) > 0 (không chặn)
  const warnGoal = parsePlainSpec('Thuật toán: Leo đồi\nĐầu: A\nĐích: B\nĐỉnh: A(5), B(2)\nCạnh:\nA -> B');
  assert.equal(warnGoal.ok, true);
  assert.ok(warnGoal.warnings.some((w) => w.message.includes('h > 0')));

  // 5) Kiểm tra số dòng báo lỗi cạnh xung đột ở đồ thị vô hướng
  const conflict = parsePlainSpec('Loại: Vô hướng\nĐầu: A\nĐích: B\nCạnh:\nA - B:3\nB - A:7');
  assert.equal(conflict.ok, false);
  assert.equal(conflict.errors[0].line, 6);
});

test('Task 2 · Round-trip formatPlainSpec <-> parsePlainSpec trên cả 7 preset & layoutLayered đỉnh cô lập', () => {
  for (const preset of UTT_PRESETS) {
    const text = formatPlainSpec(preset.spec);
    const parsed = parsePlainSpec(text);
    assert.equal(parsed.ok, true, `${preset.id} round-trip failed: ${JSON.stringify(parsed.errors)}`);
    assert.equal(parsed.spec.algorithm, preset.spec.algorithm);
    assert.equal(parsed.spec.directed, preset.spec.directed);
    assert.equal(parsed.spec.start, preset.spec.start);
    assert.deepEqual(parsed.spec.goals, preset.spec.goals);
    assert.deepEqual(parsed.spec.edges, preset.spec.edges, `${preset.id} edge order preserved`);
  }

  // Đỉnh cô lập Z không bị chồng (0,0) và vẫn giữ tọa độ đã kéo của A
  const isolatedSpec = parsePlainSpec('Đầu: A\nĐích: B\nĐỉnh: Z\nCạnh:\nA -> B', {
    posMap: new Map([['A', { x: 123, y: 234 }]]),
  }).spec;
  const laid = layoutLayered(isolatedSpec, { A: { x: 123, y: 234 } });
  const nodeA = laid.find((n) => n.id === 'A');
  const nodeZ = laid.find((n) => n.id === 'Z');
  assert.deepEqual({ x: nodeA.x, y: nodeA.y }, { x: 123, y: 234 });
  assert.ok(nodeZ.x > 0 && nodeZ.y >= 380);
});

test('Task 3 · Prompt AI, localStorage CRUD và Shareable URL #b=... (.z. và .u.)', async () => {
  assert.ok(AI_PROMPT_TEMPLATE.includes('Đỉnh:') && AI_PROMPT_TEMPLATE.includes('Cạnh:') && AI_PROMPT_TEMPLATE.includes('Ghi chú:'));

  const store = createMockStorage();
  assert.equal(loadDraft(store), null);
  saveDraft({ text: 'Đầu: S', algorithm: 'bfs' }, store);
  assert.equal(loadDraft(store)?.text, 'Đầu: S');
  clearDraft(store);
  assert.equal(loadDraft(store), null);

  // JSON hỏng không làm crash
  store.setItem('utt_draft_v1', '{broken-json');
  store.setItem('utt_saved_v1', '{broken-json');
  assert.equal(loadDraft(store), null);
  assert.deepEqual(listSavedProblems(store), []);

  const spec = getPresetSpec('p6-ab-astar-bb');
  const saved = saveProblem({ title: 'Bài tủ Nhánh cận', spec }, store);
  assert.match(saved.id, /^utt-[a-z0-9]+$/);
  assert.equal(listSavedProblems(store).length, 1);
  assert.equal(renameProblem(saved.id, 'Đề 6 chuẩn Slide 132', store), true);
  assert.equal(listSavedProblems(store)[0].title, 'Đề 6 chuẩn Slide 132');

  // Round-trip hash nén .z. và hash không nén .u.
  const hashZ = await encodeShareHash(listSavedProblems(store)[0]);
  assert.match(hashZ, /^#b=utt-[a-z0-9]+\.z\./);
  const decodedZ = await decodeShareHash(hashZ);
  assert.equal(decodedZ.ok, true);
  assert.equal(decodedZ.problem.title, 'Đề 6 chuẩn Slide 132');
  assert.deepEqual(decodedZ.problem.spec.edges, spec.edges);

  const hashU = await encodeShareHash(listSavedProblems(store)[0], { forceUncompressed: true });
  assert.match(hashU, /^#b=utt-[a-z0-9]+\.u\./);
  const decodedU = await decodeShareHash(hashU);
  assert.equal(decodedU.ok, true);
  assert.equal(decodedU.problem.spec.start, 'A');

  // Link bị cắt dở không crash
  const broken = await decodeShareHash(hashZ.slice(0, Math.floor(hashZ.length / 2)));
  assert.equal(broken.ok, false);
  assert.ok(broken.error.length > 10);

  assert.equal(deleteProblem(saved.id, store), true);
  assert.deepEqual(listSavedProblems(store), []);
});

import { solveUtt, assignSubscripts, checkAdmissibility } from '../src/utt/solvers.js';
import { getColumnHint, buildStepExplain, fmtPathSum } from '../src/utt/explanations.js';

test('Task 4 · Đủ 14 kịch bản E01–E14, 14 nhóm cột COLUMN_HINTS và không bịa 1+1+1', () => {
  for (let i = 1; i <= 14; i++) {
    const id = `E${String(i).padStart(2, '0')}`;
    const ex = buildStepExplain(id, { label: 'E₂', limit: 2, depth: 2, k: 2, f: 25, min: 19, newMin: 19, oldMin: 21, h: 0 });
    assert.equal(ex.scenarioId, id);
    assert.ok(ex.title && ex.whyPick && ex.updateAndCalc && ex.examTip && ex.slideRef);
  }
  assert.match(buildStepExplain('E11', { label: 'B₂', f: 19, newMin: 19, oldMin: 21, h: 0 }).updateAndCalc, /min ← g\(B₂\)/);
  assert.match(buildStepExplain('E12', { label: 'K₂', f: 25, min: 19 }).title, /Cắt \(25 > 19\)/);

  // Vai trò kép của cột L
  assert.match(getColumnHint('l_list', 'branch-bound').meaning, /vừa sinh|mới sinh/i);
  assert.match(getColumnHint('l_list', 'astar').meaning, /chờ chính/i);

  // Không bịa 1 + 1 + 1 cho đồ thị không trọng số cạnh
  const p3 = getPresetSpec('p3-ab-heuristic');
  assert.equal(fmtPathSum(p3, ['A', 'E', 'G', 'B']), '3 bước (3 cạnh)');
});

test('Task 5 · Nhóm Tìm kiếm mù (BFS, DFS, DLS, IDS) khớp 100% Slide UTT', () => {
  // Preset 1: S -> G (BFS ra S->A->G = 11)
  const p1Bfs = solveUtt(getPresetSpec('p1-sg-bfs-dfs'));
  assert.equal(p1Bfs.summary.found, true);
  assert.deepEqual(p1Bfs.summary.visitOrder, ['S', 'A', 'B', 'C', 'G']);
  assert.deepEqual(p1Bfs.summary.solutionPath, ['S', 'A', 'G']);
  assert.equal(p1Bfs.summary.totalCost, 11);
  assert.equal(p1Bfs.summary.pathCostExpr, '2 + 9 = 11');

  // DFS trên Preset 1 (S->A->C->G = 7)
  const p1DfsSpec = getPresetSpec('p1-sg-bfs-dfs');
  p1DfsSpec.algorithm = 'dfs';
  const p1Dfs = solveUtt(p1DfsSpec);
  assert.deepEqual(p1Dfs.summary.solutionPath, ['S', 'A', 'C', 'G']);
  assert.equal(p1Dfs.summary.totalCost, 7);

  // Preset 2: DLS ℓ=1 không tới được X (mức 2) & IDS ℓ=0..2 tới X
  const p2DlsSpec = getPresetSpec('p2-tree-dls-ids');
  p2DlsSpec.algorithm = 'dls';
  p2DlsSpec.options.depthLimit = 1;
  const p2Dls = solveUtt(p2DlsSpec);
  assert.equal(p2Dls.summary.found, false);
  assert.equal(p2Dls.cutoffOccurred, true);

  const p2Ids = solveUtt(getPresetSpec('p2-tree-dls-ids'));
  assert.equal(p2Ids.summary.found, true);
  assert.equal(p2Ids.rows.length, 3);
  assert.deepEqual(p2Ids.rows.map((r) => r.cells.limit), ['0', '1', '2']);
  assert.equal(p2Ids.rows[2].cells.ttd, 'S, F, U, A, C, G, Q, J, B, X');
  assert.equal(p2Ids.rows[2].detailTable.rows.length > 0, true);

  // s ∈ goals (E02) & IDS với goals=[] trên đồ thị vô hướng có chu trình (dừng an toàn)
  const selfGoal = parsePlainSpec('Thuật toán: BFS\nĐầu: A\nĐích: A\nCạnh:\nA -> B').spec;
  const sgRes = solveUtt(selfGoal);
  assert.equal(sgRes.summary.found, true);
  assert.deepEqual(sgRes.summary.solutionPath, ['A']);
  assert.equal(sgRes.steps[0].explain.scenarioId, 'E02');

  const cycIds = parsePlainSpec('Thuật toán: IDS\nLoại: Vô hướng\nĐầu: A\nĐích:\nCạnh:\nA - B\nB - C\nC - A').spec;
  const cycRes = solveUtt(cycIds);
  assert.equal(cycRes.summary.found, false);
  assert.ok(cycRes.rows.length <= 4);
});

test('Task 6 · Nhóm Kinh nghiệm & Tối ưu (Best-First, Leo đồi, Beam, A*, Nhánh-cận) & Edge Cases', () => {
  // Preset 3: Beam k=2 (Slide 113), Best-First (Slide 109), Leo đồi (Slide 106)
  const p3Beam = solveUtt(getPresetSpec('p3-ab-heuristic'));
  assert.equal(p3Beam.rows.length, 4);
  assert.deepEqual(p3Beam.summary.solutionPath, ['A', 'E', 'G', 'B']);
  assert.equal(p3Beam.summary.pathCostExpr, '3 bước (3 cạnh)');

  const p3Best = getPresetSpec('p3-ab-heuristic');
  p3Best.algorithm = 'best-first';
  assert.deepEqual(solveUtt(p3Best).summary.solutionPath, ['A', 'E', 'G', 'B']);

  const p3Hill = getPresetSpec('p3-ab-heuristic');
  p3Hill.algorithm = 'hill-climbing';
  assert.deepEqual(solveUtt(p3Hill).summary.solutionPath, ['A', 'D', 'I', 'B']);

  // Preset 4 vô hướng (A->E->Y)
  const p4Res = solveUtt(getPresetSpec('p4-ay-undirected'));
  assert.deepEqual(p4Res.summary.solutionPath, ['A', 'E', 'Y']);

  // Preset 5: Cây A* 2 đích {L, N} -> 6 (Slide 121)
  const p5Res = solveUtt(getPresetSpec('p5-tree-astar-ln'));
  assert.deepEqual(p5Res.summary.solutionPath, ['A', 'C', 'H', 'N']);
  assert.equal(p5Res.summary.totalCost, 6);

  // Preset 6: A* (19) & Nhánh-cận Slide 132 (đủ 13 dòng, 21 -> 19, cắt 5 nhánh, G(12) cụt KHÔNG bị báo lỗi h > h*)
  const p6Astar = getPresetSpec('p6-ab-astar-bb');
  p6Astar.algorithm = 'astar';
  const astar6 = solveUtt(p6Astar);
  assert.deepEqual(astar6.summary.solutionPath, ['A', 'D', 'E', 'I', 'B']);
  assert.equal(astar6.summary.totalCost, 19);
  assert.equal(astar6.summary.pathCostExpr, '7 + 4 + 3 + 5 = 19');
  assert.equal(astar6.summary.admissibilityNote, null);
  assert.match(astar6.rows[2].cells.g, /g\(E₂\) = 7 \+ 4 = 11/);
  assert.match(astar6.rows[2].cells.f, /f\(E₂\) = 11 \+ 8 = 19/);

  const bb6 = solveUtt(getPresetSpec('p6-ab-astar-bb'));
  assert.equal(bb6.rows.length, 13);
  assert.deepEqual(bb6.summary.solutionPath, ['A', 'D', 'E', 'I', 'B']);
  assert.equal(bb6.summary.totalCost, 19);
  assert.equal(bb6.rows[5].cells.min, '21');
  assert.equal(bb6.rows[7].cells.min, '19');
  assert.equal(bb6.rows[8].cells.ke_u, 'Cắt (25 > 19)');
  assert.equal(bb6.rows[12].cells.ke_u, 'Cắt (27 > 19)');

  // Preset 7: HN -> V = 65 & cảnh báo Slide 117 cho HP (80 > 65)
  const p7Res = solveUtt(getPresetSpec('p7-hn-v-map'));
  assert.deepEqual(p7Res.summary.solutionPath, ['HN', 'ND', 'NB', 'TH', 'V']);
  assert.equal(p7Res.summary.totalCost, 65);
  assert.match(p7Res.summary.admissibilityNote, /HP.*80.*65/);

  // Edge cases: tên đỉnh kết thúc bằng số X1₍₁₎, X1₍₂₎ + thập phân 0.5 + heuristicOrder max + đỉnh cụt không đường đi
  const { labels } = assignSubscripts([
    { id: 'X1', path: ['S', 'A', 'X1'] },
    { id: 'X1', path: ['S', 'B', 'X1'] },
    { id: 'X12', path: ['S', 'X12'] },
  ]);
  assert.deepEqual(labels, ['X1₍₁₎', 'X1₍₂₎', 'X12']);

  const maxHill = parsePlainSpec('Thuật toán: Leo đồi\nĐầu: S\nĐích: B\nTham số: h=max\nĐỉnh: S(1), A(10), C(2), B(0)\nCạnh:\nS -> C, A\nA -> B\nC -> B').spec;
  assert.deepEqual(solveUtt(maxHill).summary.solutionPath, ['S', 'A', 'B']);

  const deadEnd = parsePlainSpec('Thuật toán: A*\nĐầu: S\nĐích: Z\nĐỉnh: S(2.5), A(0.5), Z(0)\nCạnh:\nS -> A:0.5').spec;
  const deadRes = solveUtt(deadEnd);
  assert.equal(deadRes.summary.found, false);
  assert.equal(deadRes.rows[2].cells.ke_u, '∅');
  assert.equal(checkAdmissibility(deadEnd), null);
});
