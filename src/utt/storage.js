/**
 * Lưu trữ localStorage (nháp + kho bài đã lưu), Prompt AI tổng quát và chia sẻ URL #b=...
 */

export const DRAFT_KEY = 'utt_draft_v1';
export const SAVED_KEY = 'utt_saved_v1';

export const AI_PROMPT_TEMPLATE = `Đọc đồ thị từ ảnh / file / đề bài gửi kèm và CHỈ xuất ra đúng 1 khối văn bản theo khuôn sau (không lời mở đầu, không giải thích):

Thuật toán: <BFS | DFS | DLS | IDS | Best-First | Leo đồi | Beam | A* | Nhánh-cận — bỏ dòng này nếu đề không nêu>
Loại: <Có hướng | Vô hướng>
Đầu: <tên đỉnh bắt đầu>
Đích: <tên đỉnh đích, nhiều đích cách nhau dấu phẩy — bỏ trống nếu chỉ duyệt toàn bộ>
Tham số: <k=2 hoặc l=1 — bỏ dòng này nếu không có>
Đỉnh: <A(14), B(0), ... — chỉ ghi nếu đề có trọng số đỉnh h(u), bỏ dòng này nếu không có>
Cạnh:
<u -> v:w, v2:w2 (có hướng) hoặc u - v:w (vô hướng); bỏ :w nếu cạnh không có chi phí>

Quy tắc bắt buộc:
1. Số nằm trong/sát nút là trọng số đỉnh h(u) → ghi ở mục Đỉnh. Số nằm trên đường nối/mũi tên là chi phí cạnh k(u,v) → ghi sau dấu : ở mục Cạnh.
2. Nhìn kỹ đầu mũi tên: ghi đúng chiều u -> v; nếu vô hướng chỉ ghi mỗi cạnh 1 lần.
3. Giữ nguyên thứ tự đỉnh kề từ trái sang phải (hoặc trên xuống dưới) như đề, KHÔNG tự sắp xếp theo ABC.
4. Không tự bịa số, không đổi tên đỉnh. Nếu ảnh/file có chỗ mờ chưa chắc chắn, liệt kê ngắn sau dòng "Ghi chú:" ở cuối khối để tôi kiểm tra lại.`;

const ALGO_SHORT = {
  bfs: 'BFS',
  dfs: 'DFS',
  dls: 'DLS',
  ids: 'IDS',
  'best-first': 'Best-First',
  'hill-climbing': 'Leo đồi',
  beam: 'Beam',
  astar: 'A*',
  'branch-bound': 'Nhánh–cận',
};

export function generateProblemId() {
  return `utt-${Math.random().toString(36).slice(2, 8)}`;
}

export function suggestProblemTitle(spec) {
  const start = spec?.start || '?';
  const goals = Array.isArray(spec?.goals) && spec.goals.length ? spec.goals.join(',') : 'Toàn đồ thị';
  const algo = ALGO_SHORT[spec?.algorithm] || spec?.algorithm || 'TTNT';
  return `${start} → ${goals} · ${algo}`;
}

function resolveStore(store) {
  if (store !== undefined) return store;
  try {
    return globalThis.localStorage || null;
  } catch {
    return null;
  }
}

function safeReadJson(store, key, fallback) {
  const s = resolveStore(store);
  if (!s) return fallback;
  try {
    const raw = s.getItem(key);
    return raw ? JSON.parse(raw) : fallback;
  } catch {
    return fallback;
  }
}

function safeWriteJson(store, key, value) {
  const s = resolveStore(store);
  if (!s) return false;
  try {
    s.setItem(key, JSON.stringify(value));
    return true;
  } catch {
    return false;
  }
}

export function loadDraft(store) {
  const data = safeReadJson(store, DRAFT_KEY, null);
  return data && typeof data === 'object' ? data : null;
}

export function saveDraft(draft, store) {
  return safeWriteJson(store, DRAFT_KEY, { ...draft, updatedAt: Date.now() });
}

export function clearDraft(store) {
  const s = resolveStore(store);
  if (!s) return;
  try {
    s.removeItem(DRAFT_KEY);
  } catch {
    // Bỏ qua khi localStorage bị khóa
  }
}

export function listSavedProblems(store) {
  const list = safeReadJson(store, SAVED_KEY, []);
  if (!Array.isArray(list)) return [];
  return [...list].sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
}

export function saveProblem(entry, store) {
  const list = listSavedProblems(store);
  const id = entry.id && /^[a-z0-9_-]+$/i.test(entry.id) ? entry.id.toLowerCase() : generateProblemId();
  const title = (entry.title || '').trim() || suggestProblemTitle(entry.spec);
  const saved = {
    id,
    title,
    updatedAt: Date.now(),
    spec: structuredClone(entry.spec),
  };
  const next = [saved, ...list.filter((item) => item.id !== id)];
  safeWriteJson(store, SAVED_KEY, next);
  return saved;
}

export function renameProblem(id, newTitle, store) {
  const clean = String(newTitle || '').trim();
  if (!clean) return false;
  const list = listSavedProblems(store);
  const idx = list.findIndex((item) => item.id === id);
  if (idx === -1) return false;
  list[idx] = { ...list[idx], title: clean, updatedAt: Date.now() };
  return safeWriteJson(store, SAVED_KEY, list);
}

export function deleteProblem(id, store) {
  const list = listSavedProblems(store);
  const next = list.filter((item) => item.id !== id);
  if (next.length === list.length) return false;
  return safeWriteJson(store, SAVED_KEY, next);
}

function toBase64Url(bytes) {
  let bin = '';
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function fromBase64Url(str) {
  const pad = str.length % 4 === 0 ? '' : '='.repeat(4 - (str.length % 4));
  const b64 = str.replace(/-/g, '+').replace(/_/g, '/') + pad;
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

async function pipeBytes(bytes, StreamCtor) {
  const cs = new StreamCtor('deflate-raw');
  const writer = cs.writable.getWriter();
  writer.write(bytes).catch(() => {});
  writer.close().catch(() => {});
  const buf = await new Response(cs.readable).arrayBuffer();
  return new Uint8Array(buf);
}

function compactSpecForShare(spec) {
  return {
    ...spec,
    nodes: (spec.nodes || []).map((n) => ({
      ...n,
      x: Math.round(n.x || 0),
      y: Math.round(n.y || 0),
    })),
  };
}

/**
 * Đóng gói bài giải thành URL hash tự chứa (#b=<id>.z.<payload> hoặc #b=<id>.u.<payload>).
 */
export async function encodeShareHash(problem, { forceUncompressed = false } = {}) {
  const id = (problem?.id || generateProblemId()).toLowerCase().replace(/[^a-z0-9_-]/g, '');
  const payload = {
    id,
    title: problem?.title || suggestProblemTitle(problem?.spec),
    updatedAt: problem?.updatedAt || Date.now(),
    spec: compactSpecForShare(problem.spec),
  };
  const rawBytes = new TextEncoder().encode(JSON.stringify(payload));

  if (!forceUncompressed && typeof CompressionStream === 'function' && typeof Response === 'function') {
    try {
      const zipped = await pipeBytes(rawBytes, CompressionStream);
      if (zipped.length < rawBytes.length) {
        return `#b=${id}.z.${toBase64Url(zipped)}`;
      }
    } catch {
      // Rơi về định dạng .u. khi trình duyệt không hỗ trợ deflate-raw
    }
  }
  return `#b=${id}.u.${toBase64Url(rawBytes)}`;
}

/**
 * Giải mã URL hash chia sẻ (#b=...), luôn an toàn và không crash khi link bị cắt dở.
 */
export async function decodeShareHash(hash) {
  const clean = String(hash || '').trim().replace(/^#/, '');
  const match = /^b=([a-z0-9_-]+)\.(z|u)\.([A-Za-z0-9_-]+)$/i.exec(clean);
  if (!match) {
    return { ok: false, error: 'Đường dẫn bài giải không đúng định dạng hoặc đã bị cắt thiếu ký tự.' };
  }

  const [, id, mode, data] = match;
  try {
    const raw = fromBase64Url(data);
    let jsonBytes = raw;
    if (mode.toLowerCase() === 'z') {
      if (typeof DecompressionStream !== 'function' || typeof Response !== 'function') {
        return { ok: false, error: 'Trình duyệt hiện tại chưa hỗ trợ giải nén link chia sẻ (.z.).' };
      }
      jsonBytes = await pipeBytes(raw, DecompressionStream);
    }
    const parsed = JSON.parse(new TextDecoder().decode(jsonBytes));
    const spec = parsed?.spec;
    if (!spec || typeof spec.algorithm !== 'string' || !Array.isArray(spec.nodes) || !Array.isArray(spec.edges)) {
      return { ok: false, error: 'Dữ liệu đồ thị trong link chia sẻ không hợp lệ hoặc bị hỏng.' };
    }
    return {
      ok: true,
      problem: {
        id: parsed.id || id,
        title: parsed.title || suggestProblemTitle(spec),
        updatedAt: parsed.updatedAt || Date.now(),
        spec,
      },
    };
  } catch {
    return { ok: false, error: 'Không thể giải mã link chia sẻ — hãy nhờ người gửi copy lại đủ đường link.' };
  }
}
