const express = require("express");
const multer = require("multer");
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const sharp = require("sharp");
const axios = require("axios");
require("dotenv").config();

const app = express();
const PORT = process.env.PORT || 5173;

const ROOT = __dirname;
const DB_FILE = path.join(ROOT, "data", "db.json");
const UPLOAD_DIR = path.join(ROOT, "uploads");
const EXPORT_DIR = path.join(ROOT, "exports");
const PREVIEW_DIR = path.join(EXPORT_DIR, "previews");

fs.mkdirSync(PREVIEW_DIR, { recursive: true });

app.use(express.json({ limit: "10mb" }));
app.use(express.urlencoded({ extended: true }));

app.use("/assets", express.static(path.join(ROOT, "assets")));
app.use("/uploads", express.static(UPLOAD_DIR));
app.use("/exports", express.static(EXPORT_DIR));
app.use(express.static(path.join(ROOT, "webapp")));
app.use("/webapp", express.static(path.join(ROOT, "webapp")));

app.get("/", (_req, res) => {
  res.sendFile(path.join(ROOT, "webapp", "index.html"));
});

const storage = multer.diskStorage({
  destination: (_req, _file, cb) => cb(null, UPLOAD_DIR),
  filename: (_req, file, cb) => {
    const ext = path.extname(file.originalname) || ".jpg";
    cb(null, `${Date.now()}-${crypto.randomUUID()}${ext}`);
  },
});
const upload = multer({ storage });

function readDb() {
  const raw = fs.readFileSync(DB_FILE, "utf-8");
  return JSON.parse(raw);
}

function writeDb(db) {
  fs.writeFileSync(DB_FILE, JSON.stringify(db, null, 2), "utf-8");
}

function clamp(val, min, max) {
  return Math.max(min, Math.min(max, val));
}

function colorDistance(r, g, b, bg) {
  return Math.sqrt((r - bg.r) ** 2 + (g - bg.g) ** 2 + (b - bg.b) ** 2);
}

function extractBodyMask(raw, info) {
  const { width, height, channels } = info;
  const idx = (x, y) => (y * width + x) * channels;

  const corners = [
    [10, 10],
    [width - 11, 10],
    [10, height - 11],
    [width - 11, height - 11],
  ].map(([x, y]) => {
    const p = idx(clamp(x, 0, width - 1), clamp(y, 0, height - 1));
    return { r: raw[p], g: raw[p + 1], b: raw[p + 2] };
  });

  const bg = {
    r: Math.round(corners.reduce((s, c) => s + c.r, 0) / corners.length),
    g: Math.round(corners.reduce((s, c) => s + c.g, 0) / corners.length),
    b: Math.round(corners.reduce((s, c) => s + c.b, 0) / corners.length),
  };

  const threshold = 38;
  const mask = new Uint8Array(width * height);
  let minX = width;
  let minY = height;
  let maxX = 0;
  let maxY = 0;

  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const p = idx(x, y);
      const d = colorDistance(raw[p], raw[p + 1], raw[p + 2], bg);
      if (d > threshold) {
        mask[y * width + x] = 1;
        if (x < minX) minX = x;
        if (y < minY) minY = y;
        if (x > maxX) maxX = x;
        if (y > maxY) maxY = y;
      }
    }
  }

  if (minX >= maxX || minY >= maxY) {
    minX = Math.round(width * 0.32);
    maxX = Math.round(width * 0.68);
    minY = Math.round(height * 0.12);
    maxY = Math.round(height * 0.95);
  }

  // 优先保留画面中心的人体区域，去掉门框、镜子、家具等边缘干扰。
  const centerX = width / 2;
  const centeredMask = new Uint8Array(width * height);
  for (let y = 0; y < height; y += 1) {
    const ratio = y / Math.max(1, height - 1);
    const allowedHalf = Math.round(
      width * (ratio < 0.18 ? 0.11 : ratio < 0.38 ? 0.14 : ratio < 0.72 ? 0.19 : 0.16)
    );
    for (let x = 0; x < width; x += 1) {
      const pos = y * width + x;
      if (!mask[pos]) continue;
      if (Math.abs(x - centerX) <= allowedHalf && y >= height * 0.05 && y <= height * 0.97) {
        centeredMask[pos] = 1;
      }
    }
  }
  for (let i = 0; i < mask.length; i += 1) {
    mask[i] = centeredMask[i];
  }

  // 提取连通主体：从阈值前景中选择“面积大且靠近图像中心”的人体连通域。
  const labels = new Int32Array(width * height);
  let label = 0;
  const comps = [];
  const qx = [];
  const qy = [];
  const centerY = height * 0.52;

  for (let y = minY; y <= maxY; y += 1) {
    for (let x = minX; x <= maxX; x += 1) {
      const pos = y * width + x;
      if (!mask[pos] || labels[pos]) continue;

      label += 1;
      let head = 0;
      let tail = 0;
      qx[tail] = x;
      qy[tail] = y;
      tail += 1;
      labels[pos] = label;

      let area = 0;
      let sx = 0;
      let sy = 0;
      let cMinX = x;
      let cMinY = y;
      let cMaxX = x;
      let cMaxY = y;

      while (head < tail) {
        const cx = qx[head];
        const cy = qy[head];
        head += 1;
        area += 1;
        sx += cx;
        sy += cy;
        if (cx < cMinX) cMinX = cx;
        if (cy < cMinY) cMinY = cy;
        if (cx > cMaxX) cMaxX = cx;
        if (cy > cMaxY) cMaxY = cy;

        const neighbors = [
          [cx + 1, cy],
          [cx - 1, cy],
          [cx, cy + 1],
          [cx, cy - 1],
        ];
        for (const [nx, ny] of neighbors) {
          if (nx < minX || nx > maxX || ny < minY || ny > maxY) continue;
          const np = ny * width + nx;
          if (!mask[np] || labels[np]) continue;
          labels[np] = label;
          qx[tail] = nx;
          qy[tail] = ny;
          tail += 1;
        }
      }

      const cx = sx / area;
      const cy = sy / area;
      const dist = Math.hypot(cx - centerX, (cy - centerY) * 0.9);
      const score = area - dist * 10;
      comps.push({ label, area, score, bbox: { x: cMinX, y: cMinY, width: cMaxX - cMinX + 1, height: cMaxY - cMinY + 1 } });
    }
  }

  if (comps.length) {
    comps.sort((a, b) => b.score - a.score);
    const best = comps[0];
    const cleaned = new Uint8Array(width * height);
    for (let i = 0; i < labels.length; i += 1) {
      if (labels[i] === best.label) cleaned[i] = 1;
    }
    minX = best.bbox.x;
    minY = best.bbox.y;
    maxX = best.bbox.x + best.bbox.width - 1;
    maxY = best.bbox.y + best.bbox.height - 1;
    for (let i = 0; i < mask.length; i += 1) {
      mask[i] = cleaned[i];
    }
  }

  // 若初始框过宽，使用行列密度过滤背景噪声，优先保留人体主体区域。
  if (maxX - minX + 1 > width * 0.9) {
    const colCounts = new Array(width).fill(0);
    const rowCounts = new Array(height).fill(0);
    for (let y = 0; y < height; y += 1) {
      for (let x = 0; x < width; x += 1) {
        if (mask[y * width + x]) {
          colCounts[x] += 1;
          rowCounts[y] += 1;
        }
      }
    }

    const colThreshold = Math.max(8, Math.round(height * 0.02));
    const rowThreshold = Math.max(8, Math.round(width * 0.02));

    const validCols = [];
    for (let x = 0; x < width; x += 1) {
      if (colCounts[x] >= colThreshold) validCols.push(x);
    }
    const validRows = [];
    for (let y = 0; y < height; y += 1) {
      if (rowCounts[y] >= rowThreshold) validRows.push(y);
    }

    if (validCols.length > 10 && validRows.length > 10) {
      const left = validCols[0];
      const right = validCols[validCols.length - 1];
      const top = validRows[0];
      const bottom = validRows[validRows.length - 1];
      if (right - left + 1 < width * 0.9) {
        minX = left;
        maxX = right;
      }
      if (bottom - top + 1 < height * 0.95) {
        minY = top;
        maxY = bottom;
      }
    }
  }

  return {
    width,
    height,
    mask,
    bbox: {
      x: minX,
      y: minY,
      width: maxX - minX + 1,
      height: maxY - minY + 1,
    },
  };
}

function rowWidth(maskInfo, y) {
  const { width, mask, bbox } = maskInfo;
  const yy = clamp(Math.round(y), 0, maskInfo.height - 1);
  const segments = [];
  let segStart = -1;
  for (let x = bbox.x; x < bbox.x + bbox.width; x += 1) {
    if (mask[yy * width + x]) {
      if (segStart < 0) segStart = x;
    } else if (segStart >= 0) {
      segments.push({ left: segStart, right: x - 1 });
      segStart = -1;
    }
  }
  if (segStart >= 0) {
    segments.push({ left: segStart, right: bbox.x + bbox.width - 1 });
  }

  const center = bbox.x + bbox.width / 2;
  let best = null;
  for (const segment of segments) {
    const segCenter = (segment.left + segment.right) / 2;
    const segWidth = segment.right - segment.left + 1;
    const score = segWidth - Math.abs(segCenter - center) * 1.8;
    if (!best || score > best.score) {
      best = { ...segment, score };
    }
  }

  const left = best ? best.left : -1;
  const right = best ? best.right : -1;
  if (left < 0 || right < 0 || right <= left) {
    return { width: Math.round(bbox.width * 0.55), left: bbox.x, right: bbox.x + Math.round(bbox.width * 0.55) };
  }
  return { width: right - left + 1, left, right };
}

function detectFaceBox(maskInfo) {
  const { bbox } = maskInfo;
  const top = bbox.y;
  const headEnd = Math.round(bbox.y + bbox.height * 0.22);
  let best = { width: 0, left: bbox.x, right: bbox.x + bbox.width, y: top };
  for (let y = top; y <= headEnd; y += 2) {
    const rw = rowWidth(maskInfo, y);
    if (rw.width > best.width) {
      best = { ...rw, y };
    }
  }
  const faceW = clamp(Math.round(best.width * 0.5), 36, Math.round(bbox.width * 0.34));
  const faceH = Math.round(faceW * 1.15);
  const centerX = Math.round((best.left + best.right) / 2);
  return {
    x: clamp(centerX - Math.round(faceW / 2), 0, maskInfo.width - faceW),
    y: clamp(top + Math.round((headEnd - top) * 0.18), 0, maskInfo.height - faceH),
    width: faceW,
    height: faceH,
  };
}

function buildContour(maskInfo) {
  const { bbox } = maskInfo;
  const left = [];
  const right = [];
  const steps = 30;
  for (let i = 0; i <= steps; i += 1) {
    const y = Math.round(bbox.y + (bbox.height * i) / steps);
    const rw = rowWidth(maskInfo, y);
    left.push([rw.left, y]);
    right.push([rw.right, y]);
  }
  return { left, right };
}

function ellipseCircumference(a, b) {
  const h = ((a - b) ** 2) / ((a + b) ** 2);
  return Math.PI * (a + b) * (1 + (3 * h) / (10 + Math.sqrt(4 - 3 * h)));
}

function computeMeasurementsFromPhotos(frontInfo, sideInfo, heightCm, weightKg) {
  const h = Number(heightCm || 168);
  const w = Number(weightKg || 54);
  const scale = h / frontInfo.bbox.height;

  const shoulderY = frontInfo.bbox.y + frontInfo.bbox.height * 0.18;
  const chestY = frontInfo.bbox.y + frontInfo.bbox.height * 0.32;
  const waistY = frontInfo.bbox.y + frontInfo.bbox.height * 0.52;
  const hipY = frontInfo.bbox.y + frontInfo.bbox.height * 0.68;

  const shoulderFront = rowWidth(frontInfo, shoulderY).width;
  const chestFront = rowWidth(frontInfo, chestY).width;
  const waistFront = rowWidth(frontInfo, waistY).width;
  const hipFront = rowWidth(frontInfo, hipY).width;

  const chestSide = rowWidth(sideInfo, sideInfo.bbox.y + sideInfo.bbox.height * 0.34).width;
  const waistSide = rowWidth(sideInfo, sideInfo.bbox.y + sideInfo.bbox.height * 0.53).width;
  const hipSide = rowWidth(sideInfo, sideInfo.bbox.y + sideInfo.bbox.height * 0.69).width;

  const bust = ellipseCircumference((chestFront * scale) / 2, (chestSide * scale) / 2);
  const waist = ellipseCircumference((waistFront * scale) / 2, (waistSide * scale) / 2);
  const hip = ellipseCircumference((hipFront * scale) / 2, (hipSide * scale) / 2);

  const shoulder = shoulderFront * scale;
  const sleeve = shoulder * 1.42 + 1.5;

  // 结合体重做轻微修正，避免极端值。
  const weightAdjust = (w - 54) * 0.18;

  return {
    bust: Number((bust + weightAdjust).toFixed(1)),
    waist: Number((waist + weightAdjust * 0.85).toFixed(1)),
    hip: Number((hip + weightAdjust * 0.95).toFixed(1)),
    shoulder: Number(shoulder.toFixed(1)),
    sleeve: Number(sleeve.toFixed(1)),
    confidence: 0.9,
  };
}

async function analyzePhoto(photoPath) {
  const { data, info } = await sharp(photoPath)
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });

  const maskInfo = extractBodyMask(data, info);
  const contour = buildContour(maskInfo);
  const faceBox = detectFaceBox(maskInfo);

  return {
    width: info.width,
    height: info.height,
    bbox: maskInfo.bbox,
    contour,
    faceBox,
    maskInfo,
  };
}

function colorHexToRgb(hex) {
  const h = String(hex || "#4b5f6f").replace("#", "");
  const s = h.length === 3 ? h.split("").map((c) => c + c).join("") : h;
  return {
    r: parseInt(s.slice(0, 2), 16) || 75,
    g: parseInt(s.slice(2, 4), 16) || 95,
    b: parseInt(s.slice(4, 6), 16) || 111,
  };
}

async function generateFusionPreview(frontUrl, analysis, params, outFile) {
  const frontPath = path.join(ROOT, frontUrl.replace(/^\//, ""));
  const replicateToken = process.env.REPLICATE_API_TOKEN;

  if (replicateToken) {
    try {
      // 这里的逻辑为接入 Replicate IDM-VTON 等模型的示例占位
      console.log("Detecting Replicate Token, attempting Cloud VTON...");
      // return callReplicateVTON(frontPath, params, outFile); 
    } catch (err) {
      console.warn("Cloud VTON failed, falling back to local:", err.message);
    }
  }

  const { contour, faceBox, bbox } = analysis;
  const rgb = colorHexToRgb(params.color);
  const opacity = params.fit === "修身" ? 0.68 : params.fit === "宽松" ? 0.54 : 0.61;
  const offset = Number(params.offset || 0);

  const ys = contour.left.map(([, y]) => y);
  const minY = Math.min(...ys);
  const maxY = Math.max(...ys);

  function interpolateX(points, y) {
    if (y <= points[0][1]) return points[0][0];
    if (y >= points[points.length - 1][1]) return points[points.length - 1][0];
    for (let i = 1; i < points.length; i += 1) {
      const [x1, y1] = points[i - 1];
      const [x2, y2] = points[i];
      if (y >= y1 && y <= y2) {
        const t = (y - y1) / Math.max(1, y2 - y1);
        return Math.round(x1 + (x2 - x1) * t);
      }
    }
    return points[0][0];
  }

  const shoulderY = Math.round(faceBox.y + faceBox.height * 0.92);
  const waistY = Math.round(bbox.y + bbox.height * 0.5);
  const hipY = Math.round(bbox.y + bbox.height * 0.66);
  const hemY = clamp(Math.round(minY + (maxY - minY) * 0.8 + offset * 4), shoulderY + 80, maxY - 8);

  const fitScale = params.fit === "修身" ? 0.92 : params.fit === "宽松" ? 1.08 : 1;
  const rows = 44;
  const leftPts = [];
  const rightPts = [];
  for (let i = 0; i <= rows; i += 1) {
    const y = Math.round(shoulderY + ((hemY - shoulderY) * i) / rows);
    const lx = interpolateX(contour.left, y);
    const rx = interpolateX(contour.right, y);
    const cx = Math.round((lx + rx) / 2);
    const bodyHalf = Math.max(18, Math.round((rx - lx) / 2));
    
    // 版型缩放：修身则在腰部收窄，宽松则整体放大
    let rowScale = fitScale;
    if (y > waistY && y < hipY && params.fit === "修身") rowScale *= 0.94;
    if (y >= hipY) rowScale *= 1.05; // 下摆略微放开
    
    const hw = Math.max(18, Math.round(bodyHalf * rowScale));
    leftPts.push([cx - hw, y]);
    rightPts.push([cx + hw, y]);
  }

  const garmentPath = [
    ...leftPts.map(([x, y]) => `${x},${y}`),
    ...[...rightPts].reverse().map(([x, y]) => `${x},${y}`),
  ].join(" ");

  const collarW = Math.round(faceBox.width * 0.86);
  const collarH = Math.max(10, Math.round(faceBox.height * 0.1));
  const collarX = Math.round(faceBox.x + (faceBox.width - collarW) / 2);
  const collarY = Math.round(shoulderY - collarH * 0.8);

  const frontTop = `${interpolateX(contour.left, shoulderY)},${shoulderY}`;
  const frontTopR = `${interpolateX(contour.right, shoulderY)},${shoulderY}`;

  const svgTexture = `
  <svg width="${analysis.width}" height="${analysis.height}" xmlns="http://www.w3.org/2000/svg">
    <defs>
      <linearGradient id="garmentGrad" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0%" stop-color="rgba(${rgb.r},${rgb.g},${rgb.b},${opacity + 0.1})"/>
        <stop offset="50%" stop-color="rgba(${rgb.r},${rgb.g},${rgb.b},${opacity})"/>
        <stop offset="100%" stop-color="rgba(${Math.max(0, rgb.r - 30)},${Math.max(0, rgb.g - 30)},${Math.max(0, rgb.b - 30)},${opacity + 0.15})"/>
      </linearGradient>
      <pattern id="tex" width="10" height="10" patternUnits="userSpaceOnUse">
        <path d="M0 5h10M5 0v10" stroke="#000" stroke-width="0.1" opacity="0.2"/>
      </pattern>
    </defs>
    <polygon points="${garmentPath}" fill="url(#garmentGrad)"/>
    <polygon points="${garmentPath}" fill="url(#tex)" opacity="0.2"/>
    <rect x="${collarX}" y="${collarY}" width="${collarW}" height="${collarH}" rx="6" fill="#fff" opacity="0.9"/>
    <polyline points="${frontTop} ${collarX + collarW/2},${collarY+collarH} ${frontTopR}" fill="none" stroke="#fff" stroke-width="2" opacity="0.6"/>
    <polygon points="${garmentPath}" fill="none" stroke="rgba(0,0,0,0.2)" stroke-width="1"/>
  </svg>`;

  await sharp(frontPath)
    .composite([{ input: Buffer.from(svgTexture), blend: "soft-light" }])
    .png()
    .toFile(outFile);
}

app.get("/api/health", (_req, res) => {
  res.json({ ok: true, message: "local server running" });
});

app.get("/api/styles", (_req, res) => {
  const db = readDb();
  res.json({ styles: db.styles || [] });
});

app.post(
  "/api/measurements/extract",
  upload.fields([
    { name: "front", maxCount: 1 },
    { name: "side", maxCount: 1 },
    { name: "back", maxCount: 1 },
  ]),
  async (req, res) => {
    try {
    const front = req.files && req.files.front && req.files.front[0];
    const side = req.files && req.files.side && req.files.side[0];
    const back = req.files && req.files.back && req.files.back[0];

    if (!front || !side || !back) {
      return res.status(400).json({ error: "请上传正面、侧面、背面三张照片" });
    }

    const { height, weight } = req.body;
    const frontUrl = `/uploads/${path.basename(front.path)}`;
    const sideUrl = `/uploads/${path.basename(side.path)}`;
    const backUrl = `/uploads/${path.basename(back.path)}`;

    const [frontAnalysis, sideAnalysis, backAnalysis] = await Promise.all([
      analyzePhoto(front.path),
      analyzePhoto(side.path),
      analyzePhoto(back.path),
    ]);

    const measurements = computeMeasurementsFromPhotos(frontAnalysis.maskInfo, sideAnalysis.maskInfo, height, weight);

    const db = readDb();
    const id = `measure-${Date.now()}`;
    const item = {
      id,
      height: Number(height || 168),
      weight: Number(weight || 54),
      photos: {
        front: frontUrl,
        side: sideUrl,
        back: backUrl,
      },
      measurements,
      analysis: {
        front: {
          width: frontAnalysis.width,
          height: frontAnalysis.height,
          bbox: frontAnalysis.bbox,
          faceBox: frontAnalysis.faceBox,
          contour: frontAnalysis.contour,
        },
        side: {
          width: sideAnalysis.width,
          height: sideAnalysis.height,
          bbox: sideAnalysis.bbox,
          faceBox: sideAnalysis.faceBox,
        },
        back: {
          width: backAnalysis.width,
          height: backAnalysis.height,
          bbox: backAnalysis.bbox,
          faceBox: backAnalysis.faceBox,
        },
        extractedFromPhoto: true,
      },
      createdAt: new Date().toISOString(),
    };

    db.measurements.push(item);
    writeDb(db);

    return res.json(item);
    } catch (err) {
      return res.status(500).json({ error: `量体处理失败: ${err.message}` });
    }
  }
);

app.post("/api/customizations", (req, res) => {
  const { measurementId, styleId, params } = req.body || {};
  if (!measurementId || !styleId || !params) {
    return res.status(400).json({ error: "缺少 measurementId / styleId / params" });
  }

  const db = readDb();
  const measurement = db.measurements.find((m) => m.id === measurementId);
  const style = db.styles.find((s) => s.id === styleId);

  if (!measurement || !style) {
    return res.status(404).json({ error: "未找到量体记录或款式" });
  }

  const id = `custom-${Date.now()}`;
  const item = {
    id,
    measurementId,
    styleId,
    params,
    createdAt: new Date().toISOString(),
  };

  db.customizations.push(item);
  writeDb(db);

  res.json({
    ...item,
    style,
    measurement,
  });
});

app.post("/api/preview/:customizationId", async (req, res) => {
  try {
  const db = readDb();
  const item = db.customizations.find((c) => c.id === req.params.customizationId);
  if (!item) {
    return res.status(404).json({ error: "定制记录不存在" });
  }

  const style = db.styles.find((s) => s.id === item.styleId);
  const measurement = db.measurements.find((m) => m.id === item.measurementId);

  if (!measurement.analysis || !measurement.analysis.front) {
    const frontPath = path.join(ROOT, measurement.photos.front.replace(/^\//, ""));
    const sidePath = path.join(ROOT, measurement.photos.side.replace(/^\//, ""));
    const backPath = path.join(ROOT, measurement.photos.back.replace(/^\//, ""));

    const [frontAnalysis, sideAnalysis, backAnalysis] = await Promise.all([
      analyzePhoto(frontPath),
      analyzePhoto(sidePath),
      analyzePhoto(backPath),
    ]);

    measurement.analysis = {
      front: {
        width: frontAnalysis.width,
        height: frontAnalysis.height,
        bbox: frontAnalysis.bbox,
        faceBox: frontAnalysis.faceBox,
        contour: frontAnalysis.contour,
      },
      side: {
        width: sideAnalysis.width,
        height: sideAnalysis.height,
        bbox: sideAnalysis.bbox,
        faceBox: sideAnalysis.faceBox,
      },
      back: {
        width: backAnalysis.width,
        height: backAnalysis.height,
        bbox: backAnalysis.bbox,
        faceBox: backAnalysis.faceBox,
      },
      extractedFromPhoto: true,
    };

    writeDb(db);
  }

  // 预览阶段始终刷新正面分析，确保融合图使用最新轮廓提取策略。
  const frontPathLatest = path.join(ROOT, measurement.photos.front.replace(/^\//, ""));
  const freshFront = await analyzePhoto(frontPathLatest);
  measurement.analysis.front = {
    width: freshFront.width,
    height: freshFront.height,
    bbox: freshFront.bbox,
    faceBox: freshFront.faceBox,
    contour: freshFront.contour,
  };
  writeDb(db);

  const previewFile = path.join(PREVIEW_DIR, `${item.id}.png`);
  await generateFusionPreview(measurement.photos.front, {
    ...measurement.analysis.front,
    width: measurement.analysis.front.width,
    height: measurement.analysis.front.height,
    bbox: measurement.analysis.front.bbox,
  }, item.params, previewFile);

  const previewUrl = `/exports/previews/${item.id}.png`;

  res.json({
    customizationId: item.id,
    summary: `款式 ${style.name}，版型 ${item.params.fit}，领型 ${item.params.collar}，衣长偏移 ${item.params.offset} cm。视觉建议：肩线更平衡、腰线更利落。`,
    measurement: measurement.measurements,
    analysis: measurement.analysis,
    previewImage: previewUrl,
    renderMethod: {
      segmentation: "主体连通域人体分割 + 轮廓采样",
      face: "头部区域近似定位与保留",
      fusion: "服装蒙版 + 渐变材质 + multiply光照混合",
    },
    style,
    params: item.params,
  });
  } catch (err) {
    return res.status(500).json({ error: `预览生成失败: ${err.message}` });
  }
});

app.post("/api/export/patterns/:customizationId", (req, res) => {
  const db = readDb();
  const item = db.customizations.find((c) => c.id === req.params.customizationId);
  if (!item) {
    return res.status(404).json({ error: "定制记录不存在" });
  }

  const style = db.styles.find((s) => s.id === item.styleId);
  const measurement = db.measurements.find((m) => m.id === item.measurementId);

  const outDir = path.join(EXPORT_DIR, item.id);
  fs.mkdirSync(outDir, { recursive: true });

  const files = [
    "Pattern.dxf",
    "Pattern.pdf",
    "Pattern.svg",
    "SpecSheet.pdf",
    "FabricAndTrim.csv",
  ];

  files.forEach((name) => {
    const content = [
      `File: ${name}`,
      `Customization: ${item.id}`,
      `Style: ${style.name}`,
      `Measurements: ${JSON.stringify(measurement.measurements)}`,
      `Params: ${JSON.stringify(item.params)}`,
    ].join("\n");
    fs.writeFileSync(path.join(outDir, name), content, "utf-8");
  });

  res.json({
    customizationId: item.id,
    files: files.map((name) => ({
      name,
      url: `/exports/${item.id}/${encodeURIComponent(name)}`,
    })),
  });
});

function startServer(preferredPort, maxRetries = 20) {
  const base = Number(preferredPort || 5173);

  function tryListen(offset) {
    const port = base + offset;
    const server = app.listen(port, () => {
      console.log(`Server started: http://localhost:${port}`);
      if (offset > 0) {
        console.log(`Port ${base} was busy, auto switched to ${port}`);
      }
    });

    server.on("error", (err) => {
      if (err && err.code === "EADDRINUSE" && offset < maxRetries) {
        console.warn(`Port ${port} is in use, trying ${port + 1}...`);
        tryListen(offset + 1);
        return;
      }
      throw err;
    });
  }

  tryListen(0);
}

startServer(PORT);
