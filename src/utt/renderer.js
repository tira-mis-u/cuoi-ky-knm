import Graph from '../graph/Graph.js';
import Camera from '../camera/Camera.js';
import GraphInteraction from '../interaction/GraphInteraction.js';
import { THEMES, currentTheme } from '../ui/tokens.js';

const FONT = '"IBM Plex Mono", "SFMono-Regular", Menlo, Consolas, monospace';
const HALF_H = 19;
const MIN_HALF_W = 32;

const PALETTE_OVERRIDES = {
  dark: {
    openFill: '#24344f', openStroke: '#5b7fb0', closedFill: '#2c4c37', closedStroke: '#4a7c59', closedText: '#f0fdf4',
    activeFill: '#e89e3b', activeStroke: '#fde68a', activeText: '#16120a',
    prunedFill: '#2b1c1b', prunedStroke: '#e87a5d', prunedSlash: 'rgba(232,122,93,0.44)', prunedText: '#f3c4b6',
    goalFill: '#1f6f43', goalStroke: '#6ee7b7', goalText: '#ffffff', startAccent: '#55c4dd',
    pathFill: '#163640', pathStroke: '#55c4dd', selectedStroke: '#ffffff',
    edge: '#354056', edgeVisited: '#52627e', edgeActive: '#e89e3b', edgePath: '#55c4dd', edgePruned: '#e87a5d',
  },
  light: {
    openFill: '#e8f0fe', openStroke: '#2f6fe4', closedFill: '#d7ecdd', closedStroke: '#3d7c52', closedText: '#143521',
    activeFill: '#d97706', activeStroke: '#92400e', activeText: '#16120a',
    prunedFill: '#fdeceb', prunedStroke: '#c23b2e', prunedSlash: 'rgba(194,59,46,0.36)', prunedText: '#7f1d1d',
    goalFill: '#2e7d4f', goalStroke: '#14532d', goalText: '#ffffff', startAccent: '#0e7490',
    pathFill: '#dcf2f7', pathStroke: '#0e7490', selectedStroke: '#111827',
    edge: '#b7c0cf', edgeVisited: '#7b889e', edgeActive: '#d97706', edgePath: '#0e7490', edgePruned: '#c23b2e',
  },
};

function getPalette(name) {
  const k = name === 'light' ? 'light' : 'dark';
  const t = THEMES[k];
  return {
    bg: t.ui['canvas-bg'], grid: t.viz.grid, card: t.ui.card, cardFg: t.ui['card-foreground'],
    border: t.ui['border-strong'], text: t.ui.foreground,
    unvisitedFill: t.viz.unvisitedFill, unvisitedStroke: t.viz.unvisitedStroke,
    ...PALETTE_OVERRIDES[k],
  };
}

const emptyStep = () => ({
  activeNode: null, activeEdge: null, openIds: new Set(), closedIds: new Set(),
  prunedIds: new Set(), prunedEdges: [], pathIds: new Set(), pathEdgeKeys: new Set(),
});

const nodeText = (n) => (n.metadata?.hasHeuristic && n.metadata?.h != null ? `${n.label || n.id}(${n.metadata.h})` : (n.label || n.id));
const nodeHalfW = (n) => (Number.isFinite(n.metadata?.halfW) ? n.metadata.halfW : Math.max(MIN_HALF_W, Math.ceil(nodeText(n).length * 4.5 + 14)));

function clipToBox(cx, cy, dx, dy, hw, hh, gap = 2) {
  const tx = Math.abs(dx) > 1e-6 ? (hw + gap) / Math.abs(dx) : Infinity;
  const ty = Math.abs(dy) > 1e-6 ? (hh + gap) / Math.abs(dy) : Infinity;
  const t = Math.min(tx, ty);
  return { x: cx + dx * t, y: cy + dy * t };
}

function roundRect(ctx, x, y, w, h, r) {
  const rad = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  if (ctx.roundRect) { ctx.roundRect(x, y, w, h, rad); return; }
  ctx.moveTo(x + rad, y);
  ctx.arcTo(x + w, y, x + w, y + h, rad);
  ctx.arcTo(x + w, y + h, x, y + h, rad);
  ctx.arcTo(x, y + h, x, y, rad);
  ctx.arcTo(x, y, x + w, y, rad);
  ctx.closePath();
}

function edgeMatches(edge, ref) {
  if (!ref) return false;
  if (typeof ref === 'string') {
    if (edge.id === ref) return true;
    const m = /^(.+?)(?:->|-)(.+)$/.exec(ref);
    return m ? (edge.directed ? edge.from === m[1] && edge.to === m[2] : edge.connects(m[1], m[2])) : false;
  }
  if (typeof ref === 'object' && ref.from != null && ref.to != null) {
    return edge.directed ? edge.from === String(ref.from) && edge.to === String(ref.to) : edge.connects(ref.from, ref.to);
  }
  return false;
}

/** Hit-testing hộp chữ nhật bo góc, tách biệt click chọn đỉnh và kéo-thả. */
export class UttInteraction extends GraphInteraction {
  _bind() {
    this._ac = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const sig = this._ac?.signal;
    const on = (ev, fn, extra) => this.canvas.addEventListener(ev, fn, sig ? { ...extra, signal: sig } : extra);
    on('pointerdown', (e) => this._onDown(e));
    on('pointermove', (e) => this._onMove(e));
    on('pointerup', (e) => this._onUp(e));
    on('pointercancel', (e) => this._onUp(e));
    on('wheel', (e) => this._onWheel(e), { passive: false });
    on('pointerleave', () => { if (!this._drag) { this.hovered = null; this._updateCursor(); } });
  }

  _nodeAt(w) {
    const pad = 8 / this.camera.zoom, halfH = HALF_H + pad;
    let best = null, bestD = Infinity;
    for (const n of this.graph.getNodes()) {
      const dx = Math.abs(w.x - n.x), dy = Math.abs(w.y - n.y);
      if (dx <= nodeHalfW(n) + pad && dy <= halfH) {
        const d = Math.hypot(dx, dy);
        if (d < bestD) { bestD = d; best = n; }
      }
    }
    return best;
  }

  _onUp(e) {
    if (!this._drag) return;
    const drag = this._drag;
    this._drag = null;
    this.dragging = false;
    if (drag.type === 'node') {
      const node = this.graph.getNode(drag.id);
      if (!drag.moved && e.type !== 'pointercancel') this.cb.onNodeClick?.(drag.id);
      else if (drag.moved && node) this.cb.onNodeDragEnd?.(drag.id, node.x, node.y);
    } else if (drag.type === 'pan' && !drag.moved && e.type !== 'pointercancel') {
      this.cb.onCanvasClick?.(this._worldFromScreen(this._pos(e)));
    }
    this._updateCursor();
  }

  destroy() { this._ac?.abort(); this._ac = null; }
}

/** Canvas 2D renderer + camera + interaction chuẩn slide UTT. */
export class UttGraphCanvas {
  constructor({ canvas, callbacks = {} }) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.cb = callbacks;
    this.canvas.style.touchAction = 'none';
    this.camera = new Camera({ width: canvas.clientWidth || 800, height: canvas.clientHeight || 520 });
    this.graph = new Graph({ directed: true });
    this.spec = null;
    this.selectedId = null;
    this.stepState = emptyStep();
    this.palette = getPalette(currentTheme());

    const wrap = (fn, sel) => (...args) => {
      if (sel !== undefined) this.selectedId = sel === true ? args[0] : sel;
      this.render();
      fn?.(...args);
    };
    this.interaction = new UttInteraction({
      canvas, camera: this.camera, graph: this.graph, draggableNodes: true,
      callbacks: {
        onNodeSelect: wrap(callbacks.onNodeSelect, true),
        onNodeClick: wrap(callbacks.onNodeClick, true),
        onNodeMoved: wrap(callbacks.onNodeMoved),
        onNodeDragEnd: wrap(callbacks.onNodeDragEnd),
        onCanvasClick: wrap(callbacks.onCanvasClick, null),
        onViewChanged: wrap(callbacks.onViewChanged),
      },
    });

    this._needsFit = false;
    this._resize();
    if (typeof ResizeObserver !== 'undefined') {
      this._ro = new ResizeObserver(() => {
        this._resize();
        if (this._needsFit && this.camera.width >= 120 && this.graph.nodeCount > 0) {
          this._needsFit = false;
          this.camera.fitGraph(this.graph.getNodes(), 70);
        }
        this.render();
      });
      this._ro.observe(this.canvas.parentElement || this.canvas);
    }
  }

  _resize() {
    const rect = (this.canvas.parentElement || this.canvas).getBoundingClientRect();
    const w = Math.max(60, Math.floor(rect.width || this.canvas.clientWidth || 800));
    const h = Math.max(60, Math.floor(rect.height || this.canvas.clientHeight || 520));
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const bw = Math.floor(w * dpr), bh = Math.floor(h * dpr);
    if (this.canvas.width !== bw || this.canvas.height !== bh) { this.canvas.width = bw; this.canvas.height = bh; }
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    this.camera.resize(w, h);
  }

  setSpec(spec, { fit = true } = {}) {
    this.spec = spec || null;
    this.graph.directed = Boolean(spec?.directed);
    this.graph.clear();
    this.ctx.font = `600 13.5px ${FONT}`;
    for (const n of spec?.nodes || []) {
      const x = Number.isFinite(n.x) ? n.x : 0, y = Number.isFinite(n.y) ? n.y : 0;
      const h = n.h ?? null, hasHeuristic = Boolean(spec?.hasHeuristic && h != null);
      const halfW = Math.max(MIN_HALF_W, Math.ceil(this.ctx.measureText(hasHeuristic ? `${n.label || n.id}(${h})` : (n.label || n.id)).width / 2 + 14));
      this.graph.addNode({ id: n.id, label: n.label || n.id, x, y, metadata: { h, x, y, hasHeuristic, halfW } });
    }
    for (let i = 0; i < (spec?.edges || []).length; i++) {
      const e = spec.edges[i];
      if (!this.graph.hasNode(e.from) || !this.graph.hasNode(e.to)) continue;
      this.graph.addEdge({ id: e.id || `e${i}-${e.from}-${e.to}`, from: e.from, to: e.to, directed: Boolean(spec?.directed), weight: e.weight ?? 1, metadata: { rawWeight: e.weight ?? null } });
    }
    if (this.selectedId && !this.graph.hasNode(this.selectedId)) this.selectedId = null;
    this.interaction.select(this.selectedId);
    const rectW = (this.canvas.parentElement || this.canvas).getBoundingClientRect().width;
    this._needsFit = Boolean(fit && rectW < 120);
    if (fit) this.camera.fitGraph(this.graph.getNodes(), 70);
    this.render();
  }

  setStep(step, summary = null) {
    if (!step && !summary) { this.stepState = emptyStep(); this.render(); return; }
    const pathArr = [...(step?.pathIds || summary?.pathIds || [])].map(String);
    const pathEdgeKeys = new Set();
    for (let i = 0; i < pathArr.length - 1; i++) pathEdgeKeys.add(`${pathArr[i]}\0${pathArr[i + 1]}`);
    this.stepState = {
      activeNode: step?.activeNode != null ? String(step.activeNode) : null,
      activeEdge: step?.activeEdge ?? null,
      openIds: new Set([...(step?.openIds || [])].map(String)),
      closedIds: new Set([...(step?.closedIds || [])].map(String)),
      prunedIds: new Set([...(step?.prunedIds || [])].map(String)),
      prunedEdges: [...(step?.prunedEdges || [])],
      pathIds: new Set(pathArr),
      pathEdgeKeys,
    };
    this.render();
  }

  setSelectedNode(id) { this.selectedId = id != null ? String(id) : null; this.interaction.select(this.selectedId); this.render(); }

  applyThemePalette() {
    const domTheme = typeof document !== 'undefined' ? document.documentElement?.dataset?.theme : null;
    this.palette = getPalette(domTheme || currentTheme());
    this.render();
  }

  zoomIn() { this.camera.zoomAt(this.camera.width / 2, this.camera.height / 2, 1.2); this.render(); }
  zoomOut() { this.camera.zoomAt(this.camera.width / 2, this.camera.height / 2, 1 / 1.2); this.render(); }
  fit() { this.camera.fitGraph(this.graph.getNodes(), 70); this.render(); }
  destroy() { this._ro?.disconnect(); this._ro = null; this.interaction.destroy(); }

  getPosMap() {
    const map = {};
    for (const n of this.graph.getNodes()) map[n.id] = { x: Math.round(n.x), y: Math.round(n.y) };
    return map;
  }

  render() {
    const { ctx, camera, palette } = this, w = camera.width, h = camera.height;
    ctx.fillStyle = palette.bg;
    ctx.fillRect(0, 0, w, h);
    this._drawGrid(ctx, camera, w, h);

    const edges = this.graph.getEdges();
    const directedPairs = new Set(edges.filter((e) => e.directed && e.from !== e.to).map((e) => `${e.from}\0${e.to}`));
    const layouts = [];
    for (const edge of edges) {
      const a = this.graph.getNode(edge.from), b = this.graph.getNode(edge.to);
      if (!a || !b) continue;
      const bi = edge.directed && edge.from !== edge.to && directedPairs.has(`${edge.to}\0${edge.from}`);
      const style = this._edgeStyle(edge);
      layouts.push({ edge, style, geom: this._drawEdge(a, b, edge, style, bi) });
    }
    for (const node of this.graph.getNodes()) this._drawNode(node);
    for (const { edge, style, geom } of layouts) {
      if (this.spec?.hasEdgeWeights || edge.metadata?.rawWeight != null) this._drawEdgePill(edge, style, geom);
    }
  }

  _drawGrid(ctx, camera, w, h) {
    const sp = [25, 50, 100, 200, 400].find((s) => s * camera.zoom >= 42) || 400;
    const tl = camera.screenToWorld(0, 0), br = camera.screenToWorld(w, h);
    ctx.strokeStyle = this.palette.grid;
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let x = Math.floor(tl.x / sp) * sp; x <= br.x; x += sp) { const p = camera.worldToScreen(x, 0); ctx.moveTo(p.x, 0); ctx.lineTo(p.x, h); }
    for (let y = Math.floor(tl.y / sp) * sp; y <= br.y; y += sp) { const p = camera.worldToScreen(0, y); ctx.moveTo(0, p.y); ctx.lineTo(w, p.y); }
    ctx.stroke();
  }

  _edgeStyle(edge) {
    const st = this.stepState, p = this.palette;
    if (edgeMatches(edge, st.activeEdge)) return { color: p.edgeActive, width: 2.8, dashed: false, active: true };
    if (st.pathEdgeKeys.has(`${edge.from}\0${edge.to}`) || (!edge.directed && st.pathEdgeKeys.has(`${edge.to}\0${edge.from}`))) return { color: p.edgePath, width: 2.8, dashed: false, active: true };
    if (st.prunedEdges.some((ref) => edgeMatches(edge, ref))) return { color: p.edgePruned, width: 1.8, dashed: true, active: false };
    if (st.closedIds.has(edge.from) && (st.closedIds.has(edge.to) || st.openIds.has(edge.to))) return { color: p.edgeVisited, width: 2, dashed: false, active: false };
    return { color: p.edge, width: 1.6, dashed: false, active: false };
  }

  _drawEdge(a, b, edge, style, isBidirectional) {
    const { ctx, camera } = this, z = camera.zoom;
    const pa = camera.worldToScreen(a.x, a.y), pb = camera.worldToScreen(b.x, b.y);
    ctx.save();
    ctx.lineCap = 'round';
    ctx.strokeStyle = style.color;
    ctx.lineWidth = style.width;
    if (style.dashed) ctx.setLineDash([6, 4]);

    if (edge.from === edge.to) {
      const r = 15 * z, cx = pa.x, cy = pa.y - HALF_H * z - r * 0.72;
      ctx.beginPath();
      ctx.arc(cx, cy, r, Math.PI * 0.8, Math.PI * 0.2, false);
      ctx.stroke();
      ctx.setLineDash([]);
      if (edge.directed) {
        const ax = cx + r * Math.cos(Math.PI * 0.2), ay = cy + r * Math.sin(Math.PI * 0.2);
        this._drawArrow(ax + 5 * Math.sin(Math.PI * 0.2), ay - 5 * Math.cos(Math.PI * 0.2), ax, ay, style.color);
      }
      ctx.restore();
      return { midX: cx, midY: cy - r };
    }

    const dx = pb.x - pa.x, dy = pb.y - pa.y, len = Math.hypot(dx, dy) || 1;
    const offset = isBidirectional ? 32 * z : 0;
    const cp = { x: (pa.x + pb.x) / 2 + (-dy / len) * offset, y: (pa.y + pb.y) / 2 + (dx / len) * offset };
    const s = clipToBox(pa.x, pa.y, cp.x - pa.x, cp.y - pa.y, nodeHalfW(a) * z, HALF_H * z, 2 * z);
    const e = clipToBox(pb.x, pb.y, cp.x - pb.x, cp.y - pb.y, nodeHalfW(b) * z, HALF_H * z, 3 * z);
    ctx.beginPath();
    ctx.moveTo(s.x, s.y);
    ctx.quadraticCurveTo(cp.x, cp.y, e.x, e.y);
    ctx.stroke();
    ctx.setLineDash([]);
    if (edge.directed) this._drawArrow(cp.x, cp.y, e.x, e.y, style.color);
    ctx.restore();
    return { midX: 0.25 * s.x + 0.5 * cp.x + 0.25 * e.x, midY: 0.25 * s.y + 0.5 * cp.y + 0.25 * e.y };
  }

  _drawArrow(fromX, fromY, tipX, tipY, color) {
    const { ctx } = this, angle = Math.atan2(tipY - fromY, tipX - fromX);
    const size = Math.max(7, Math.min(11, 9 * Math.sqrt(this.camera.zoom)));
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.moveTo(tipX, tipY);
    ctx.lineTo(tipX - size * Math.cos(angle - 0.42), tipY - size * Math.sin(angle - 0.42));
    ctx.lineTo(tipX - size * Math.cos(angle + 0.42), tipY - size * Math.sin(angle + 0.42));
    ctx.closePath();
    ctx.fill();
  }

  _drawEdgePill(edge, style, geom) {
    const { ctx, palette } = this, label = String(edge.metadata?.rawWeight ?? edge.weight);
    const fs = Math.max(10, Math.min(13, 11.5 * Math.sqrt(this.camera.zoom)));
    ctx.font = `600 ${fs}px ${FONT}`;
    const pw = ctx.measureText(label).width + 10, ph = fs + 6;
    ctx.save();
    roundRect(ctx, geom.midX - pw / 2, geom.midY - ph / 2, pw, ph, 5);
    ctx.fillStyle = palette.card;
    ctx.fill();
    ctx.strokeStyle = style.active ? style.color : palette.border;
    ctx.lineWidth = style.active ? 1.4 : 1;
    ctx.stroke();
    ctx.fillStyle = style.active ? style.color : palette.cardFg;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(label, geom.midX, geom.midY + 0.5);
    ctx.restore();
  }

  _drawNode(node) {
    const { ctx, camera, palette: p, stepState: st } = this, z = camera.zoom;
    const pos = camera.worldToScreen(node.x, node.y);
    const hw = nodeHalfW(node) * z, hh = HALF_H * z, rx = 8 * z, x = pos.x - hw, y = pos.y - hh;
    const isGoal = Boolean(this.spec?.goals?.includes(node.id)), isStart = this.spec?.start === node.id;
    const isActive = st.activeNode === node.id, isPath = st.pathIds.has(node.id);
    const isPruned = st.prunedIds.has(node.id) && !isPath && !st.closedIds.has(node.id);
    const isSelected = this.selectedId === node.id;

    let [fill, stroke, textColor, lw, dashed] = isGoal ? [p.goalFill, p.goalStroke, p.goalText, 2.2, false]
      : isActive ? [p.activeFill, p.activeStroke, p.activeText, 2.4, false]
      : isPruned ? [p.prunedFill, p.prunedStroke, p.prunedText, 1.8, true]
      : st.closedIds.has(node.id) ? [p.closedFill, p.closedStroke, p.closedText, 1.9, false]
      : st.openIds.has(node.id) ? [p.openFill, p.openStroke, p.text, 1.9, false]
      : [p.unvisitedFill, p.unvisitedStroke, p.text, 1.6, false];
    if (isPath && !isActive) { if (!isGoal) fill = p.pathFill; stroke = p.pathStroke; lw = 2.6; }

    ctx.save();
    if (isSelected || (isGoal && (isActive || isPath))) {
      roundRect(ctx, x - 3.5, y - 3.5, hw * 2 + 7, hh * 2 + 7, rx + 3);
      ctx.strokeStyle = isSelected ? p.selectedStroke : (isActive ? p.activeFill : p.pathStroke);
      ctx.lineWidth = 2;
      ctx.stroke();
    }
    roundRect(ctx, x, y, hw * 2, hh * 2, rx);
    ctx.fillStyle = fill;
    ctx.fill();
    if (isStart || isPruned) {
      ctx.save();
      ctx.clip();
      if (isStart) { ctx.fillStyle = p.startAccent; ctx.fillRect(x, y, Math.max(3.5, 4.5 * z), hh * 2); }
      if (isPruned) {
        ctx.strokeStyle = p.prunedSlash; ctx.lineWidth = 1.6;
        ctx.beginPath(); ctx.moveTo(x + 4 * z, y + hh * 2 - 4 * z); ctx.lineTo(x + hw * 2 - 4 * z, y + 4 * z); ctx.stroke();
      }
      ctx.restore();
    }
    roundRect(ctx, x, y, hw * 2, hh * 2, rx);
    if (dashed) ctx.setLineDash([5, 4]);
    ctx.strokeStyle = stroke;
    ctx.lineWidth = lw;
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.font = `600 ${Math.max(9.5, 13.5 * z)}px ${FONT}`;
    ctx.fillStyle = textColor;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(nodeText(node), pos.x + (isStart ? 1.5 * z : 0), pos.y + 0.5);
    ctx.restore();
  }
}
