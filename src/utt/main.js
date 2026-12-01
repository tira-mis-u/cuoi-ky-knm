import { initTheme, toggleTheme } from '../ui/tokens.js';
import { UTT_ALGORITHMS, UTT_PRESETS, getAlgorithmMeta, getPresetSpec } from './presets.js';
import { DEFAULT_OPTIONS, parsePlainSpec, formatPlainSpec, layoutLayered } from './parser.js';
import {
  AI_PROMPT_TEMPLATE,
  loadDraft,
  saveDraft,
  listSavedProblems,
  saveProblem,
  deleteProblem,
  suggestProblemTitle,
  encodeShareHash,
  decodeShareHash,
} from './storage.js';
import { solveUtt } from './solvers.js';
import { getColumnHint, buildNodeExplain, buildSummaryExplain } from './explanations.js';
import { UttGraphCanvas } from './renderer.js';

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? '')
  .replace(/&/g, '&amp;')
  .replace(/</g, '&lt;')
  .replace(/>/g, '&gt;')
  .replace(/"/g, '&quot;');

const els = {
  themeToggle: $('themeToggle'),
  modeBtns: document.querySelectorAll('[data-utt-mode]'),
  phaseCompose: $('uttPhaseCompose'),
  phaseResult: $('uttPhaseResult'),
  guideView: $('uttGuideView'),
  backPracticeBtn: $('uttBackPracticeBtn'),
  presetSelect: $('uttPresetSelect'),
  savedSelect: $('uttSavedSelect'),
  deleteSavedBtn: $('uttDeleteSavedBtn'),
  algoSelect: $('uttAlgoSelect'),
  directedSelect: $('uttDirectedSelect'),
  beamKWrap: $('uttBeamKWrap'),
  beamK: $('uttBeamK'),
  depthWrap: $('uttDepthWrap'),
  depthLimit: $('uttDepthLimit'),
  hOrderWrap: $('uttHOrderWrap'),
  hOrder: $('uttHOrder'),
  dfsModeWrap: $('uttDfsModeWrap'),
  dfsMode: $('uttDfsMode'),
  tieWrap: $('uttTieWrap'),
  astarTie: $('uttAstarTie'),
  closedWrap: $('uttClosedWrap'),
  showClosed: $('uttShowClosed'),
  algoGuide: $('uttAlgoGuide'),
  inputTabBtns: document.querySelectorAll('[data-input-tab]'),
  textPane: $('uttTextPane'),
  formPane: $('uttFormPane'),
  specInput: $('uttSpecInput'),
  copyPromptBtn: $('uttCopyPromptBtn'),
  formStart: $('uttFormStart'),
  formGoals: $('uttFormGoals'),
  formNodesGroup: $('uttFormNodesGroup'),
  formNodesList: $('uttFormNodesList'),
  formEdgesList: $('uttFormEdgesList'),
  addNodeBtn: $('uttAddNodeBtn'),
  addEdgeBtn: $('uttAddEdgeBtn'),
  parseFeedback: $('uttParseFeedback'),
  solveBtn: $('uttSolveBtn'),
  previewCanvasEl: $('uttPreviewCanvas'),
  shareBanner: $('uttShareBanner'),
  saveSharedBtn: $('uttSaveSharedBtn'),
  cloneSharedBtn: $('uttCloneSharedBtn'),
  dismissBannerBtn: $('uttDismissBannerBtn'),
  backComposeBtn: $('uttBackComposeBtn'),
  resultTitle: $('uttResultTitle'),
  resultSubtitle: $('uttResultSubtitle'),
  saveProblemBtn: $('uttSaveProblemBtn'),
  shareBtn: $('uttShareBtn'),
  copyMdBtn: $('uttCopyMdBtn'),
  savePopover: $('uttSavePopover'),
  saveTitleInput: $('uttSaveTitleInput'),
  confirmSaveBtn: $('uttConfirmSaveBtn'),
  cancelSaveBtn: $('uttCancelSaveBtn'),
  mobileTabBtns: document.querySelectorAll('[data-mobile-pane]'),
  graphPane: $('uttGraphPane'),
  tablePane: $('uttTablePane'),
  solveCanvasEl: $('uttSolveCanvas'),
  firstBtn: $('uttFirstBtn'),
  prevBtn: $('uttPrevBtn'),
  playBtn: $('uttPlayBtn'),
  nextBtn: $('uttNextBtn'),
  lastBtn: $('uttLastBtn'),
  stepCounter: $('uttStepCounter'),
  speedSelect: $('uttSpeedSelect'),
  summaryBar: $('uttSummaryBar'),
  sumVisit: $('uttSumVisit'),
  sumPath: $('uttSumPath'),
  sumCostLabel: $('uttSumCostLabel'),
  sumCost: $('uttSumCost'),
  summaryNotes: $('uttSummaryNotes'),
  tableModeBtns: document.querySelectorAll('[data-table-mode]'),
  tableHead: $('uttTableHead'),
  tableBody: $('uttTableBody'),
  drawer: $('uttExplainDrawer'),
  drawerBadge: $('uttDrawerBadge'),
  drawerTitle: $('uttDrawerTitle'),
  drawerBody: $('uttDrawerBody'),
  drawerClose: $('uttDrawerClose'),
  toast: $('uttToast'),
};

const state = {
  mode: 'practice',
  phase: 'compose',
  inputTab: 'text',
  mobilePane: 'graph',
  tableMode: 'all',
  isSharedView: false,
  sharedProblem: null,
  activeSavedId: '',
  posMap: {},
  spec: null,
  parsed: null,
  result: null,
  stepIdx: 0,
  expandedIdsLimit: null,
  playTimer: null,
  toastTimer: null,
  parseTimer: null,
};

let previewCanvas = null;
let solveCanvas = null;

function showToast(msg) {
  els.toast.textContent = msg;
  els.toast.hidden = false;
  clearTimeout(state.toastTimer);
  state.toastTimer = setTimeout(() => { els.toast.hidden = true; }, 2600);
}

async function copyText(text, successMsg) {
  try {
    await navigator.clipboard.writeText(text);
    showToast(successMsg);
  } catch {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    document.execCommand('copy');
    ta.remove();
    showToast(successMsg);
  }
}

function getSelectedOptions() {
  return {
    beamK: Math.max(1, parseInt(els.beamK.value || '2', 10) || 2),
    depthLimit: Math.max(0, parseInt(els.depthLimit.value || '1', 10) || 0),
    heuristicOrder: els.hOrder.value === 'max' ? 'max' : 'min',
    dfsCheckMode: els.dfsMode.value === 'push' ? 'push' : 'pop',
    astarTieBreak: els.astarTie.value === 'h' ? 'h' : 'fifo',
    showClosedCol: Boolean(els.showClosed.checked),
  };
}

function syncControlsFromSpec(spec) {
  if (!spec) return;
  const o = { ...DEFAULT_OPTIONS, ...(spec.options || {}) };
  els.algoSelect.value = spec.algorithm;
  els.directedSelect.value = String(Boolean(spec.directed));
  els.beamK.value = String(o.beamK ?? 2);
  els.depthLimit.value = String(o.depthLimit ?? 1);
  els.hOrder.value = o.heuristicOrder === 'max' ? 'max' : 'min';
  els.dfsMode.value = o.dfsCheckMode === 'push' ? 'push' : 'pop';
  els.astarTie.value = o.astarTieBreak === 'h' ? 'h' : 'fifo';
  els.showClosed.checked = Boolean(o.showClosedCol);
  updateAlgoDynamicUi(spec.algorithm);
}

function updateAlgoDynamicUi(algoId) {
  const meta = getAlgorithmMeta(algoId) || getAlgorithmMeta('bfs');
  els.beamKWrap.hidden = !meta.hasBeamK;
  els.depthWrap.hidden = !meta.hasDepthLimit;
  els.hOrderWrap.hidden = !['best-first', 'hill-climbing', 'beam'].includes(algoId);
  els.dfsModeWrap.hidden = algoId !== 'dfs';
  els.tieWrap.hidden = algoId !== 'astar';
  els.closedWrap.hidden = algoId !== 'astar';

  if (meta.group === 'blind') {
    els.algoGuide.innerHTML = '<strong>Khuôn 3 dòng cho Tìm kiếm mù:</strong> Chỉ cần <code>Đầu:</code>, <code>Đích:</code> (được bỏ trống nếu muốn duyệt hết đồ thị) và <code>Cạnh:</code> (có hoặc không chi phí <code>:w</code> đều chạy được). Không cần nhập <code>Đỉnh:</code>.';
  } else if (meta.group === 'informed') {
    els.algoGuide.innerHTML = '<strong>Khuôn cho Tìm kiếm kinh nghiệm:</strong> Cần có mục <code>Đỉnh: A(20), B(0)...</code> cho giá trị ước lượng <code>h(u)</code> và ít nhất 1 <code>Đích:</code>; cột <code>Cạnh:</code> không cần trọng số cạnh.';
  } else {
    els.algoGuide.innerHTML = '<strong>Khuôn cho Tìm đường tối ưu:</strong> Cần đủ cả <code>Đỉnh: A(14)...</code> cho <code>h(u)</code> lẫn chi phí không âm <code>k(u,v)</code> sau dấu <code>:</code> ở mục <code>Cạnh:</code> (VD: <code>A -> D:7</code>).';
  }
}

function persistDraftIfEditable() {
  if (state.isSharedView || !state.spec) return;
  saveDraft({
    rawText: els.specInput.value,
    posMap: state.posMap,
    algorithm: state.spec.algorithm,
  });
}

function parseAndRenderPreview({ fit = false, syncControls = true } = {}) {
  const res = parsePlainSpec(els.specInput.value, {
    algorithm: els.algoSelect.value,
    directed: els.directedSelect.value === 'true',
    options: getSelectedOptions(),
    posMap: state.posMap,
  });
  state.parsed = res;
  state.spec = res.spec;
  for (const n of res.spec.nodes || []) {
    if (!state.posMap[n.id]) state.posMap[n.id] = { x: n.x, y: n.y };
  }
  if (syncControls) syncControlsFromSpec(res.spec);
  renderFeedback(res);
  previewCanvas.setSpec(res.spec, { fit });
  if (state.inputTab === 'form') renderFormEditor();
  persistDraftIfEditable();
}

function renderFeedback(res) {
  if (res.errors.length) {
    els.parseFeedback.hidden = false;
    els.parseFeedback.className = 'utt-feedback is-error';
    els.parseFeedback.innerHTML = `<strong>Cần kiểm tra lại trước khi giải:</strong><ul>${res.errors.map((e) => `<li>Dòng ${e.line}: ${esc(e.message)}</li>`).join('')}</ul>`;
    return;
  }
  const notes = [
    ...res.aiNotes.map((t) => `Ghi chú AI (cần rà lại chỗ ảnh mờ): ${t}`),
    ...res.warnings.map((w) => `Lưu ý: ${w.message}`),
  ];
  if (notes.length) {
    els.parseFeedback.hidden = false;
    els.parseFeedback.className = 'utt-feedback is-warn';
    els.parseFeedback.innerHTML = `<strong>Nhắc kiểm tra:</strong><ul>${notes.map((n) => `<li>${esc(n)}</li>`).join('')}</ul>`;
    return;
  }
  els.parseFeedback.hidden = true;
  els.parseFeedback.innerHTML = '';
}

function renderFormEditor() {
  const spec = state.spec;
  if (!spec) return;
  const meta = getAlgorithmMeta(spec.algorithm) || getAlgorithmMeta('bfs');
  const showWeights = Boolean(meta.needsEdgeWeights || spec.hasEdgeWeights);
  els.formStart.value = spec.start || '';
  els.formGoals.value = (spec.goals || []).join(', ');
  els.formNodesGroup.hidden = !meta.needsHeuristic && !spec.nodes.some((n) => n.h != null);

  els.formNodesList.innerHTML = (spec.nodes || []).map((n, idx) => `
    <div class="utt-form-row" data-node-idx="${idx}">
      <input type="text" value="${esc(n.id)}" data-node-field="id" aria-label="Tên đỉnh" />
      <input type="number" step="any" value="${n.h ?? ''}" data-node-field="h" placeholder="h(u)" aria-label="Giá trị h" />
      <button type="button" class="utt-icon-btn" data-remove-node="${idx}" title="Xóa đỉnh" aria-label="Xóa đỉnh"><i class="fa-solid fa-xmark"></i></button>
    </div>`).join('');

  const arrow = spec.directed ? '→' : '—';
  els.formEdgesList.innerHTML = (spec.edges || []).map((e, idx) => `
    <div class="utt-form-row" data-edge-idx="${idx}">
      <input type="text" value="${esc(e.from)}" data-edge-field="from" placeholder="Từ" aria-label="Đỉnh đầu cạnh" />
      <span class="utt-form-arrow">${arrow}</span>
      <input type="text" value="${esc(e.to)}" data-edge-field="to" placeholder="Đến" aria-label="Đỉnh cuối cạnh" />
      ${showWeights ? `<input type="number" step="any" value="${e.weight ?? ''}" data-edge-field="weight" placeholder="k" aria-label="Chi phí cạnh" />` : ''}
      <button type="button" class="utt-icon-btn" data-move-edge="${idx}:-1" ${idx === 0 ? 'disabled' : ''} title="Đưa lên"><i class="fa-solid fa-arrow-up"></i></button>
      <button type="button" class="utt-icon-btn" data-move-edge="${idx}:1" ${idx === spec.edges.length - 1 ? 'disabled' : ''} title="Đưa xuống"><i class="fa-solid fa-arrow-down"></i></button>
      <button type="button" class="utt-icon-btn" data-remove-edge="${idx}" title="Xóa cạnh"><i class="fa-solid fa-xmark"></i></button>
    </div>`).join('');
}

function applyFormSpecChange(nextSpec, { relayout = false } = {}) {
  state.spec = nextSpec;
  els.specInput.value = formatPlainSpec(nextSpec);
  parseAndRenderPreview({ fit: relayout, syncControls: false });
}

function setMode(mode) {
  state.mode = mode;
  els.modeBtns.forEach((b) => b.classList.toggle('active', b.dataset.uttMode === mode));
  els.guideView.hidden = mode !== 'guide';
  els.phaseCompose.hidden = mode !== 'practice' || state.phase !== 'compose';
  els.phaseResult.hidden = mode !== 'practice' || state.phase !== 'result';
  if (mode === 'guide') closeDrawer();
  if (mode === 'practice' && state.phase === 'compose') previewCanvas?.fit();
  if (mode === 'practice' && state.phase === 'result') solveCanvas?.fit();
}

function setPhase(phase) {
  stopPlayback();
  closeDrawer();
  state.phase = phase;
  setMode('practice');
  if (phase === 'compose') {
    state.isSharedView = false;
    els.shareBanner.hidden = true;
    parseAndRenderPreview({ fit: true, syncControls: true });
  }
}

function solveAndEnterResult(spec, { sharedProblem = null } = {}) {
  state.spec = spec;
  state.posMap = {};
  for (const n of spec.nodes || []) state.posMap[n.id] = { x: n.x, y: n.y };
  state.result = solveUtt(spec);
  state.stepIdx = 0;
  state.expandedIdsLimit = null;
  state.isSharedView = Boolean(sharedProblem);
  state.sharedProblem = sharedProblem;
  state.phase = 'result';
  setMode('practice');

  const meta = getAlgorithmMeta(spec.algorithm);
  els.resultTitle.textContent = sharedProblem?.title || `${meta?.name || spec.algorithm}`;
  els.resultSubtitle.textContent = `${spec.start} → ${spec.goals?.length ? spec.goals.join(', ') : 'Toàn đồ thị'} · ${spec.directed ? 'Có hướng' : 'Vô hướng'}`;
  els.shareBanner.hidden = !sharedProblem;
  els.savePopover.hidden = true;

  renderSummary();
  renderTableHeader();
  solveCanvas.setSpec(spec, { fit: true });
  goToStep(0, { scrollRow: false });
}

function renderSummary() {
  const s = state.result?.summary;
  if (!s) return;
  els.sumVisit.textContent = s.visitOrder?.length ? s.visitOrder.join(' → ') : '—';
  els.sumPath.textContent = s.found && s.solutionPath?.length
    ? s.solutionPath.join(' → ')
    : (state.spec?.goals?.length ? 'Không tìm thấy đường đi' : 'Đã duyệt hết không gian');
  els.sumCostLabel.textContent = state.spec?.hasEdgeWeights ? 'Tổng chi phí' : 'Độ dài đường đi';
  els.sumCost.textContent = s.pathCostExpr || '—';

  const notes = [];
  if (s.aliasNotes?.length) notes.push(`<strong>Chỉ số phụ:</strong> ${esc(s.aliasNotes.join(' | '))}`);
  if (s.admissibilityNote) notes.push(esc(s.admissibilityNote));
  if (notes.length) {
    els.summaryNotes.hidden = false;
    els.summaryNotes.innerHTML = notes.join('<br>');
  } else {
    els.summaryNotes.hidden = true;
    els.summaryNotes.innerHTML = '';
  }
}

function renderTableHeader() {
  const cols = state.result?.columns || [];
  els.tableHead.innerHTML = `<tr>${cols.map((c) => `
    <th>
      <button type="button" class="utt-th-btn" data-col-key="${esc(c.key)}" title="Xem giải thích cột">
        <span>${esc(c.label)}</span>
        <i class="fa-regular fa-circle-question" aria-hidden="true"></i>
      </button>
    </th>`).join('')}</tr>`;
}

function renderTableRows() {
  const res = state.result;
  if (!res) return;
  const cols = res.columns || [];
  const step = res.steps[state.stepIdx];
  const activeRowIdx = step ? step.rowIdx : -1;
  const maxRow = state.tableMode === 'step' ? activeRowIdx : res.rows.length - 1;

  const html = [];
  for (let r = 0; r < res.rows.length && r <= maxRow; r++) {
    const row = res.rows[r];
    const cls = ['utt-row'];
    if (r === activeRowIdx) cls.push('is-active');
    if (row.isGoal) cls.push('is-goal');
    if (row.isPruned) cls.push('is-pruned');
    html.push(`<tr class="${cls.join(' ')}" data-row-idx="${r}">${cols.map((c) => `<td class="mono">${esc(row.cells?.[c.key] ?? '—')}</td>`).join('')}</tr>`);

    if (row.detailTable && state.expandedIdsLimit === row.detailTable.limit) {
      const dt = row.detailTable;
      const dCols = dt.columns || [];
      const activeDetailStep = step?.rowIdx === r ? step : null;
      const subRows = dt.rows.map((dr, di) => {
        const isSubActive = activeDetailStep && activeDetailStep.cells?.u === dr.cells?.u && activeDetailStep.cells?.open === dr.cells?.open;
        return `<tr class="${isSubActive ? 'is-active' : ''}">${dCols.map((dc) => `<td class="mono">${esc(dr.cells?.[dc.key] ?? '—')}</td>`).join('')}</tr>`;
      }).join('');
      html.push(`<tr class="utt-ids-subrow"><td colspan="${cols.length}"><div class="utt-table-hint" style="margin-bottom:6px;">Bảng chi tiết IDS tại giới hạn ℓ = ${dt.limit}:</div><table class="utt-table"><thead><tr>${dCols.map((dc) => `<th>${esc(dc.label)}</th>`).join('')}</tr></thead><tbody>${subRows}</tbody></table></td></tr>`);
    }
  }
  els.tableBody.innerHTML = html.join('');
}

function goToStep(idx, { scrollRow = true } = {}) {
  const steps = state.result?.steps || [];
  if (!steps.length) return;
  const clamped = Math.max(0, Math.min(steps.length - 1, idx));
  state.stepIdx = clamped;
  const step = steps[clamped];
  const showFinalSummary = clamped === steps.length - 1 && state.result.summary.found ? state.result.summary : null;
  solveCanvas.setStep(step, showFinalSummary);

  els.stepCounter.textContent = `Bước ${clamped} / ${steps.length - 1}`;
  els.firstBtn.disabled = clamped === 0;
  els.prevBtn.disabled = clamped === 0;
  els.nextBtn.disabled = clamped === steps.length - 1;
  els.lastBtn.disabled = clamped === steps.length - 1;

  renderTableRows();
  if (scrollRow) {
    const tr = els.tableBody.querySelector(`tr[data-row-idx="${step.rowIdx}"]`);
    tr?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }
}

function stopPlayback() {
  clearInterval(state.playTimer);
  state.playTimer = null;
  els.playBtn.innerHTML = '<i class="fa-solid fa-play" aria-hidden="true"></i><span>Chạy</span>';
}

function togglePlayback() {
  if (state.playTimer) { stopPlayback(); return; }
  const steps = state.result?.steps || [];
  if (state.stepIdx >= steps.length - 1) goToStep(0);
  els.playBtn.innerHTML = '<i class="fa-solid fa-pause" aria-hidden="true"></i><span>Dừng</span>';
  const delay = parseInt(els.speedSelect.value || '850', 10);
  state.playTimer = setInterval(() => {
    if (state.stepIdx >= steps.length - 1) { stopPlayback(); return; }
    goToStep(state.stepIdx + 1);
  }, delay);
}

function openDrawer(badge, title, sections, slideRef = '') {
  els.drawerBadge.textContent = badge;
  els.drawerTitle.textContent = title;
  const secHtml = sections.map((sec) => `
    <div class="utt-drawer-sec">
      <h3>${esc(sec.heading)}</h3>
      ${sec.items ? `<ul>${sec.items.map((x) => `<li class="mono">${esc(x)}</li>`).join('')}</ul>` : `<p>${esc(sec.body)}</p>`}
    </div>`).join('');
  const slideHtml = slideRef ? `<div class="utt-drawer-slide">Tham chiếu gốc: ${esc(slideRef)}</div>` : '';
  els.drawerBody.innerHTML = `${secHtml}${slideHtml}`;
  els.drawer.hidden = false;
}

function closeDrawer() {
  els.drawer.hidden = true;
  solveCanvas?.setSelectedNode(null);
}

function explainRow(rowIdx) {
  const steps = state.result?.steps || [];
  let targetIdx = steps.findIndex((s) => s.rowIdx === rowIdx);
  if (targetIdx === -1) targetIdx = Math.min(rowIdx, steps.length - 1);
  if (targetIdx < 0) return;

  const row = state.result.rows[rowIdx];
  if (row?.detailTable) {
    state.expandedIdsLimit = state.expandedIdsLimit === row.detailTable.limit ? null : row.detailTable.limit;
  }
  goToStep(targetIdx, { scrollRow: false });
  const ex = steps[targetIdx].explain;
  if (!ex) return;
  openDrawer(`Bước ${targetIdx} · ${ex.scenarioId}`, ex.title, [
    { heading: 'Tại sao rút / xử lý bước này?', body: ex.whyPick },
    { heading: 'Tính toán & cập nhật danh sách', body: ex.updateAndCalc },
    { heading: 'Mẹo đi thi UTT', body: ex.examTip },
  ], ex.slideRef);
}

function explainColumn(colKey) {
  const info = getColumnHint(colKey, state.spec?.algorithm);
  openDrawer('Giải thích tiêu đề cột', info.title, [
    { heading: 'Ý nghĩa trên bảng', body: info.meaning },
    { heading: 'Lưu ý trình bày đi thi', body: info.examTip },
  ]);
}

function explainNode(nodeId) {
  solveCanvas.setSelectedNode(nodeId);
  const info = buildNodeExplain(nodeId, state.spec, state.result, state.stepIdx);
  openDrawer('Trạng thái đỉnh trên đồ thị', info.title, [
    { heading: 'Trạng thái tại bước hiện tại', body: `${info.status} · ${info.hText}` },
    { heading: 'Các đường đi tới đỉnh này đã xét', items: info.paths.length ? info.paths : ['Chưa mở tới đỉnh này ở bước đang xem'] },
    { heading: 'Gợi ý đọc đồ thị', body: info.examTip },
  ]);
}

function explainSummary() {
  if (!state.result) return;
  const info = buildSummaryExplain(state.spec, state.result);
  const secs = [
    { heading: 'Cách truy vết Đường nghiệm', body: info.traceBackTip },
    { heading: 'Kiểm tra chi phí / độ dài', body: info.costCheck },
  ];
  if (info.visitVsPathNote) secs.push({ heading: 'Phân biệt với Thứ tự duyệt (TTD)', body: info.visitVsPathNote });
  if (info.admissibilityNote) secs.push({ heading: 'Kiểm tra tính chấp nhận được (Slide 117)', body: info.admissibilityNote });
  openDrawer('Giải thích kết quả bài toán', info.title, secs, 'Quy chuẩn chấm bài TTNT – UTT');
}

function buildMarkdownExport() {
  const res = state.result;
  if (!res || !state.spec) return '';
  const meta = getAlgorithmMeta(state.spec.algorithm);
  const cols = res.columns;
  const header = `| ${cols.map((c) => c.label).join(' | ')} |`;
  const sep = `| ${cols.map(() => '---').join(' | ')} |`;
  const body = res.rows.map((r) => `| ${cols.map((c) => String(r.cells?.[c.key] ?? '—').replace(/\n/g, '<br>')).join(' | ')} |`).join('\n');
  const s = res.summary;
  return [
    `### ${meta?.name || state.spec.algorithm} (${state.spec.start} → ${state.spec.goals.join(', ') || 'Toàn đồ thị'})`,
    '',
    header,
    sep,
    body,
    '',
    `- **Thứ tự duyệt (TTD):** \`${s.visitOrder.join(' → ') || '—'}\``,
    `- **Đường nghiệm (Đg ng):** \`${s.found ? s.solutionPath.join(' → ') : 'Không tìm thấy'}\``,
    `- **${state.spec.hasEdgeWeights ? 'Tổng chi phí' : 'Độ dài đường đi'}:** \`${s.pathCostExpr}\``,
    s.aliasNotes?.length ? `- **Chỉ số phụ:** ${s.aliasNotes.join(' | ')}` : '',
    s.admissibilityNote ? `- **Lưu ý:** ${s.admissibilityNote}` : '',
  ].filter(Boolean).join('\n');
}

function populateSelects() {
  const groups = { blind: 'Tìm kiếm mù', informed: 'Tìm kiếm kinh nghiệm', optimal: 'Tìm đường tối ưu' };
  els.algoSelect.innerHTML = Object.entries(groups).map(([gKey, gLabel]) => {
    const opts = UTT_ALGORITHMS.filter((a) => a.group === gKey)
      .map((a) => `<option value="${a.id}">${esc(a.name)}</option>`)
      .join('');
    return `<optgroup label="${esc(gLabel)}">${opts}</optgroup>`;
  }).join('');

  els.presetSelect.innerHTML = [
    '<option value="">-- Chọn đề mẫu lớp học (7 bài) --</option>',
    ...UTT_PRESETS.map((p) => `<option value="${p.id}">${esc(p.title)}</option>`),
  ].join('');
}

function refreshSavedSelect() {
  const list = listSavedProblems();
  els.savedSelect.innerHTML = [
    `<option value="">-- Bài đã lưu (${list.length}) --</option>`,
    ...list.map((p) => `<option value="${esc(p.id)}">${esc(p.title)}</option>`),
  ].join('');
  els.savedSelect.value = state.activeSavedId && list.some((x) => x.id === state.activeSavedId) ? state.activeSavedId : '';
  els.deleteSavedBtn.hidden = !els.savedSelect.value;
}

function loadPresetById(id) {
  const spec = getPresetSpec(id);
  if (!spec) return;
  state.activeSavedId = '';
  state.posMap = {};
  for (const n of spec.nodes) state.posMap[n.id] = { x: n.x, y: n.y };
  els.specInput.value = formatPlainSpec(spec);
  parseAndRenderPreview({ fit: true, syncControls: true });
  refreshSavedSelect();
}

function bindEvents() {
  els.themeToggle.addEventListener('click', () => {
    const t = toggleTheme();
    els.themeToggle.innerHTML = `<i class="fa-solid ${t.name === 'dark' ? 'fa-sun' : 'fa-moon'}" aria-hidden="true"></i>`;
    previewCanvas?.applyThemePalette();
    solveCanvas?.applyThemePalette();
  });

  els.modeBtns.forEach((b) => b.addEventListener('click', () => setMode(b.dataset.uttMode)));
  els.backPracticeBtn.addEventListener('click', () => setMode('practice'));

  els.presetSelect.addEventListener('change', () => {
    if (els.presetSelect.value) loadPresetById(els.presetSelect.value);
  });

  els.savedSelect.addEventListener('change', () => {
    const id = els.savedSelect.value;
    els.deleteSavedBtn.hidden = !id;
    if (!id) return;
    const item = listSavedProblems().find((x) => x.id === id);
    if (!item) return;
    state.activeSavedId = item.id;
    state.posMap = {};
    for (const n of item.spec.nodes || []) state.posMap[n.id] = { x: n.x, y: n.y };
    els.specInput.value = formatPlainSpec(item.spec);
    parseAndRenderPreview({ fit: true, syncControls: true });
  });

  els.deleteSavedBtn.addEventListener('click', () => {
    const id = els.savedSelect.value;
    if (!id) return;
    deleteProblem(id);
    state.activeSavedId = '';
    refreshSavedSelect();
    showToast('Đã xóa bài khỏi máy.');
  });

  const onControlEdit = () => {
    if (!state.spec) return;
    const next = structuredClone(state.spec);
    next.algorithm = els.algoSelect.value;
    next.directed = els.directedSelect.value === 'true';
    next.options = getSelectedOptions();
    updateAlgoDynamicUi(next.algorithm);
    applyFormSpecChange(next, { relayout: false });
  };
  [els.algoSelect, els.directedSelect, els.beamK, els.depthLimit, els.hOrder, els.dfsMode, els.astarTie, els.showClosed]
    .forEach((el) => el.addEventListener('change', onControlEdit));

  els.inputTabBtns.forEach((btn) => btn.addEventListener('click', () => {
    state.inputTab = btn.dataset.inputTab;
    els.inputTabBtns.forEach((b) => {
      const active = b.dataset.inputTab === state.inputTab;
      b.classList.toggle('active', active);
      b.setAttribute('aria-selected', String(active));
    });
    els.textPane.hidden = state.inputTab !== 'text';
    els.formPane.hidden = state.inputTab !== 'form';
    if (state.inputTab === 'form') renderFormEditor();
  }));

  els.specInput.addEventListener('input', () => {
    clearTimeout(state.parseTimer);
    state.parseTimer = setTimeout(() => parseAndRenderPreview({ fit: false, syncControls: true }), 160);
  });

  els.copyPromptBtn.addEventListener('click', () => {
    copyText(AI_PROMPT_TEMPLATE, 'Đã chép Prompt cho AI! Gửi kèm ảnh/file đề bài để trích xuất.');
  });

  // Đồng bộ Form từng dòng -> Văn bản UTT
  const syncEndpoints = () => {
    if (!state.spec) return;
    const next = structuredClone(state.spec);
    next.start = els.formStart.value.trim();
    next.goals = els.formGoals.value.split(/[,\s]+/).map((s) => s.trim()).filter(Boolean);
    applyFormSpecChange(next);
  };
  els.formStart.addEventListener('change', syncEndpoints);
  els.formGoals.addEventListener('change', syncEndpoints);

  els.addNodeBtn.addEventListener('click', () => {
    if (!state.spec) return;
    const next = structuredClone(state.spec);
    let idx = next.nodes.length + 1;
    let id = `V${idx}`;
    while (next.nodes.some((n) => n.id === id)) id = `V${++idx}`;
    next.nodes.push({ id, h: 0, x: 400, y: 240 });
    applyFormSpecChange(next);
    renderFormEditor();
  });

  els.addEdgeBtn.addEventListener('click', () => {
    if (!state.spec) return;
    const next = structuredClone(state.spec);
    const a = next.nodes[0]?.id || 'A';
    const b = next.nodes[1]?.id || next.nodes[0]?.id || 'B';
    const needsW = getAlgorithmMeta(next.algorithm)?.needsEdgeWeights || next.hasEdgeWeights;
    next.edges.push({ from: a, to: b, weight: needsW ? 1 : null });
    applyFormSpecChange(next);
    renderFormEditor();
  });

  els.formNodesList.addEventListener('change', (ev) => {
    const row = ev.target.closest('[data-node-idx]');
    if (!row || !state.spec) return;
    const idx = Number(row.dataset.nodeIdx);
    const field = ev.target.dataset.nodeField;
    const next = structuredClone(state.spec);
    const node = next.nodes[idx];
    if (!node) return;
    if (field === 'id') {
      const nextId = ev.target.value.trim();
      if (!nextId) return;
      const oldId = node.id;
      node.id = nextId;
      if (next.start === oldId) next.start = nextId;
      next.goals = next.goals.map((g) => (g === oldId ? nextId : g));
      next.edges.forEach((ed) => { if (ed.from === oldId) ed.from = nextId; if (ed.to === oldId) ed.to = nextId; });
      if (state.posMap[oldId]) { state.posMap[nextId] = state.posMap[oldId]; delete state.posMap[oldId]; }
    } else if (field === 'h') {
      node.h = ev.target.value === '' ? null : Number(ev.target.value);
    }
    applyFormSpecChange(next);
  });

  els.formNodesList.addEventListener('click', (ev) => {
    const btn = ev.target.closest('[data-remove-node]');
    if (!btn || !state.spec) return;
    const idx = Number(btn.dataset.removeNode);
    const next = structuredClone(state.spec);
    const removed = next.nodes.splice(idx, 1)[0];
    if (removed) next.edges = next.edges.filter((e) => e.from !== removed.id && e.to !== removed.id);
    applyFormSpecChange(next);
    renderFormEditor();
  });

  els.formEdgesList.addEventListener('change', (ev) => {
    const row = ev.target.closest('[data-edge-idx]');
    if (!row || !state.spec) return;
    const idx = Number(row.dataset.edgeIdx);
    const field = ev.target.dataset.edgeField;
    const next = structuredClone(state.spec);
    const ed = next.edges[idx];
    if (!ed) return;
    if (field === 'weight') ed.weight = ev.target.value === '' ? null : Number(ev.target.value);
    else ed[field] = ev.target.value.trim();
    applyFormSpecChange(next);
  });

  els.formEdgesList.addEventListener('click', (ev) => {
    const mv = ev.target.closest('[data-move-edge]');
    if (mv && state.spec) {
      const [idxStr, deltaStr] = mv.dataset.moveEdge.split(':');
      const idx = Number(idxStr), to = idx + Number(deltaStr);
      const next = structuredClone(state.spec);
      if (to >= 0 && to < next.edges.length) {
        [next.edges[idx], next.edges[to]] = [next.edges[to], next.edges[idx]];
        applyFormSpecChange(next);
        renderFormEditor();
      }
      return;
    }
    const rm = ev.target.closest('[data-remove-edge]');
    if (rm && state.spec) {
      const next = structuredClone(state.spec);
      next.edges.splice(Number(rm.dataset.removeEdge), 1);
      applyFormSpecChange(next);
      renderFormEditor();
    }
  });

  els.solveBtn.addEventListener('click', () => {
    parseAndRenderPreview({ fit: false, syncControls: false });
    if (!state.parsed?.ok) {
      showToast('Hãy sửa phần báo lỗi trước khi giải.');
      return;
    }
    solveAndEnterResult(state.parsed.spec);
  });

  els.backComposeBtn.addEventListener('click', () => setPhase('compose'));

  els.saveProblemBtn.addEventListener('click', () => {
    els.savePopover.hidden = !els.savePopover.hidden;
    if (!els.savePopover.hidden) {
      els.saveTitleInput.value = suggestProblemTitle(state.spec);
      els.saveTitleInput.focus();
    }
  });
  els.cancelSaveBtn.addEventListener('click', () => { els.savePopover.hidden = true; });
  els.confirmSaveBtn.addEventListener('click', () => {
    const saved = saveProblem({ id: state.activeSavedId || undefined, title: els.saveTitleInput.value, spec: state.spec });
    state.activeSavedId = saved.id;
    els.savePopover.hidden = true;
    refreshSavedSelect();
    showToast(`Đã lưu "${saved.title}" vào máy.`);
  });

  els.shareBtn.addEventListener('click', async () => {
    const hash = await encodeShareHash({ id: state.activeSavedId || undefined, title: suggestProblemTitle(state.spec), spec: state.spec });
    const url = `${location.origin}${location.pathname}${hash}`;
    await copyText(url, 'Đã chép link chia sẻ bài giải!');
  });

  els.copyMdBtn.addEventListener('click', () => copyText(buildMarkdownExport(), 'Đã chép bảng Markdown!'));

  els.saveSharedBtn.addEventListener('click', () => {
    const saved = saveProblem({ title: state.sharedProblem?.title, spec: state.spec });
    state.activeSavedId = saved.id;
    state.isSharedView = false;
    els.shareBanner.hidden = true;
    refreshSavedSelect();
    showToast(`Đã lưu "${saved.title}" vào máy bạn.`);
  });

  els.cloneSharedBtn.addEventListener('click', () => {
    els.specInput.value = formatPlainSpec(state.spec);
    state.isSharedView = false;
    setPhase('compose');
    showToast('Đã chuyển sang chế độ chỉnh sửa bài của riêng bạn.');
  });
  els.dismissBannerBtn.addEventListener('click', () => { els.shareBanner.hidden = true; });

  els.mobileTabBtns.forEach((btn) => btn.addEventListener('click', () => {
    state.mobilePane = btn.dataset.mobilePane;
    els.mobileTabBtns.forEach((b) => b.classList.toggle('active', b.dataset.mobilePane === state.mobilePane));
    els.graphPane.classList.toggle('utt-pane-hidden-mobile', state.mobilePane !== 'graph');
    els.tablePane.classList.toggle('utt-pane-hidden-mobile', state.mobilePane !== 'table');
    if (state.mobilePane === 'graph') solveCanvas?.fit();
  }));

  document.querySelectorAll('[data-zoom]').forEach((btn) => btn.addEventListener('click', () => {
    const [target, op] = btn.dataset.zoom.split('-');
    const canvas = target === 'preview' ? previewCanvas : solveCanvas;
    if (!canvas || !state.spec) return;
    if (op === 'in') canvas.zoomIn();
    else if (op === 'out') canvas.zoomOut();
    else if (op === 'fit') canvas.fit();
    else if (op === 'relayout') {
      state.posMap = {};
      state.spec = { ...state.spec, nodes: layoutLayered(state.spec, null) };
      for (const n of state.spec.nodes) state.posMap[n.id] = { x: n.x, y: n.y };
      canvas.setSpec(state.spec, { fit: true });
      if (target === 'solve') goToStep(state.stepIdx, { scrollRow: false });
      persistDraftIfEditable();
    }
  }));

  els.firstBtn.addEventListener('click', () => { stopPlayback(); goToStep(0); });
  els.prevBtn.addEventListener('click', () => { stopPlayback(); goToStep(state.stepIdx - 1); });
  els.nextBtn.addEventListener('click', () => { stopPlayback(); goToStep(state.stepIdx + 1); });
  els.lastBtn.addEventListener('click', () => { stopPlayback(); goToStep((state.result?.steps?.length || 1) - 1); });
  els.playBtn.addEventListener('click', togglePlayback);

  els.tableModeBtns.forEach((btn) => btn.addEventListener('click', () => {
    state.tableMode = btn.dataset.tableMode;
    els.tableModeBtns.forEach((b) => b.classList.toggle('active', b.dataset.tableMode === state.tableMode));
    renderTableRows();
  }));

  els.tableHead.addEventListener('click', (ev) => {
    const btn = ev.target.closest('[data-col-key]');
    if (btn) explainColumn(btn.dataset.colKey);
  });

  els.tableBody.addEventListener('click', (ev) => {
    const tr = ev.target.closest('tr[data-row-idx]');
    if (tr) explainRow(Number(tr.dataset.rowIdx));
  });

  els.summaryBar.addEventListener('click', explainSummary);
  els.summaryBar.addEventListener('keydown', (ev) => {
    if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); explainSummary(); }
  });

  els.drawerClose.addEventListener('click', closeDrawer);
  document.addEventListener('keydown', (ev) => {
    if (ev.key === 'Escape' && !els.drawer.hidden) closeDrawer();
  });
  window.addEventListener('hashchange', () => {
    if (location.hash.startsWith('#b=')) handleSharedHash(location.hash);
  });
}

async function handleSharedHash(hash) {
  if (!String(hash || '').startsWith('#b=')) return false;
  const decoded = await decodeShareHash(hash);
  if (decoded.ok) {
    els.specInput.value = formatPlainSpec(decoded.problem.spec);
    syncControlsFromSpec(decoded.problem.spec);
    solveAndEnterResult(decoded.problem.spec, { sharedProblem: decoded.problem });
    return true;
  }
  showToast(decoded.error);
  return false;
}

async function init() {
  const theme = initTheme();
  els.themeToggle.innerHTML = `<i class="fa-solid ${theme.name === 'dark' ? 'fa-sun' : 'fa-moon'}" aria-hidden="true"></i>`;

  previewCanvas = new UttGraphCanvas({
    canvas: els.previewCanvasEl,
    callbacks: {
      onNodeDragEnd: (id, x, y) => {
        state.posMap[id] = { x, y };
        const node = state.spec?.nodes?.find((n) => n.id === id);
        if (node) { node.x = x; node.y = y; }
        persistDraftIfEditable();
      },
    },
  });

  solveCanvas = new UttGraphCanvas({
    canvas: els.solveCanvasEl,
    callbacks: {
      onNodeClick: (id) => explainNode(id),
      onNodeDragEnd: (id, x, y) => {
        state.posMap[id] = { x, y };
        const node = state.spec?.nodes?.find((n) => n.id === id);
        if (node) { node.x = x; node.y = y; }
        persistDraftIfEditable();
      },
    },
  });

  populateSelects();
  refreshSavedSelect();
  bindEvents();

  if (await handleSharedHash(location.hash)) return;

  const draft = loadDraft();
  if (draft?.rawText) {
    state.posMap = draft.posMap || {};
    els.specInput.value = draft.rawText;
    parseAndRenderPreview({ fit: true, syncControls: true });
    return;
  }

  els.presetSelect.value = 'p6-ab-astar-bb';
  loadPresetById('p6-ab-astar-bb');
}

init();
