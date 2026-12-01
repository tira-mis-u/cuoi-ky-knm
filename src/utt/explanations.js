/**
 * Bộ giải thích sư phạm UTT (14 kịch bản E01–E14, 14 nhóm cột COLUMN_HINTS)
 * và các hàm chuẩn hóa số / thay số công thức theo quy chuẩn Mục 2B.
 */

export function fmtNum(n) {
  if (n === Infinity) return '+∞';
  if (n === -Infinity) return '-∞';
  if (n == null || Number.isNaN(Number(n))) return '—';
  const v = Number(Number(n).toPrecision(12));
  return Object.is(v, -0) || v === 0 ? '0' : String(v);
}

export function fmtCostExpr(kind, label, a, b, total) {
  if (kind === 'g0') return `g(${label}) = ${fmtNum(total)}`;
  if (kind === 'g') return `g(${label}) = ${fmtNum(a)} + ${fmtNum(b)} = ${fmtNum(total)}`;
  if (kind === 'f') return `f(${label}) = ${fmtNum(a)} + ${fmtNum(b)} = ${fmtNum(total)}`;
  if (kind === 'cut') return `Cắt (${fmtNum(a)} > ${fmtNum(b)})`;
  return '—';
}

function edgeWeight(spec, u, v) {
  const weights = [];
  for (const e of spec?.edges || []) {
    const match = (e.from === u && e.to === v) || (!spec?.directed && e.from === v && e.to === u);
    if (match && e.weight != null && Number.isFinite(Number(e.weight))) weights.push(Number(e.weight));
  }
  return weights.length ? Math.min(...weights) : null;
}

export function fmtPathSum(spec, pathIds) {
  if (!pathIds || !pathIds.length) return '—';
  if (pathIds.length === 1) {
    return spec?.hasEdgeWeights ? '0 (đỉnh đầu chính là đích)' : '0 bước (đỉnh đầu chính là đích)';
  }
  if (!spec?.hasEdgeWeights) {
    const steps = pathIds.length - 1;
    return `${steps} bước (${steps} cạnh)`;
  }
  const parts = [];
  let sum = 0;
  for (let i = 0; i < pathIds.length - 1; i++) {
    const w = edgeWeight(spec, pathIds[i], pathIds[i + 1]);
    if (w == null) return `${pathIds.length - 1} bước (thiếu trọng số cạnh)`;
    parts.push(fmtNum(w));
    sum += w;
  }
  return `${parts.join(' + ')} = ${fmtNum(sum)}`;
}

const hint = (title, meaning, examTip) => ({ title, meaning, examTip });

export const COLUMN_HINTS = {
  p: hint('p (Đỉnh đang xét)', 'Đỉnh vừa rút ra từ đầu OPEN ở lượt này (ký hiệu p trên slide BFS).', 'Cột p ghép lại là Thứ tự duyệt (TTD), KHÔNG phải đường nghiệm.'),
  u: hint('u (Đỉnh đang xét)', 'Đỉnh vừa rút từ đầu trái OPEN / L để kiểm tra đích và bung kề.', 'Không chép thẳng cột u làm đáp án; phải truy vết ngược theo đỉnh cha từ đích về đầu.'),
  s_col: hint('S (Đỉnh đang xét — Best-First)', 'Đỉnh có giá trị h tốt nhất vừa được rút ra khỏi OPEN trong Best-First.', 'Phân biệt cột S (thứ tự duyệt) với đường nghiệm cuối cùng.'),
  lay_u: hint('Lấy u (Leo đồi)', 'Đỉnh đứng đầu trái danh sách L vừa được rút ở bước hiện tại của Leo đồi.', 'Mỗi dòng luôn lấy phần tử đầu trái của L, không quay lại sắp cả L.'),
  ke_p: hint('Kề(p)', 'Các đỉnh nối trực tiếp từ p theo đúng thứ tự cạnh trong đề, bỏ đỉnh đã xét/đang chờ.', 'Giữ nguyên thứ tự từ trái sang phải như đề, không tự sắp theo ABC.'),
  ke_u: hint('Kề(u) / Kề u', 'Tập đỉnh đi ra trực tiếp từ u theo đúng thứ tự nhập đề (trừ đỉnh lặp theo luật thuật toán).', 'Gặp đỉnh cụt không có kề hợp lệ thì ghi rõ ∅.'),
  p_adj: hint('P (Kề của S — Best-First)', 'Tập các đỉnh kề mới của S kèm h(v) trước khi đưa vào OPEN.', 'Ghi đủ dạng Đỉnh(h) như D(6), E(8) để bước sau ghép và sắp OPEN không bị nhầm.'),
  muc: hint('Mức (Độ sâu)', 'Độ sâu của đỉnh tính từ gốc (quy ước đỉnh xuất phát ở mức 0).', 'Với DLS, khi u chạm mức = ℓ thì dừng, không mở rộng Kề(u).'),
  limit: hint('Giới hạn (ℓ)', 'Ngưỡng độ sâu tối đa cho phép trong từng lượt lặp của IDS (ℓ = 0, 1, 2, ...).', 'Mỗi lần tăng ℓ lên 1 phải xóa OPEN/CLOSED và duyệt lại từ đầu.'),
  ttd: hint('Thứ tự duyệt', 'Chuỗi các đỉnh đã lấy ra xét trong lượt lặp ứng với giới hạn ℓ hiện tại của IDS.', 'Bấm vào từng dòng để xem bảng chi tiết u | Mức | Kề(u) | OPEN.'),
  l1: hint('L1 (Kề xếp tăng h)', 'Danh sách con vừa sinh từ u, chỉ sắp xếp nội bộ nhóm con này theo h (Slide 106).', 'Đặt nguyên khối L1 lên ĐẦU trái của L, tuyệt đối không sắp lại phần đuôi L cũ.'),
  candidates: hint('Ứng viên theo h (Beam)', 'Toàn bộ con sinh từ nhóm Giữ lại mức trước, đã gộp trùng cùng mức và xếp theo h (Slide 113).', 'Nếu một đỉnh có nhiều cha cùng mức sinh ra, giữ bản theo cha đứng trước.'),
  kept: hint('Giữ lại (Beam k)', 'Tối đa k ứng viên tốt nhất từ cột Ứng viên theo h để mở rộng sang mức sau (Slide 113).', 'Các đỉnh nằm ngoài top k bị loại bỏ khỏi nhánh tìm kiếm chùm.'),
  g: hint('g(v) = g(u) + k(u,v)', 'Tổng chi phí thực tế tích lũy từ đỉnh xuất phát tới v đi qua u.', 'Luôn viết rõ phép cộng thay số 2 tầng như g(E₂) = 7 + 4 = 11.'),
  f: hint('f(v) = g(v) + h(v)', 'Tổng chi phí ước lượng đi qua v (g thực tế cộng h ước lượng tới đích).', 'Ghi đủ f(E₂) = 11 + 8 = 19; A* xếp cả L theo f, Nhánh–cận còn so f(u) > min.'),
  l_list: hint('L', 'Ở Leo đồi & A*, L là danh sách chờ chính (như OPEN). Ở Nhánh–cận (Slide 132), L là danh sách con mới sinh đã sắp theo f trước khi ghép đầu OPEN.', 'Phân biệt kỹ 2 vai trò của L giữa A* và Nhánh–cận kẻo ghép nhầm thứ tự.'),
  open: hint('OPEN', 'Danh sách biên đang chờ xét; phần tử đầu trái luôn được rút ở bước kế tiếp.', 'Ghi kèm (h) hoặc (f) sau tên đỉnh trên OPEN ở nhóm kinh nghiệm/tối ưu.'),
  closed: hint('CLOSED / Closed', 'Tập các đỉnh đã rút ra xử lý xong để tránh đi vòng lặp lại đỉnh cũ.', 'Nếu bảng yêu cầu cột CLOSED, chép lũy tiến từng đỉnh vừa xét ở mỗi dòng.'),
  min: hint('min (còn gọi cost)', 'Chi phí tốt nhất tới đích đã tìm thấy ở Nhánh–cận (Slide 128–132), khởi tạo +∞.', 'Gặp đích cập nhật min ← g(u) nếu g(u) ≤ min; chỉ cắt khi f(u) > min.'),
};

export function getColumnHint(colKey, algorithm) {
  if (colKey === 'l_list') {
    if (algorithm === 'branch-bound') {
      return hint(
        'L (Con mới sinh — Nhánh & Cận)',
        'Danh sách các đỉnh con vừa sinh từ u, sắp tăng dần theo f(v) trước khi ghép lên đầu OPEN (Slide 132).',
        'Đừng nhầm L ở Nhánh–cận với OPEN: ở đây L chỉ chứa con của bước hiện tại rồi mới gắn vào đầu trái OPEN.'
      );
    }
    return hint(
      algorithm === 'hill-climbing' ? 'L (sau khi ghép đầu)' : 'L (Danh sách chờ — A*)',
      'Danh sách chờ chính của thuật toán (tương đương OPEN); phần tử đầu trái được rút tiếp theo.',
      algorithm === 'hill-climbing'
        ? 'Ghép cả cụm L1 lên đầu L cũ mà không trộn sắp xếp với phần đuôi L cũ.'
        : 'Trong A*, sau khi thêm các đỉnh mới vào L phải sắp lại toàn bộ L theo f(v) tăng dần.'
    );
  }
  return COLUMN_HINTS[colKey] || hint(
    colKey || 'Cột bảng',
    'Cột ghi trạng thái trung gian của thuật toán tại từng bước chạy.',
    'Đối chiếu tiêu đề cột với bước đang chọn trên đồ thị để kiểm tra quy tắc đẩy/rút đỉnh.'
  );
}

export function buildStepExplain(scenarioId, ctx = {}) {
  const u = ctx.label || ctx.u || 'u';
  const list = ctx.listName || 'OPEN';
  const hOrder = ctx.heuristicOrder === 'max' ? 'h lớn nhất' : 'h nhỏ nhất';

  const map = {
    E01: {
      title: 'Khởi tạo danh sách chờ tại bước 0',
      whyPick: `Đưa đỉnh xuất phát ${u} vào danh sách chờ ban đầu (${list} = [${ctx.openText || u}]).`,
      updateAndCalc: ctx.calcText || `Chưa bung cạnh kề ở bước 0; ${ctx.f != null ? `g(${u}) = 0, f(${u}) = 0 + ${fmtNum(ctx.h)} = ${fmtNum(ctx.f)}` : `sẵn sàng rút ${u} ở bước 1`}.`,
      examTip: 'Bước 0 là bước đặt nền; nhớ khởi tạo thêm min = +∞ nếu giải Nhánh & Cận.',
      slideRef: 'Slide 101, 121, 129',
    },
    E02: {
      title: 'Đỉnh xuất phát trùng ngay đỉnh đích',
      whyPick: `Đỉnh đầu ${u} đã nằm sẵn trong tập đích (${ctx.goalsText || u}).`,
      updateAndCalc: 'Dừng tức thì ở bước 0, không cần mở rộng cạnh kề. Chi phí = 0 (0 bước).',
      examTip: 'Luôn kiểm tra s ∈ Đích ngay trước khi bung con để không vẽ thừa bước.',
      slideRef: 'Quy tắc điều kiện dừng',
    },
    E03: {
      title: `BFS rút đầu hàng đợi (FIFO): ${u}`,
      whyPick: `BFS luôn lấy đỉnh đứng đầu trái hàng đợi OPEN là ${u} để duyệt hết từng tầng.`,
      updateAndCalc: `Kề hợp lệ [${ctx.adjText || '∅'}] được đẩy ra CUỐI hàng đợi OPEN theo đúng thứ tự đề cho.`,
      examTip: 'Không đẩy con vào đầu trái như DFS và không tự sắp xếp lại kề theo ABC.',
      slideRef: 'Slide BFS X1..X7',
    },
    E04: {
      title: `DFS rút đỉnh ngăn xếp (LIFO): ${u}`,
      whyPick: `DFS lấy phần tử đầu trái OPEN là ${u} để đi sâu hết một nhánh trước khi quay lui.`,
      updateAndCalc: `Kề hợp lệ [${ctx.adjText || '∅'}] được chèn lên ĐẦU trái OPEN theo đúng thứ tự từ trái sang phải.`,
      examTip: 'Nếu lọc lặp khi lấy khỏi OPEN (Slide 30), có thể gặp bản sao cũ đã nằm trong CLOSED và bỏ qua.',
      slideRef: 'Slide 30 (DFS S→G)',
    },
    E05: {
      title: `Chạm ngưỡng độ sâu ℓ = ${fmtNum(ctx.limit)} tại ${u}`,
      whyPick: `Rút ${u} ở mức ${fmtNum(ctx.depth)}, độ sâu đã chạm đúng giới hạn ℓ = ${fmtNum(ctx.limit)}.`,
      updateAndCalc: `Không mở rộng Kề(${u}); đặt cờ cắt ngưỡng (cutoffOccurred = true) để IDS biết đường tăng ℓ.`,
      examTip: `Dừng bung con ở mức ℓ nhưng vẫn phải kiểm tra chính ${u} có phải đích hay không trước đó.`,
      slideRef: 'Slide 78 (DLS)',
    },
    E06: {
      title: `IDS tăng giới hạn sang ℓ = ${fmtNum(ctx.limit)}`,
      whyPick: `Ở lượt ℓ = ${fmtNum((ctx.limit ?? 1) - 1)} chưa thấy đích nhưng vẫn còn nhánh bị cắt bởi ngưỡng ℓ.`,
      updateAndCalc: `Xóa sạch OPEN/CLOSED cũ, chạy lại từ đầu với giới hạn ℓ = ${fmtNum(ctx.limit)}.`,
      examTip: 'IDS chấp nhận duyệt lại tầng trên để giữ bộ nhớ gọn O(b·ℓ) và vẫn tìm được đích gần nhất.',
      slideRef: 'Slide 81 (IDS)',
    },
    E07: {
      title: `Best-First chọn đỉnh tốt nhất toàn cục: ${u}`,
      whyPick: `Trên toàn bộ OPEN hiện tại, ${u} có ${hOrder} (${fmtNum(ctx.h)}) nên được rút trước.`,
      updateAndCalc: `Gom kề mới vào P = [${ctx.adjText || '∅'}], xen vào OPEN rồi sắp lại TOÀN BỘ OPEN theo ${hOrder}.`,
      examTip: 'Khác Leo đồi: Best-First sắp lại cả OPEN nên có thể nhảy sang nhánh khác tốt hơn.',
      slideRef: 'Slide 101, 109',
    },
    E08: {
      title: `Leo đồi chỉ sắp cục bộ L1 tại ${u}`,
      whyPick: `Lấy phần tử đầu trái của L là ${u} (h = ${fmtNum(ctx.h)}).`,
      updateAndCalc: `Sắp các con của ${u} thành L1 = [${ctx.l1Text || '∅'}], rồi ghép nguyên cụm L1 lên ĐẦU L (không sắp đuôi L cũ).`,
      examTip: 'Vì chỉ xếp cục bộ L1 nên dễ kẹt tối ưu cục bộ hoặc đi vòng nếu thiếu CLOSED.',
      slideRef: 'Slide 106 (Leo đồi)',
    },
    E09: {
      title: `Beam (k = ${fmtNum(ctx.k)}) lọc mức ${fmtNum(ctx.depth)}`,
      whyPick: `Mở rộng toàn bộ nhóm Giữ lại mức trước để gom con vào cột Ứng viên theo h.`,
      updateAndCalc: `Giữ lại top ${fmtNum(ctx.k)}: [${ctx.keptText || '∅'}]; loại các ứng viên ngoài top k${ctx.droppedText ? `: ${ctx.droppedText}` : ''}.`,
      examTip: 'Nhớ gộp đỉnh trùng cùng một mức (ưu tiên cha đứng trước) rồi mới cắt lấy đúng k đỉnh.',
      slideRef: 'Slide 112–113 (Beam Search)',
    },
    E10: {
      title: `A* mở rộng ${u} với f(${u}) = ${fmtNum(ctx.f)}`,
      whyPick: `${u} đang có tổng ước lượng f nhỏ nhất trên L (${ctx.calcText || `f(${u}) = ${fmtNum(ctx.g)} + ${fmtNum(ctx.h)} = ${fmtNum(ctx.f)}`}).`,
      updateAndCalc: `${ctx.adjCalcText || `Tính g(v) = g(${u}) + k(${u},v) và f(v) = g(v) + h(v) cho từng kề`}, rồi xếp lại toàn bộ L theo f tăng dần.`,
      examTip: 'Giữ nguyên cả các bản sao như E₁, E₂ trên L để người chấm thấy rõ mọi ứng viên.',
      slideRef: 'Slide 121–126 (A*)',
    },
    E11: {
      title: `Nhánh & Cận gặp đích ${u}: cập nhật min`,
      whyPick: `Rút được đích ${u} với f(${u}) = ${fmtNum(ctx.f)} ≤ min hiện tại (${fmtNum(ctx.oldMin ?? Infinity)}).`,
      updateAndCalc: `Cập nhật kỷ lục min ← g(${u}) = ${fmtNum(ctx.newMin)}${ctx.h === 0 ? ` (= f(${u}) vì h(đích) = 0)` : ''}, chưa dừng ngay mà quay lại kiểm tra đầu OPEN.`,
      examTip: 'Đừng dừng ngay như A*: Nhánh & Cận chỉ dừng khi OPEN = ∅ hoặc gặp f(u) > min.',
      slideRef: 'Slide 129 bước 4, Slide 132',
    },
    E12: {
      title: `Cắt tỉa nhánh tại ${u}: ${fmtCostExpr('cut', u, ctx.f, ctx.min)}`,
      whyPick: `Đỉnh ${u} vừa rút từ đầu OPEN có f(${u}) = ${fmtNum(ctx.f)} > min = ${fmtNum(ctx.min)}.`,
      updateAndCalc: `Vì k ≥ 0 và h chấp nhận được, mọi nhánh qua ${u} đều có chi phí ≥ ${fmtNum(ctx.f)} > ${fmtNum(ctx.min)} → cắt bỏ ngay.`,
      examTip: 'Dùng dấu > nghiêm ngặt (f(u) = min không cắt). Lưu ý hình vẽ Slide 128 gạch nhầm ô 9 dù lúc đó min chưa bằng 9.',
      slideRef: 'Slide 128, 129 bước 5, 130, 132',
    },
    E13: {
      title: `Bỏ qua nhánh cụt / đã thăm tại ${u}`,
      whyPick: `Rút ${u} nhưng Kề(${u}) = ∅ hoặc mọi đỉnh kề đều đã có trong đường đi / CLOSED.`,
      updateAndCalc: `Không thêm phần tử mới vào ${list}; tiếp tục rút phần tử kế tiếp ở đầu trái ${list}.`,
      examTip: 'Ghi rõ ∅ ở cột Kề và — ở cột g, f để bảng sạch, không gây hiểu nhầm bỏ sót.',
      slideRef: 'Quy chuẩn trình bày UTT',
    },
    E14: {
      title: `Hết ${list} (= ∅), kết thúc tìm kiếm`,
      whyPick: `Danh sách chờ ${list} đã rỗng (hoặc mọi nhánh còn lại đã bị cắt/chặn bởi ℓ).`,
      updateAndCalc: ctx.found ? `Kết thúc và chốt nghiệm tốt nhất đã lưu với min = ${fmtNum(ctx.min)}.` : 'Không còn nhánh khả dĩ; kết luận không có đường đi tới đích.',
      examTip: 'Với Nhánh & Cận, nhớ kiểm tra lại giá trị min trước khi kết luận vô nghiệm.',
      slideRef: 'Slide 78, 129, 132',
    },
  };

  return { scenarioId, ...(map[scenarioId] || map.E13) };
}

export function buildNodeExplain(nodeId, spec, result, stepIdx) {
  const node = spec?.nodes?.find((n) => n.id === nodeId);
  const isGoal = Boolean(spec?.goals?.includes(nodeId));
  const isStart = spec?.start === nodeId;
  const step = result?.steps?.[stepIdx] || null;

  let status = isGoal ? 'Đích (chưa xét)' : 'Chưa xét';
  if (step) {
    if (step.prunedIds?.includes(nodeId)) status = 'Bị cắt tỉa';
    else if (step.activeNode === nodeId) status = isGoal ? 'Đích (đang xét ở bước này)' : 'Đang xét ở bước này';
    else if (step.closedIds?.includes(nodeId)) status = isGoal ? 'Đích (đã xét)' : 'Đã xét xong';
    else if (step.openIds?.includes(nodeId)) status = isGoal ? 'Đích (đang mở trong OPEN/L)' : 'Đang mở trong OPEN/L';
  }

  const seen = new Set();
  const paths = [];
  const limit = step ? stepIdx : (result?.steps?.length ?? 0) - 1;
  for (let i = 0; i <= limit; i++) {
    const s = result?.steps?.[i];
    if (!s?.pathIds?.length || s.pathIds[s.pathIds.length - 1] !== nodeId) continue;
    const text = s.pathIds.join(' → ');
    if (seen.has(text)) continue;
    seen.add(text);
    const label = s.activeLabel || nodeId;
    paths.push(label !== nodeId ? `${label}: ${text}` : text);
  }
  if (!paths.length && isStart) paths.push(nodeId);

  const roleTag = isStart && isGoal ? 'Đầu & Đích' : isStart ? 'Đỉnh xuất phát' : isGoal ? 'Đỉnh đích' : 'Đỉnh trung gian';
  return {
    title: `Đỉnh ${nodeId} (${roleTag})`,
    status,
    hText: spec?.hasHeuristic && node?.h != null ? `h(${nodeId}) = ${fmtNum(node.h)}` : 'Không dùng trọng số đỉnh h(u)',
    paths,
    examTip: paths.length > 1
      ? 'Đỉnh này có nhiều đường tới khác nhau (E₁, E₂...); luôn đối chiếu đúng đỉnh cha của từng bản sao.'
      : 'Theo dõi màu đỉnh và đường đi hiện tại để phân biệt đỉnh đang mở với đỉnh đã chốt.',
  };
}

export function buildSummaryExplain(spec, result) {
  const s = result?.summary || {};
  const path = s.solutionPath || [];
  const pathText = path.length ? path.join(' → ') : 'Chưa có đường nghiệm';
  const costText = s.pathCostExpr || fmtPathSum(spec, path);

  return {
    title: s.found ? `Cách kiểm tra nghiệm: ${pathText}` : 'Giải thích kết quả không tìm thấy đường đi',
    traceBackTip: s.found
      ? `Truy vết ngược từ đích ${path[path.length - 1]} lần theo con trỏ cha về ${spec?.start || path[0]} để được ${pathText}. Tuyệt đối không chép cột Thứ tự duyệt (u) làm đường đi.`
      : 'Danh sách chờ đã cạn (hoặc bị giới hạn ℓ chặn hết nhánh) mà không gặp đỉnh đích nào.',
    costCheck: spec?.hasEdgeWeights
      ? `Cộng lại từng cạnh trên đường nghiệm: ${costText}.`
      : `Đồ thị không có trọng số cạnh k(u,v) nên chỉ tính theo số bước: ${costText}.`,
    visitVsPathNote: s.visitOrder?.length ? `Thứ tự duyệt (${s.visitOrder.length} bước): ${s.visitOrder.join(' → ')}.` : '',
    admissibilityNote: s.admissibilityNote || '',
  };
}
