// =============================================================================
// F1 24 HALO HUD - SPATIAL GLASS / HYPERCAR EDITION (CANVAS 2D DPR 2x)
// Geometria concentrica ao Halo, vidro fume, arco de RPM continuo e P3/P4
// =============================================================================

const $ = id => document.getElementById(id);
const canvas = $('haloCanvas');
const ctx = canvas.getContext('2d');

let locked = false;
let raf;

function clamp(v, min, max) {
  return Math.min(Math.max(v, min), max);
}

function hexToRgba(hex, alpha = 1) {
  if (typeof hex !== 'string') return `rgba(18,19,26,${alpha})`;
  let h = hex.trim().replace(/^#/, '');
  if (h.length === 3) h = h.split('').map(c => c + c).join('');
  if (!/^[0-9a-fA-F]{6}$/.test(h)) return `rgba(18,19,26,${alpha})`;
  const r = parseInt(h.slice(0, 2), 16);
  const g = parseInt(h.slice(2, 4), 16);
  const b = parseInt(h.slice(4, 6), 16);
  return `rgba(${r},${g},${b},${alpha})`;
}

// Utilitário de retângulos arredondados sem vazamento de paths
function drawRoundRect(c, x, y, width, height, radius) {
  if (typeof c.roundRect === 'function') {
    c.beginPath();
    c.roundRect(x, y, width, height, radius);
    return;
  }
  c.beginPath();
  c.moveTo(x + radius, y);
  c.lineTo(x + width - radius, y);
  c.quadraticCurveTo(x + width, y, x + width, y + radius);
  c.lineTo(x + width, y + height - radius);
  c.quadraticCurveTo(x + width, y + height, x + width - radius, y + height);
  c.lineTo(x + radius, y + height);
  c.quadraticCurveTo(x, y + height, x, y + height - radius);
  c.lineTo(x, y + radius);
  c.quadraticCurveTo(x, y, x + radius, y);
  c.closePath();
}

// Configuracoes padrao Stealth AR Minimal (100% personalizaveis pelo Studio)
let currentCfg = {
  scale: 100,
  opacity: 82,
  accentColor: '#00E5FF',
  borderColor: '#00E5FF',
  textColor: '#F4F7FA',
  panelBg: '#0B0F16',
  gearColor: '#00E5FF',
  ersColor: '#FFB547',
  throttleColor: '#3DFFB0',
  brakeColor: '#FF5A5F',
  showHaloBar: false,
  showTyres: false
};

const DEFAULT_DRIVERS = [
  { pos: 'P3', name: 'SAINZ', teamColor: '#E10600', gap: '+0.241', isPlayer: false },
  { pos: 'P4', name: 'RUSSELL', teamColor: '#00D2BE', gap: '+0.386', isPlayer: true }
];

// Estado inicial com valores de referência F1 TV Broadcast
let latestTelemetry = normalizeTelemetry({
  speed: 264,
  gear: 6,
  engineRPM: 12150,
  maxRPM: 13500,
  throttle: 1,
  brake: 0,
  drs: 1,
  drsAllowed: 1,
  ersStoreEnergy: 3120000,
  ersDeployMode: 3,
  visualTyreCompound: 16,
  currentLap: 14,
  totalLaps: 53
});

let connected = false;
let lastFrame = null;
let pending = null;
let ws;
let retry;
let disposed = false;

// =============================================================================
// RECORTE DE REGIÃO WIN32 (OVERLAY NATIVO SEM BORDA BRANCA)
// =============================================================================
let appliedWindowRegion = '';
let updatingWindowRegion = false;
function syncWindowRegion(chassis, scale) {
  const api = window.pywebview?.api;
  if (!api?.set_hud_region || updatingWindowRegion) return;

  const width = window.innerWidth;
  const height = window.innerHeight;
  const canvasBox = canvas.getBoundingClientRect();
  const controls = $('controls').getBoundingClientRect();
  const signature = [width, height, canvasBox.x, canvasBox.y, canvasBox.width,
    canvasBox.height, scale, controls.x, controls.y, controls.width, controls.height].join('/');
  if (signature === appliedWindowRegion || !width || !height) return;

  const mask = document.createElement('canvas');
  mask.width = width;
  mask.height = height;
  const maskCtx = mask.getContext('2d');
  const fit = Math.min(canvasBox.width / 1200, canvasBox.height / 480);
  maskCtx.save();
  maskCtx.translate(canvasBox.x + canvasBox.width / 2, canvasBox.y + canvasBox.height / 2);
  maskCtx.scale(fit * scale, fit * scale);
  maskCtx.translate(-600, -240);
  maskCtx.fill(chassis);
  maskCtx.lineWidth = 3;
  maskCtx.stroke(chassis);
  maskCtx.restore();

  if (controls.width && controls.height) {
    maskCtx.beginPath();
    maskCtx.roundRect(controls.x, controls.y, controls.width, controls.height, 4);
    maskCtx.fill();
  }

  const { data } = maskCtx.getImageData(0, 0, width, height);
  const strips = [];
  for (let y = 0; y < height; y++) {
    let left = -1;
    for (let x = 0; x <= width; x++) {
      const visible = x < width && data[(y * width + x) * 4 + 3] > 0;
      if (visible && left === -1) left = x;
      if (!visible && left !== -1) {
        strips.push([left, y, x, y + 1]);
        left = -1;
      }
    }
  }

  updatingWindowRegion = true;
  api.set_hud_region(width, height, strips)
    .then(applied => { if (applied) appliedWindowRegion = signature; })
    .catch(console.error)
    .finally(() => { updatingWindowRegion = false; });
}

// =============================================================================
// RENDERIZADOR CANVAS 2D — ESTILO SPATIAL GLASS / HYPERCAR (DPR 2x: 2400 x 960)
// Vidro fume obsidiana, filete especular de 1px titanio/ciano, barras continuas
// fluidas e tipografia suica. Mesma geometria do chassi (recorte Win32 intacto).
// =============================================================================
const FONT_UI = '"Inter", "Titillium Web", "Segoe UI", sans-serif';
const FONT_NUM = '"Titillium Web", "Inter", "Segoe UI", sans-serif';
const RPM_GRADIENT = [
  [0.0, '#00E5FF'],  // Ciano
  [0.45, '#00E676'], // Esmeralda
  [0.75, '#FF1E3C'], // Vermelho
  [1.0, '#B04DFF']   // Violeta (shift limit)
];

function drawHUD(f, cfg) {
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  ctx.save();
  ctx.scale(2, 2);

  const scale = clamp(Number(cfg.scale) || 100, 50, 110) / 100;
  ctx.translate(600, 240);
  ctx.scale(scale, scale);
  ctx.translate(-600, -240);
  document.body.classList.toggle('embedded', location.search.includes('embedded=1'));

  // Geometria Stealth AR Minimal: fita ultrafina colada no arco do Halo (maxima visao de pista)
  const top = x => 150 + 0.00058 * (x - 600) ** 2;
  const angle = x => Math.atan(0.00116 * (x - 600));
  const wingH = x => 96 - 14 * Math.pow(clamp((Math.abs(x - 600) - 180) / 275, 0, 1), 1.5);
  const rowY = (x, frac) => top(x) + wingH(x) * frac;

  const opacity = clamp(cfg.opacity ?? 82, 0, 100) / 100;
  const panelColor = cfg.panelBg || '#0B0F16';
  const edgeAccent = cfg.borderColor || cfg.accentColor || '#00E5FF';
  const white = cfg.textColor || '#F4F7FA';
  const muted = 'rgba(182, 196, 214, 0.72)';
  const faint = 'rgba(244, 247, 250, 0.34)';
  const track = 'rgba(255, 255, 255, 0.08)';
  const thrColor = cfg.throttleColor || '#3DFFB0';
  const brkColor = cfg.brakeColor || '#FF5A5F';
  const ersColor = cfg.ersColor || '#FFB547';
  const gearActiveBg = cfg.gearColor || '#00E5FF';
  const now = performance.now();

  const glowOn = (color, blur = 8, alpha = 0.65) => {
    ctx.shadowColor = hexToRgba(color, alpha);
    ctx.shadowBlur = blur;
  };
  const glowOff = () => {
    ctx.shadowColor = 'transparent';
    ctx.shadowBlur = 0;
  };

  // ---------------------------------------------------------------------------
  // 1. CHASSI STEALTH AR MINIMAL (fita baixa e fluida colada no arco do Halo)
  // ---------------------------------------------------------------------------
  const chassis = new Path2D();
  chassis.moveTo(154, top(154) + 10);
  chassis.lineTo(166, top(166));
  for (let x = 174; x <= 496; x += 10) chassis.lineTo(x, top(x));
  // Cupula baixa e discreta para o DRS
  chassis.bezierCurveTo(534, top(496) - 2, 540, 104, 568, 104);
  chassis.lineTo(632, 104);
  chassis.bezierCurveTo(660, 104, 666, top(704) - 2, 704, top(704));
  for (let x = 714; x <= 1026; x += 10) chassis.lineTo(x, top(x));
  chassis.lineTo(1034, top(1034));
  chassis.lineTo(1046, top(1046) + 10);
  chassis.lineTo(1050, top(1050) + wingH(1050) - 8);
  chassis.lineTo(1040, top(1040) + wingH(1040));
  for (let x = 1030; x >= 688; x -= 10) chassis.lineTo(x, top(x) + wingH(x));
  // Base central baixa e suave acompanhando o Halo
  chassis.quadraticCurveTo(600, 260, 512, top(512) + wingH(512));
  for (let x = 502; x >= 170; x -= 10) chassis.lineTo(x, top(x) + wingH(x));
  chassis.lineTo(160, top(160) + wingH(160));
  chassis.lineTo(150, top(150) + wingH(150) - 8);
  chassis.closePath();

  syncWindowRegion(chassis, scale);

  // Vidro fume ultraleve (Stealth AR)
  const bodyGrad = ctx.createLinearGradient(600, 104, 600, 340);
  bodyGrad.addColorStop(0, hexToRgba(panelColor, clamp(opacity * 0.72, 0, 1)));
  bodyGrad.addColorStop(0.55, hexToRgba(panelColor, clamp(opacity * 0.84, 0, 1)));
  bodyGrad.addColorStop(1, hexToRgba(panelColor, clamp(opacity * 0.90, 0, 1)));
  ctx.fillStyle = bodyGrad;
  ctx.fill(chassis);

  ctx.save();
  ctx.clip(chassis);
  const sheen = ctx.createLinearGradient(600, 104, 600, 210);
  sheen.addColorStop(0, 'rgba(255, 255, 255, 0.065)');
  sheen.addColorStop(0.4, 'rgba(255, 255, 255, 0.015)');
  sheen.addColorStop(1, 'rgba(255, 255, 255, 0)');
  ctx.fillStyle = sheen;
  ctx.fill(chassis);
  ctx.restore();

  // Contorno externo ultrafino
  ctx.strokeStyle = 'rgba(214, 226, 240, 0.22)';
  ctx.lineWidth = 1;
  ctx.stroke(chassis);

  // Filete superior sutil
  ctx.save();
  ctx.beginPath();
  ctx.moveTo(166, top(166));
  for (let x = 174; x <= 496; x += 8) ctx.lineTo(x, top(x));
  ctx.bezierCurveTo(534, top(496) - 2, 540, 104, 568, 104);
  ctx.lineTo(632, 104);
  ctx.bezierCurveTo(660, 104, 666, top(704) - 2, 704, top(704));
  for (let x = 714; x <= 1026; x += 8) ctx.lineTo(x, top(x));
  ctx.lineTo(1034, top(1034));
  const edgeGrad = ctx.createLinearGradient(166, 0, 1034, 0);
  edgeGrad.addColorStop(0.0, 'rgba(230, 238, 248, 0.12)');
  edgeGrad.addColorStop(0.28, 'rgba(230, 238, 248, 0.55)');
  edgeGrad.addColorStop(0.45, edgeAccent);
  edgeGrad.addColorStop(0.55, edgeAccent);
  edgeGrad.addColorStop(0.72, 'rgba(230, 238, 248, 0.55)');
  edgeGrad.addColorStop(1.0, 'rgba(230, 238, 248, 0.12)');
  ctx.strokeStyle = edgeGrad;
  ctx.lineWidth = 1.2;
  ctx.stroke();
  ctx.restore();

  // ---------------------------------------------------------------------------
  // HELPERS: texto alinhado pela corda e barras continuas sobre a curva
  // ---------------------------------------------------------------------------
  function chordAngle(x1, x2, frac) {
    return Math.atan2(rowY(x2, frac) - rowY(x1, frac), x2 - x1);
  }

  function label(value, x, frac, opts = {}) {
    const {
      size = 15, color = white, align = 'left', span = 100,
      weight = 600, font = FONT_UI, spacing = 0
    } = opts;
    const x2 = align === 'right' ? x - span : x + span;
    const rot = align === 'right' ? chordAngle(x2, x, frac) : chordAngle(x, x2, frac);
    ctx.save();
    ctx.translate(x, rowY(x, frac));
    ctx.rotate(rot);
    ctx.font = `${weight} ${size}px ${font}`;
    ctx.letterSpacing = `${spacing}px`;
    ctx.textAlign = align;
    ctx.textBaseline = 'middle';
    ctx.fillStyle = color;
    ctx.fillText(String(value), 0, 0.5);
    ctx.letterSpacing = '0px';
    ctx.restore();
  }

  function curvePath(x1, x2, frac) {
    ctx.beginPath();
    ctx.moveTo(x1, rowY(x1, frac));
    const step = x2 >= x1 ? 3 : -3;
    for (let x = x1 + step; step > 0 ? x < x2 : x > x2; x += step) ctx.lineTo(x, rowY(x, frac));
    ctx.lineTo(x2, rowY(x2, frac));
  }

  function curveBar(x1, x2, frac, ratio, color, width = 6) {
    ctx.save();
    ctx.lineCap = 'round';
    ctx.lineWidth = width;
    curvePath(x1, x2, frac);
    ctx.strokeStyle = track;
    ctx.stroke();
    const r = clamp(ratio, 0, 1);
    if (r > 0.005) {
      curvePath(x1, x1 + (x2 - x1) * r, frac);
      ctx.strokeStyle = color;
      glowOn(color, 9, 0.6);
      ctx.stroke();
      glowOff();
    }
    ctx.restore();
  }

  function hairline(x1, x2, frac) {
    ctx.save();
    curvePath(x1, x2, frac);
    const g = ctx.createLinearGradient(x1, 0, x2, 0);
    g.addColorStop(0, 'rgba(255, 255, 255, 0)');
    g.addColorStop(0.5, 'rgba(255, 255, 255, 0.07)');
    g.addColorStop(1, 'rgba(255, 255, 255, 0)');
    ctx.strokeStyle = g;
    ctx.lineWidth = 1;
    ctx.stroke();
    ctx.restore();
  }

  hairline(170, 486, 0.37);
  hairline(170, 486, 0.70);
  hairline(714, 1030, 0.37);
  hairline(714, 1030, 0.70);

  // ---------------------------------------------------------------------------
  // 2. ASA ESQUERDA — PILOTOS MINIMALISTAS + ERS SLIMLINE
  // ---------------------------------------------------------------------------
  function drawDriverRow(driver, frac) {
    const posText = driver?.pos || 'P-';
    const teamHex = driver?.teamColor || '#FFFFFF';
    const driverName = (driver?.name || '---').slice(0, 11);
    const gapText = driver?.gap || '';
    const isPlayer = Boolean(driver?.isPlayer);
    const baseX = 180;

    ctx.save();
    ctx.translate(baseX, rowY(baseX, frac));
    ctx.rotate(chordAngle(baseX, baseX + 140, frac));

    ctx.font = `700 13px ${FONT_UI}`;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = isPlayer ? white : muted;
    ctx.fillText(posText, 0, 0.5);

    // Barra fina vertical na cor da equipe
    drawRoundRect(ctx, 25, -7, 2.5, 14, 1.2);
    ctx.fillStyle = teamHex;
    glowOn(teamHex, 5, 0.75);
    ctx.fill();
    glowOff();

    ctx.font = `600 14px ${FONT_UI}`;
    ctx.letterSpacing = '0.5px';
    ctx.fillStyle = white;
    ctx.fillText(driverName, 34, 0.5);
    ctx.letterSpacing = '0px';
    ctx.restore();

    const gapColor = gapText === 'LEADER' ? edgeAccent : (isPlayer ? white : 'rgba(244, 247, 250, 0.75)');
    label(gapText, 474, frac, { size: 13.5, color: gapColor, align: 'right', span: 70, weight: 700, font: FONT_NUM });
  }

  drawDriverRow(f.drivers[0], 0.23);
  drawDriverRow(f.drivers[1], 0.55);

  // Faixa 3: ERS 78% + barra fina ambar acompanhando o arco inferior
  label(`ERS ${Math.round(f.ers)}%`, 180, 0.85, { size: 11, color: ersColor, span: 65, weight: 700, spacing: 0.8, font: FONT_NUM });
  curveBar(256, 474, 0.85, f.ers / 100, ersColor, 3.8);

  // ---------------------------------------------------------------------------
  // 3. CUPULA CENTRAL COMPACTA — DRS + BARRA RPM ULTRAFINA + 264 + (S) 14/53
  // ---------------------------------------------------------------------------
  const cx = 600;
  const drsOn = f.drs === 'ON';
  const drsReady = f.drs === 'READY';
  const drsColor = drsOn ? thrColor : drsReady ? ersColor : null;

  ctx.save();
  drawRoundRect(ctx, cx - 29, 113, 58, 17, 8.5);
  ctx.fillStyle = drsColor ? hexToRgba(drsColor, 0.16) : 'rgba(255, 255, 255, 0.05)';
  if (drsColor) glowOn(drsColor, 8, 0.5);
  ctx.fill();
  glowOff();
  ctx.lineWidth = 1;
  ctx.strokeStyle = drsColor ? drsColor : 'rgba(255, 255, 255, 0.18)';
  ctx.stroke();
  ctx.font = `700 10px ${FONT_UI}`;
  ctx.letterSpacing = '1.8px';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = drsColor || muted;
  ctx.fillText('DRS', cx + 0.8, 122);
  ctx.letterSpacing = '0px';
  ctx.restore();

  // Arco ultrafino de RPM (ciano -> esmeralda -> vermelho)
  const ARC_W = 94;
  const arcPt = norm => [cx + norm * ARC_W, 144 + norm * norm * 9];
  const rpmRatio = clamp((f.rpm - 4500) / Math.max(1, f.maxRpm - 4500), 0, 1);
  const shiftFlash = rpmRatio >= 0.965 && Math.floor(now / 90) % 2 === 0;

  const arcPath = (fromN, toN) => {
    ctx.beginPath();
    const [sx, sy] = arcPt(fromN);
    ctx.moveTo(sx, sy);
    for (let n = fromN + 0.04; n < toN; n += 0.04) {
      const [px, py] = arcPt(n);
      ctx.lineTo(px, py);
    }
    const [ex, ey] = arcPt(toN);
    ctx.lineTo(ex, ey);
  };

  ctx.save();
  ctx.lineCap = 'round';
  ctx.lineWidth = 4.5;
  arcPath(-1, 1);
  ctx.strokeStyle = track;
  ctx.stroke();

  if (rpmRatio > 0.005) {
    ctx.lineWidth = 4.5;
    arcPath(-1, -1 + rpmRatio * 2);
    let stroke;
    if (shiftFlash) {
      stroke = '#B04DFF';
    } else {
      stroke = ctx.createLinearGradient(cx - ARC_W, 0, cx + ARC_W, 0);
      RPM_GRADIENT.forEach(([o, c]) => stroke.addColorStop(o, c));
    }
    ctx.strokeStyle = stroke;
    const tipColor = shiftFlash ? '#B04DFF'
      : rpmRatio > 0.75 ? '#FF1E3C' : rpmRatio > 0.45 ? '#00E676' : '#00E5FF';
    glowOn(tipColor, shiftFlash ? 14 : 8, shiftFlash ? 0.85 : 0.55);
    ctx.stroke();
    glowOff();
  }
  ctx.restore();

  // Velocidade flutuante central compacta
  ctx.save();
  ctx.font = `700 44px ${FONT_NUM}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = white;
  glowOn(white, 10, 0.16);
  ctx.fillText(String(f.speed), cx, 182);
  glowOff();

  ctx.font = `600 9px ${FONT_UI}`;
  ctx.letterSpacing = '3px';
  ctx.fillStyle = muted;
  ctx.fillText('KM/H', cx + 1.5, 206);
  ctx.letterSpacing = '0px';

  // Rodape minimalista: (S) 14/53
  const tyreMap = {
    16: { letter: 'S', color: '#FF3B3B' },
    17: { letter: 'M', color: '#FFD600' },
    18: { letter: 'H', color: '#F4F7FA' },
    7:  { letter: 'I', color: '#2EE86F' },
    8:  { letter: 'W', color: '#2E9BFF' },
  };
  const tyre = tyreMap[f.tyreCompound] || tyreMap[16];
  const lapText = f.currentLap > 0
    ? (f.totalLaps > 0 ? `${f.currentLap}/${f.totalLaps}` : `L${f.currentLap}`)
    : '--/--';

  const footerY = 230;
  ctx.beginPath();
  ctx.arc(cx - 22, footerY, 7, 0, Math.PI * 2);
  ctx.strokeStyle = tyre.color;
  ctx.lineWidth = 1.6;
  glowOn(tyre.color, 5, 0.55);
  ctx.stroke();
  glowOff();

  ctx.font = `700 8.5px ${FONT_UI}`;
  ctx.fillStyle = white;
  ctx.textAlign = 'center';
  ctx.fillText(tyre.letter, cx - 22, footerY + 0.5);

  ctx.font = `600 11px ${FONT_NUM}`;
  ctx.letterSpacing = '0.8px';
  ctx.fillStyle = 'rgba(226, 234, 244, 0.88)';
  ctx.textAlign = 'left';
  ctx.fillText(lapText, cx - 10, footerY + 0.5);
  ctx.letterSpacing = '0px';
  ctx.restore();

  // ---------------------------------------------------------------------------
  // 4. ASA DIREITA — BARRAS FINAS THROTTLE / BRAKE + MARCHAS MINIMALISTAS
  // ---------------------------------------------------------------------------
  label('THROTTLE', 724, 0.23, { size: 9.5, color: muted, span: 70, weight: 700, spacing: 1.5 });
  curveBar(804, 974, 0.23, f.throttle / 100, thrColor, 4.5);
  label(`${Math.round(f.throttle)}%`, 1022, 0.23, {
    size: 13.5, color: f.throttle > 0 ? thrColor : faint, align: 'right', span: 44, weight: 700, font: FONT_NUM
  });

  label('BRAKE', 724, 0.55, { size: 9.5, color: muted, span: 55, weight: 700, spacing: 1.5 });
  curveBar(804, 974, 0.55, f.brake / 100, brkColor, 4.5);
  label(`${Math.round(f.brake)}%`, 1022, 0.55, {
    size: 13.5, color: f.brake > 0 ? brkColor : faint, align: 'right', span: 44, weight: 700, font: FONT_NUM
  });

  const gears = f.gear === 'R'
    ? ['R', 'N', '1', '2', '3', '4', '5', '6', '7', '8']
    : ['N', '1', '2', '3', '4', '5', '6', '7', '8'];
  const activeIdx = gears.indexOf(f.gear);
  const gearStep = gears.length === 10 ? 29 : 32;
  gears.forEach((g, i) => {
    const gx = 730 + i * gearStep;
    const isAct = i === activeIdx;
    const near = Math.abs(i - activeIdx) === 1;
    ctx.save();
    ctx.translate(gx, rowY(gx, 0.85));
    ctx.rotate(angle(gx));
    if (isAct) {
      drawRoundRect(ctx, -10.5, -10.5, 21, 21, 4.5);
      ctx.fillStyle = gearActiveBg;
      glowOn(gearActiveBg, 10, 0.7);
      ctx.fill();
      glowOff();
    }
    ctx.font = `${isAct ? 800 : 600} ${isAct ? 14 : 13}px ${FONT_NUM}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = isAct ? '#070B12' : near ? 'rgba(244, 247, 250, 0.78)' : 'rgba(244, 247, 250, 0.42)';
    ctx.fillText(g, 0, 0.5);
    ctx.restore();
  });

  // Temperaturas dos pneus opcionais
  if (cfg.showTyres && f.tyres) {
    ctx.font = `600 11px ${FONT_UI}`;
    ctx.fillStyle = muted;
    ctx.textAlign = 'center';
    ctx.fillText(`FL ${f.tyres.fl}°   FR ${f.tyres.fr}°   RL ${f.tyres.rl}°   RR ${f.tyres.rr}°`, cx, 292);
  }

  ctx.restore();
}

// =============================================================================
// NORMALIZAÇÃO DE TELEMETRIA (CONTRATO UNIVERSAL F1 24)
// =============================================================================
export function normalizeTelemetry(raw) {
  if (!raw || typeof raw !== 'object') {
    return {
      speed: 0,
      gear: 'N',
      rpm: 0,
      maxRpm: 13500,
      throttle: 0,
      brake: 0,
      drs: 'OFF',
      ers: 0,
      ersMode: 0,
      tyreCompound: 16,
      currentLap: 0,
      totalLaps: 0,
      tyres: null,
      drivers: DEFAULT_DRIVERS
    };
  }

  const d = (raw.data && typeof raw.data === 'object') ? raw.data : raw;

  const spd = Number(d.speed ?? d.m_speed ?? d.Speed ?? 0);
  const speed = Number.isFinite(spd) ? Math.max(0, Math.round(spd)) : 0;

  let g = d.gear ?? d.m_gear ?? d.Gear ?? 0;
  if (typeof g === 'number') {
    if (g === -1) g = 'R';
    else if (g === 0) g = 'N';
    else g = String(g);
  } else {
    g = String(g).toUpperCase();
  }
  const gear = ['R', 'N', '1', '2', '3', '4', '5', '6', '7', '8'].includes(g) ? g : 'N';

  const rpmVal = Number(d.engineRPM ?? d.engineRpm ?? d.engine_rpm ?? d.m_engineRPM ?? d.rpm ?? 0);
  const rpm = Number.isFinite(rpmVal) ? Math.max(0, Math.round(rpmVal)) : 0;
  const maxRpmVal = Number(d.maxRPM ?? d.maxRpm ?? d.max_rpm ?? d.m_maxRPM ?? 13500);
  const maxRpm = Number.isFinite(maxRpmVal) && maxRpmVal > 0 ? maxRpmVal : 13500;

  const thrRaw = Number(d.throttle ?? d.m_throttle ?? d.Throttle ?? 0);
  const throttle = thrRaw > 0 && thrRaw <= 1.0 ? Math.round(thrRaw * 100) : clamp(Math.round(thrRaw), 0, 100);

  const brkRaw = Number(d.brake ?? d.m_brake ?? d.Brake ?? 0);
  const brake = brkRaw > 0 && brkRaw <= 1.0 ? Math.round(brkRaw * 100) : clamp(Math.round(brkRaw), 0, 100);

  const drsActive = Boolean(d.drs ?? d.m_drs ?? d.DRS ?? 0);
  const drsAllowed = Boolean(d.drsAllowed ?? d.m_drsAllowed ?? 0);
  const drs = drsActive ? 'ON' : (drsAllowed ? 'READY' : 'OFF');

  let ers = 0;
  const ersEnergy = d.ersStoreEnergy ?? d.m_ersStoreEnergy;
  if (ersEnergy != null) {
    ers = clamp(Math.round((Number(ersEnergy) / 4000000) * 100), 0, 100);
  } else if (d.ers_store != null) {
    ers = clamp(Math.round(Number(d.ers_store)), 0, 100);
  } else if (d.ers != null) {
    ers = clamp(Math.round(Number(d.ers)), 0, 100);
  }

  // Mapeamento oficial dos 4 cantos do F1 24: [0=RL, 1=RR, 2=FL, 3=FR]
  let tyres = null;
  const st = d.tyresSurfaceTemperature ?? d.m_tyresSurfaceTemperature ?? d.tyre_surface_temp;
  if (Array.isArray(st) && st.length >= 4) {
    tyres = {
      rl: Math.round(st[0]),
      rr: Math.round(st[1]),
      fl: Math.round(st[2]),
      fr: Math.round(st[3])
    };
  }

  const drivers = Array.isArray(d.drivers) && d.drivers.length >= 2
    ? d.drivers.slice(0, 2).map(dr => ({
        pos: String(dr?.pos || 'P-'),
        name: String(dr?.name || '---').toUpperCase(),
        teamColor: String(dr?.teamColor || '#FFFFFF'),
        gap: String(dr?.gap || ''),
        isPlayer: Boolean(dr?.isPlayer)
      }))
    : DEFAULT_DRIVERS;

  const ersMode = clamp(Math.round(Number(d.ersDeployMode ?? d.ers_deploy_mode ?? 0)) || 0, 0, 3);
  const tyreCompound = Math.round(Number(d.visualTyreCompound ?? d.visual_tyre_compound ?? 16)) || 16;
  const currentLap = Math.max(0, Math.round(Number(d.currentLap ?? d.current_lap ?? 0)) || 0);
  const totalLaps = Math.max(0, Math.round(Number(d.totalLaps ?? d.total_laps ?? 0)) || 0);

  return { speed, gear, rpm, maxRpm, throttle, brake, drs, ers, ersMode, tyreCompound, currentLap, totalLaps, tyres, drivers };
}

// =============================================================================
// CONFIGURAÇÕES E CICLO DE TELEMETRIA WEBSOCKET
// =============================================================================
export function applyConfig(cfg) {
  if (!cfg || typeof cfg !== 'object') return;
  currentCfg = { ...currentCfg, ...cfg };
  drawHUD(latestTelemetry, currentCfg);
}

function connect() {
  if (disposed) return;
  const proto = location.protocol === 'https:' ? 'wss:' : 'ws:';
  const host = location.hostname ? `${location.hostname}:8765` : '127.0.0.1:8765';
  const url = `${proto}//${host}/ws`;

  try {
    ws = new WebSocket(url);
  } catch {
    scheduleReconnect();
    return;
  }

  ws.onopen = () => {
    connected = true;
  };

  ws.onmessage = ev => {
    try {
      const msg = JSON.parse(ev.data);
      if (msg.type === 'config_update') {
        applyConfig(msg.config || msg.data || msg);
        return;
      }
      if (msg.type === 'telemetry' || msg.speed !== undefined || msg.engineRPM !== undefined || msg.engine_rpm !== undefined) {
        lastFrame = performance.now();
        pending = msg;
      }
    } catch {}
  };

  ws.onclose = () => {
    connected = false;
    scheduleReconnect();
  };

  ws.onerror = () => {
    try { ws.close(); } catch {}
  };
}

function scheduleReconnect() {
  if (disposed) return;
  clearTimeout(retry);
  retry = setTimeout(connect, 1000);
}

function tick() {
  if (disposed) return;
  if (pending) {
    latestTelemetry = normalizeTelemetry(pending);
    pending = null;
  }
  drawHUD(latestTelemetry, currentCfg);
  raf = requestAnimationFrame(tick);
}
tick();

// Controles da janela flutuante
window.toggleLock = async () => {
  const next = !locked;
  const api = window.pywebview?.api;
  if (api) {
    try {
      if (!await api.set_clickthrough(next)) return;
    } catch {
      return;
    }
  }
  locked = next;
  document.body.classList.toggle('locked', locked);
  $('lockButton').textContent = locked ? 'Destravar · F8' : 'Travar · F8';
};

$('lockButton').onclick = window.toggleLock;
$('centerButton').onclick = () => window.pywebview?.api.center_hud();
$('closeButton').onclick = () => window.pywebview?.api.close_hud();

// Arraste direto com pointer capture (segurar o mouse em qualquer parte da HUD para posicionar)
(() => {
  let drag = null;
  const root = $('hudRoot');

  root.addEventListener('mousedown', e => {
    if (e.button === 0 && !locked && !e.target.closest('button') && window.pywebview?.api?.move_hud) {
      e.stopPropagation();
    }
  });

  root.addEventListener('pointerdown', e => {
    if (e.button !== 0 || locked || e.target.closest('button')) return;
    const api = window.pywebview?.api;
    if (!api?.move_hud) return;
    e.preventDefault();
    e.stopPropagation();
    drag = {
      id: e.pointerId,
      offsetX: e.screenX - window.screenX,
      offsetY: e.screenY - window.screenY,
      lastX: window.screenX,
      lastY: window.screenY,
      pendingMove: false
    };
    document.body.classList.add('dragging');
    try { root.setPointerCapture(e.pointerId); } catch {}
  });

  root.addEventListener('pointermove', e => {
    if (!drag || e.pointerId !== drag.id) return;
    drag.lastX = Math.round(e.screenX - drag.offsetX);
    drag.lastY = Math.round(e.screenY - drag.offsetY);
    if (!drag.pendingMove) {
      drag.pendingMove = true;
      requestAnimationFrame(() => {
        if (!drag) return;
        drag.pendingMove = false;
        window.pywebview?.api?.move_hud(drag.lastX, drag.lastY);
      });
    }
  });

  const endDrag = e => {
    if (!drag || e.pointerId !== drag.id) return;
    try { root.releasePointerCapture(e.pointerId); } catch {}
    drag = null;
    document.body.classList.remove('dragging');
    window.pywebview?.api?.save_current_pos?.();
  };

  root.addEventListener('pointerup', endDrag);
  root.addEventListener('pointercancel', endDrag);
})();

document.addEventListener('keydown', e => {
  if (e.key === 'F8' && !window.pywebview) {
    e.preventDefault();
    window.toggleLock();
  }
});

// Comunicação com o Studio (postMessage)
window.addEventListener('message', e => {
  if (e.data?.type === 'halo-preview-config') {
    applyConfig(e.data.config);
  }
  if (e.data?.type === 'telemetry') {
    lastFrame = performance.now();
    pending = e.data;
  }
});

window.addEventListener('beforeunload', () => {
  disposed = true;
  clearTimeout(retry);
  cancelAnimationFrame(raf);
  ws?.close();
});

const apiBase = location.protocol === 'file:' ? 'http://127.0.0.1:8765' : '';
fetch(apiBase + '/api/config')
  .then(r => {
    if (!r.ok) throw Error(r.status);
    return r.json();
  })
  .then(applyConfig)
  .catch(() => {});

connect();
