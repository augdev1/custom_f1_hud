// =============================================================================
// F1 24 OFFICIAL BROADCAST HALO HUD - F1 TV OFFICIAL EDITION (CANVAS 2D DPR 2x)
// Geometria concêntrica ao Halo, chanfros F1 TV, shift lights 15 LEDs e P3/P4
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

// Configurações padrão F1 TV Oficial (100% personalizáveis pelo Studio)
let currentCfg = {
  scale: 100,
  opacity: 92,
  accentColor: '#E10600',
  borderColor: '#E10600',
  textColor: '#F4F7FA',
  panelBg: '#12131A',
  gearColor: '#FFFFFF',
  ersColor: '#FFD600',
  throttleColor: '#00E64D',
  brakeColor: '#FF1E2D',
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
// RENDERIZADOR CANVAS 2D — ESTILO F1 TV OFICIAL (DPR 2x: 2400 x 960)
// =============================================================================
function drawHUD(f, cfg) {
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  ctx.save();
  ctx.scale(2, 2);

  const scale = clamp(Number(cfg.scale) || 100, 50, 110) / 100;
  ctx.translate(600, 240);
  ctx.scale(scale, scale);
  ctx.translate(-600, -240);
  document.body.classList.toggle('embedded', location.search.includes('embedded=1'));

  // Geometria parabólica calibrada para abraçar o Halo sem vazar sobre os pneus
  const top = x => 110 + 0.00060 * (x - 600) ** 2;
  const angle = x => Math.atan(0.00120 * (x - 600));
  const wingH = x => 140 - 22 * Math.pow(clamp((Math.abs(x - 600) - 180) / 275, 0, 1), 1.5);
  const rowY = (x, frac) => top(x) + wingH(x) * frac;

  const opacity = clamp(cfg.opacity ?? 92, 0, 100) / 100;
  const panelColor = cfg.panelBg || '#12131A';
  const topAccentColor = cfg.borderColor || cfg.accentColor || '#E10600';
  const white = cfg.textColor || '#F4F7FA';
  const muted = '#8E99A8';
  const thrColor = cfg.throttleColor || '#00E64D';
  const brkColor = cfg.brakeColor || '#FF1E2D';
  const ersColor = cfg.ersColor || '#FFD600';
  const gearActiveBg = cfg.gearColor || '#FFFFFF';

  // ---------------------------------------------------------------------------
  // 1. CHASSI PRINCIPAL COM CHANFROS ANGULARES F1 TV
  // ---------------------------------------------------------------------------
  const chassis = new Path2D();
  // Chanfro superior esquerdo (corte angular F1 TV)
  chassis.moveTo(148, top(148) + 14);
  chassis.lineTo(162, top(162));
  for (let x = 170; x <= 490; x += 10) chassis.lineTo(x, top(x));
  // Cúpula central elevada do DRS com ombros angulares limpos
  chassis.bezierCurveTo(528, top(490) - 2, 534, 52, 564, 52);
  chassis.lineTo(636, 52);
  chassis.bezierCurveTo(666, 52, 672, top(710) - 2, 710, top(710));
  for (let x = 720; x <= 1030; x += 10) chassis.lineTo(x, top(x));
  // Chanfro superior e lateral direita
  chassis.lineTo(1038, top(1038));
  chassis.lineTo(1052, top(1052) + 14);
  chassis.lineTo(1056, top(1056) + wingH(1056) - 10);
  chassis.lineTo(1046, top(1046) + wingH(1046));
  // Borda inferior direita acompanhando o Halo
  for (let x = 1036; x >= 690; x -= 10) chassis.lineTo(x, top(x) + wingH(x));
  // Base facetada do pod central (estilo F1 TV onboard)
  chassis.lineTo(662, 256);
  chassis.lineTo(644, 268);
  chassis.lineTo(556, 268);
  chassis.lineTo(538, 256);
  chassis.lineTo(510, top(510) + wingH(510));
  // Borda inferior esquerda acompanhando o Halo
  for (let x = 500; x >= 164; x -= 10) chassis.lineTo(x, top(x) + wingH(x));
  chassis.lineTo(154, top(154) + wingH(154));
  chassis.lineTo(144, top(144) + wingH(144) - 10);
  chassis.closePath();

  syncWindowRegion(chassis, scale);

  // Preenchimento sólido/translúcido escuro profundo F1 TV
  const bgGrad = ctx.createLinearGradient(600, 52, 600, 340);
  bgGrad.addColorStop(0, hexToRgba(panelColor, clamp(opacity + 0.04, 0, 1)));
  bgGrad.addColorStop(1, hexToRgba(panelColor, opacity));
  ctx.fillStyle = bgGrad;
  ctx.fill(chassis);

  // Contorno estrutural metálico fino em toda a carcaça
  ctx.strokeStyle = 'rgba(205, 218, 232, 0.30)';
  ctx.lineWidth = 1.3;
  ctx.stroke(chassis);

  // Detalhe chanfrado interno na base do pod central (acabamento mecânico F1 TV)
  ctx.save();
  ctx.fillStyle = 'rgba(255, 255, 255, 0.03)';
  ctx.beginPath();
  ctx.moveTo(515, 246);
  ctx.lineTo(548, 224);
  ctx.lineTo(564, 264);
  ctx.lineTo(538, 255);
  ctx.closePath();
  ctx.fill();

  ctx.beginPath();
  ctx.moveTo(685, 246);
  ctx.lineTo(652, 224);
  ctx.lineTo(636, 264);
  ctx.lineTo(662, 255);
  ctx.closePath();
  ctx.fill();
  ctx.restore();

  // Filete superior bicolor F1 TV: Prata escovado nas pontas -> Vermelho F1 / Estrutura no centro
  ctx.save();
  ctx.beginPath();
  ctx.moveTo(148, top(148) + 14);
  ctx.lineTo(162, top(162));
  for (let x = 170; x <= 490; x += 8) ctx.lineTo(x, top(x));
  ctx.bezierCurveTo(528, top(490) - 2, 534, 52, 564, 52);
  ctx.lineTo(636, 52);
  ctx.bezierCurveTo(666, 52, 672, top(710) - 2, 710, top(710));
  for (let x = 720; x <= 1030; x += 8) ctx.lineTo(x, top(x));
  ctx.lineTo(1038, top(1038));
  ctx.lineTo(1052, top(1052) + 14);
  const topGrad = ctx.createLinearGradient(148, 0, 1052, 0);
  topGrad.addColorStop(0.0, 'rgba(205, 218, 232, 0.85)');
  topGrad.addColorStop(0.16, topAccentColor);
  topGrad.addColorStop(0.84, topAccentColor);
  topGrad.addColorStop(1.0, 'rgba(205, 218, 232, 0.85)');
  ctx.strokeStyle = topGrad;
  ctx.lineWidth = 3.0;
  ctx.lineCap = 'butt';
  ctx.lineJoin = 'miter';
  ctx.stroke();
  ctx.restore();

  // ---------------------------------------------------------------------------
  // HELPERS DE LINHAS DIVISÓRIAS E RÓTULOS ALINHADOS PELA CORDA
  // ---------------------------------------------------------------------------
  function dividerCurve(start, end, frac) {
    ctx.beginPath();
    for (let x = start; x <= end; x += 4) {
      const y = rowY(x, frac);
      if (x === start) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.11)';
    ctx.lineWidth = 1.0;
    ctx.stroke();
  }

  function chordAngle(x1, x2, frac) {
    return Math.atan2(rowY(x2, frac) - rowY(x1, frac), x2 - x1);
  }

  function label(value, x, frac, size = 18, color = white, align = 'left', span = 105, weight = 700) {
    const x2 = align === 'right' ? x - span : x + span;
    const rot = align === 'right' ? chordAngle(x2, x, frac) : chordAngle(x, x2, frac);
    ctx.save();
    ctx.translate(x, rowY(x, frac));
    ctx.rotate(rot);
    ctx.font = `${weight} ${size}px "Titillium Web", "Segoe UI", sans-serif`;
    ctx.textAlign = align;
    ctx.textBaseline = 'middle';
    ctx.fillStyle = color;
    ctx.fillText(String(value), 0, 0);
    ctx.restore();
  }

  // Linhas divisórias horizontais curvas 100% simétricas entre as duas asas
  dividerCurve(162, 492, 0.38);
  dividerCurve(162, 492, 0.70);
  dividerCurve(708, 1038, 0.38);
  dividerCurve(708, 1038, 0.70);

  // ---------------------------------------------------------------------------
  // 2. ASA ESQUERDA — P3 SAINZ / P4 RUSSELL / BATERIA ERS EM BLOCOS
  // ---------------------------------------------------------------------------
  function drawDriverRow(driver, frac) {
    const posText = driver?.pos || 'P-';
    const teamHex = driver?.teamColor || '#FFFFFF';
    const driverName = (driver?.name || '---').slice(0, 11);
    const gapText = driver?.gap || '';
    const gapColor = gapText === 'LEADER' ? ersColor : (driver?.isPlayer ? white : ersColor);
    const baseX = 172;
    const rot = chordAngle(baseX, baseX + 145, frac);

    ctx.save();
    ctx.translate(baseX, rowY(baseX, frac));
    ctx.rotate(rot);

    // Caixa branca sólida de posição (P3 / P4) padrão F1 TV
    drawRoundRect(ctx, 0, -12, 34, 24, 2.5);
    ctx.fillStyle = driver?.isPlayer ? ersColor : '#FFFFFF';
    ctx.fill();

    ctx.font = '700 15px "Titillium Web", "Segoe UI", sans-serif';
    ctx.fillStyle = '#0D0E14';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(posText, 17, 0.5);

    // Barra vertical na cor oficial da equipe
    drawRoundRect(ctx, 39, -12, 4, 24, 1);
    ctx.fillStyle = teamHex;
    ctx.fill();

    // Nome do piloto em caixa alta
    ctx.font = '700 18px "Titillium Web", "Segoe UI", sans-serif';
    ctx.fillStyle = white;
    ctx.textAlign = 'left';
    ctx.fillText(driverName, 51, 0.5);
    ctx.restore();

    // Intervalo alinhado à direita da asa esquerda
    label(gapText, 474, frac, 17, gapColor, 'right', 75, 700);
  }

  drawDriverRow(f.drivers[0], 0.19);
  drawDriverRow(f.drivers[1], 0.54);

  // Faixa 3: ERS + 10 blocos segmentados + % + selo de modo (OVERTAKE / HOTLAP / MEDIUM)
  label('ERS', 172, 0.85, 14, ersColor, 'left', 45, 700);

  const ERS_BLOCKS = 10;
  const activeErs = Math.round((clamp(f.ers, 0, 100) / 100) * ERS_BLOCKS);
  for (let i = 0; i < ERS_BLOCKS; i++) {
    const bx = 216 + i * 16.5;
    ctx.save();
    ctx.translate(bx, rowY(bx, 0.85));
    ctx.rotate(angle(bx));
    drawRoundRect(ctx, -6.5, -6, 13, 12, 1.5);
    ctx.fillStyle = i < activeErs ? ersColor : '#252936';
    ctx.fill();
    ctx.restore();
  }

  const ersModeInfo = f.ersMode === 3
    ? { txt: 'OVERTAKE', bg: ersColor, fg: '#0D0E14' }
    : f.ersMode === 2
      ? { txt: 'HOTLAP', bg: '#00D2BE', fg: '#0D0E14' }
      : f.ersMode === 1
        ? { txt: 'MEDIUM', bg: 'rgba(255,255,255,0.14)', fg: white }
        : null;

  if (ersModeInfo) {
    label(`${Math.round(f.ers)}%`, 416, 0.85, 14, white, 'right', 45, 700);
    const pillX = 453;
    ctx.save();
    ctx.translate(pillX, rowY(pillX, 0.85));
    ctx.rotate(chordAngle(422, 484, 0.85));
    drawRoundRect(ctx, -31, -9, 62, 18, 2.5);
    ctx.fillStyle = ersModeInfo.bg;
    ctx.fill();
    ctx.font = '700 10px "Titillium Web", "Segoe UI", sans-serif';
    ctx.fillStyle = ersModeInfo.fg;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(ersModeInfo.txt, 0, 0.5);
    ctx.restore();
  } else {
    label(`${Math.round(f.ers)}%`, 474, 0.85, 15, white, 'right', 55, 700);
  }

  // ---------------------------------------------------------------------------
  // 3. CÚPULA CENTRAL — DRS + SHIFT LIGHTS 15 LEDS + VELOCIDADE 264 KM/H
  // ---------------------------------------------------------------------------
  const cx = 600;

  // Pílula DRS no topo da cúpula
  const drsOn = f.drs === 'ON';
  const drsReady = f.drs === 'READY';
  ctx.save();
  drawRoundRect(ctx, 556, 62, 88, 26, 13);
  ctx.fillStyle = drsOn ? 'rgba(0, 230, 77, 0.16)' : drsReady ? 'rgba(255, 214, 0, 0.12)' : '#1A1D26';
  ctx.fill();
  ctx.lineWidth = 1.8;
  ctx.strokeStyle = drsOn ? thrColor : drsReady ? ersColor : 'rgba(255, 255, 255, 0.20)';
  ctx.stroke();

  ctx.font = '700 13px "Titillium Web", "Segoe UI", sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = drsOn ? thrColor : drsReady ? ersColor : muted;
  ctx.fillText('DRS', cx, 75.5);
  ctx.restore();

  // Régua horizontal levemente arqueada de 15 LEDs (Verde -> Âmbar/Vermelho -> Azul F1)
  const SHIFT_LEDS = 15;
  const rpmRatio = clamp((f.rpm - 4500) / Math.max(1, f.maxRpm - 4500), 0, 1);
  const litLeds = Math.round(rpmRatio * SHIFT_LEDS);

  for (let i = 0; i < SHIFT_LEDS; i++) {
    const norm = (i / (SHIFT_LEDS - 1)) * 2 - 1; // -1 a +1
    const lx = cx + norm * 88;
    const ly = 116 + (norm * norm) * 11;
    const lRot = norm * 0.16;

    let ledColor = '#252936'; // Slot físico desligado sempre visível
    if (i < litLeds) {
      if (i < 5) ledColor = thrColor;             // Verde
      else if (i < 8) ledColor = '#FFB800';       // Âmbar
      else if (i < 11) ledColor = brkColor;       // Vermelho
      else ledColor = '#1E90FF';                  // Azul Shift Limit F1
    }

    ctx.save();
    ctx.translate(lx, ly);
    ctx.rotate(lRot);
    drawRoundRect(ctx, -4, -7.5, 8, 15, 3);
    ctx.fillStyle = ledColor;
    ctx.fill();
    ctx.restore();
  }

  // Velocidade principal nítida padrão F1 TV Broadcast
  ctx.save();
  ctx.font = '700 54px "Titillium Web", "Segoe UI", sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = white;
  ctx.fillText(String(f.speed), cx, 168);

  ctx.font = '600 12px "Titillium Web", "Segoe UI", sans-serif';
  ctx.fillStyle = '#B0BAC9';
  ctx.fillText('KM/H', cx, 203);

  // Rodapé do pod central: Composto Pirelli (S/M/H/I/W) + LAP atual/total
  const tyreMap = {
    16: { letter: 'S', color: '#FF2A2A' },
    17: { letter: 'M', color: '#FFD600' },
    18: { letter: 'H', color: '#F4F7FA' },
    7:  { letter: 'I', color: '#00E64D' },
    8:  { letter: 'W', color: '#1E90FF' },
  };
  const tyre = tyreMap[f.tyreCompound] || tyreMap[16];
  const lapText = f.currentLap > 0
    ? (f.totalLaps > 0 ? `LAP ${f.currentLap}/${f.totalLaps}` : `LAP ${f.currentLap}`)
    : 'LAP --';

  const footerY = 240;
  // Anel circular Pirelli
  ctx.beginPath();
  ctx.arc(cx - 38, footerY, 8.5, 0, Math.PI * 2);
  ctx.strokeStyle = tyre.color;
  ctx.lineWidth = 2.0;
  ctx.stroke();

  ctx.font = '700 10px "Titillium Web", "Segoe UI", sans-serif';
  ctx.fillStyle = white;
  ctx.textAlign = 'center';
  ctx.fillText(tyre.letter, cx - 38, footerY + 0.5);

  ctx.font = '700 12px "Titillium Web", "Segoe UI", sans-serif';
  ctx.fillStyle = '#D5DEE8';
  ctx.textAlign = 'left';
  ctx.fillText(lapText, cx - 23, footerY + 0.5);
  ctx.restore();

  // ---------------------------------------------------------------------------
  // 4. ASA DIREITA — THROTTLE / BRAKE SEGMENTADOS + MARCHAS F1 TV
  // ---------------------------------------------------------------------------
  const PEDAL_BLOCKS = 18;

  // Faixa 1: THROTTLE + 18 blocos verdes + %
  label('THROTTLE', 726, 0.19, 13, white, 'left', 75, 700);
  const activeThr = Math.round((clamp(f.throttle, 0, 100) / 100) * PEDAL_BLOCKS);
  for (let i = 0; i < PEDAL_BLOCKS; i++) {
    const bx = 812 + i * 9;
    ctx.save();
    ctx.translate(bx, rowY(bx, 0.19));
    ctx.rotate(angle(bx));
    drawRoundRect(ctx, -3, -7.5, 6, 15, 1);
    ctx.fillStyle = i < activeThr ? thrColor : '#252936';
    ctx.fill();
    ctx.restore();
  }
  label(`${Math.round(f.throttle)}%`, 1028, 0.19, 14, activeThr > 0 ? thrColor : muted, 'right', 48, 700);

  // Faixa 2: BRAKE + 18 blocos vermelhos + %
  label('BRAKE', 726, 0.54, 13, white, 'left', 65, 700);
  const activeBrk = Math.round((clamp(f.brake, 0, 100) / 100) * PEDAL_BLOCKS);
  for (let i = 0; i < PEDAL_BLOCKS; i++) {
    const bx = 812 + i * 9;
    ctx.save();
    ctx.translate(bx, rowY(bx, 0.54));
    ctx.rotate(angle(bx));
    drawRoundRect(ctx, -3, -7.5, 6, 15, 1);
    ctx.fillStyle = i < activeBrk ? brkColor : 'rgba(92, 26, 32, 0.42)';
    ctx.fill();
    ctx.restore();
  }
  label(`${Math.round(f.brake)}%`, 1028, 0.54, 14, activeBrk > 0 ? brkColor : '#C85A64', 'right', 48, 700);

  // Faixa 3: Régua de Marchas R N 1 2 3 4 5 6 7 8 com caixa sólida F1 TV na marcha ativa
  const gears = ['R', 'N', '1', '2', '3', '4', '5', '6', '7', '8'];
  gears.forEach((g, i) => {
    const gx = 728 + i * 30;
    const isAct = g === f.gear;
    ctx.save();
    ctx.translate(gx, rowY(gx, 0.85));
    ctx.rotate(angle(gx));
    if (isAct) {
      drawRoundRect(ctx, -11.5, -12.5, 23, 25, 2.5);
      ctx.fillStyle = gearActiveBg;
      ctx.fill();
    }
    ctx.font = `700 17px "Titillium Web", "Segoe UI", sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = isAct ? '#0D0E14' : white;
    ctx.fillText(g, 0, 0.5);
    ctx.restore();
  });

  // Temperaturas dos pneus opcionais
  if (cfg.showTyres && f.tyres) {
    ctx.font = '700 11px "Titillium Web", sans-serif';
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
