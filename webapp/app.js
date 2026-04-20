const API_BASE = "/api";
let styles = [];

let selectedStyle = null;
let measurements = null;
let measurementId = "";
let customizationId = "";
const caseImages = {
  front: "",
  side: "",
  back: "",
  before: "",
  after: ""
};

function renderStyleCards() {
  const box = document.getElementById("styleCards");
  box.innerHTML = "";
  if (!styles.length) {
    box.innerHTML = "<div class=\"result\">暂无款式，请检查本地服务是否启动。</div>";
    return;
  }
  styles.forEach((s) => {
    const el = document.createElement("div");
    el.className = "card";
    el.innerHTML = `<h3>${s.name}</h3><p>${s.tags}</p><button>选择此款</button>`;
    el.querySelector("button").addEventListener("click", () => {
      selectedStyle = s;
      alert(`已选择：${s.name}`);
    });
    box.appendChild(el);
  });
}

function applyTheme(theme) {
  const normalized = theme === "business" ? "business" : "china";
  document.body.setAttribute("data-theme", normalized);

  const businessBtn = document.getElementById("themeBusiness");
  const chinaBtn = document.getElementById("themeChina");
  if (businessBtn && chinaBtn) {
    businessBtn.classList.toggle("is-active", normalized === "business");
    chinaBtn.classList.toggle("is-active", normalized === "china");
  }

  localStorage.setItem("fitTailorTheme", normalized);
}

async function loadStyles() {
  try {
    const res = await fetch(`${API_BASE}/styles`);
    const data = await res.json();
    styles = data.styles || [];
    selectedStyle = styles[0] || null;
    renderStyleCards();
  } catch (_e) {
    renderStyleCards();
  }
}

function calcMeasurements(height, weight) {
  const w = weight || 54;
  const bust = (height * 0.52 + w * 0.08).toFixed(1);
  const waist = (height * 0.39 + w * 0.06).toFixed(1);
  const hip = (height * 0.54 + w * 0.07).toFixed(1);
  const shoulder = (height * 0.23).toFixed(1);
  const sleeve = (height * 0.33).toFixed(1);
  return { bust, waist, hip, shoulder, sleeve, confidence: 0.84 };
}

function toggleAvatarPlaceholder(show) {
  ["avatarHead", "avatarBody", "avatarLegL", "avatarLegR"].forEach((id) => {
    const el = document.getElementById(id);
    if (el) {
      el.style.display = show ? "block" : "none";
    }
  });
}

function renderPatternPreview(m, params) {
  const container = document.getElementById("patternPreview");
  if (!m) return;

  const bust = m.bust || 90;
  const waist = m.waist || 70;
  const shoulder = m.shoulder || 40;
  const offset = params.offset || 0;

  // 模拟根据参数调整版型尺寸
  const scale = 0.8;
  const frontW = (bust / 4) * scale;
  const frontH = (100 + offset * 2) * scale;
  const sleeveW = (shoulder * 0.4) * scale;
  const sleeveH = 45 * scale;

  container.innerHTML = `
    <div class="pattern-pieces">
      <div class="pattern-piece" style="height: ${frontH}px; width: ${frontW}px;">
        <span>前身片</span>
        <div class="piece-shape" style="border-radius: 40% 10% 5% 5% / 20% 10% 5% 5%;"></div>
        <span>B:${bust}</span>
      </div>
      <div class="pattern-piece" style="height: ${frontH}px; width: ${frontW}px;">
        <span>后身片</span>
        <div class="piece-shape" style="border-radius: 10% 40% 5% 5% / 10% 20% 5% 5%;"></div>
        <span>W:${waist}</span>
      </div>
      <div class="pattern-piece" style="height: ${sleeveH}px; width: ${sleeveW}px;">
        <span>袖片 x2</span>
        <div class="piece-shape" style="border-radius: 50% 50% 10% 10% / 30% 30% 10% 10%;"></div>
        <span>S:${shoulder}</span>
      </div>
    </div>
  `;
}

document.getElementById("extractBtn").addEventListener("click", async () => {
  const height = Number(document.getElementById("height").value || 168);
  const weight = Number(document.getElementById("weight").value || 54);

  const front = document.getElementById("frontPhoto").files[0];
  const side = document.getElementById("sidePhoto").files[0];
  const back = document.getElementById("backPhoto").files[0];
  if (!front || !side || !back) {
    alert("请上传正面、侧面、背面三张照片");
    return;
  }

  const fd = new FormData();
  fd.append("front", front);
  fd.append("side", side);
  fd.append("back", back);
  fd.append("height", String(height));
  fd.append("weight", String(weight));

  try {
    const res = await fetch(`${API_BASE}/measurements/extract`, {
      method: "POST",
      body: fd,
    });
    const data = await res.json();
    if (!res.ok) {
      throw new Error(data.error || "量体失败");
    }

    measurementId = data.id;
    measurements = data.measurements;
    const extractedFromPhoto = !!(data.analysis && data.analysis.extractedFromPhoto);
    const face = data.analysis && data.analysis.front && data.analysis.front.faceBox;
    const bbox = data.analysis && data.analysis.front && data.analysis.front.bbox;
    document.getElementById("measureResult").innerHTML = `
      记录ID：${measurementId}<br>
      胸围：${measurements.bust} cm；腰围：${measurements.waist} cm；臀围：${measurements.hip} cm；
      肩宽：${measurements.shoulder} cm；袖长：${measurements.sleeve} cm；
      置信度：${measurements.confidence}<br>
      图像提取：${extractedFromPhoto ? "已启用（轮廓+面部检测）" : "未启用"}<br>
      轮廓框：${bbox ? `${bbox.width}x${bbox.height}` : "-"}；面部框：${face ? `${face.width}x${face.height}` : "-"}
    `;
  } catch (e) {
    // 后端不可用时保留本地演示逻辑
    measurements = calcMeasurements(height, weight);
    measurementId = "local-demo";
    const previewImage = document.getElementById("previewImage");
    previewImage.style.display = "none";
    toggleAvatarPlaceholder(true);
    document.getElementById("measureResult").innerHTML = `
      [离线演示模式] 胸围：${measurements.bust} cm；腰围：${measurements.waist} cm；臀围：${measurements.hip} cm；
      肩宽：${measurements.shoulder} cm；袖长：${measurements.sleeve} cm；
      置信度：${measurements.confidence}<br>
      提示：启动本地服务可获得真实本地持久化能力（${e.message}）
    `;
  }
});

document.getElementById("lengthOffset").addEventListener("input", (e) => {
  document.getElementById("lengthVal").textContent = e.target.value;
});

document.getElementById("previewBtn").addEventListener("click", async () => {
  if (!measurements) {
    alert("请先提取身体参数");
    return;
  }

  if (!selectedStyle) {
    alert("请先选择款式");
    return;
  }

  const fit = document.getElementById("fit").value;
  const collar = document.getElementById("collar").value;
  const color = document.getElementById("color").value;
  const offset = Number(document.getElementById("lengthOffset").value);

  const body = document.getElementById("avatarBody");
  body.style.background = color;
  body.style.height = `${110 + offset * 4}px`;

  try {
    const customRes = await fetch(`${API_BASE}/customizations`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        measurementId,
        styleId: selectedStyle.id,
        params: { fit, collar, color, offset },
      }),
    });
    const customData = await customRes.json();
    if (!customRes.ok) {
      throw new Error(customData.error || "定制保存失败");
    }

    customizationId = customData.id;
    const previewRes = await fetch(`${API_BASE}/preview/${customizationId}`, {
      method: "POST",
    });
    const previewData = await previewRes.json();
    if (!previewRes.ok) {
      throw new Error(previewData.error || "预览失败");
    }

    const previewImage = document.getElementById("previewImage");
    if (previewData.previewImage) {
      previewImage.src = `${previewData.previewImage}?t=${Date.now()}`;
      previewImage.style.display = "block";
      toggleAvatarPlaceholder(false);
    } else {
      previewImage.style.display = "none";
      toggleAvatarPlaceholder(true);
    }

    document.getElementById("previewSummary").innerHTML = `
      已生成预期效果：<br>
      定制ID：${customizationId}<br>
      ${previewData.summary}<br>
      融合图：${previewData.previewImage ? "已根据上传正面照生成" : "未生成"}<br>
      图像提取校验：${previewData.analysis && previewData.analysis.extractedFromPhoto ? "人体轮廓/面部框来自上传照片" : "未启用图像提取"}<br>
      核心方法：${previewData.renderMethod ? `${previewData.renderMethod.segmentation}；${previewData.renderMethod.face}；${previewData.renderMethod.fusion}` : "-"}
    `;

    renderPatternPreview(previewData.measurement, previewData.params);
  } catch (_e) {
    customizationId = `custom-local-${Date.now()}`;
    const previewImage = document.getElementById("previewImage");
    previewImage.style.display = "none";
    toggleAvatarPlaceholder(true);
    document.getElementById("previewSummary").innerHTML = `
      [离线演示模式] 已生成预期效果：<br>
      款式：${selectedStyle.name}；版型：${fit}；领型：${collar}；衣长偏移：${offset} cm。<br>
      视觉建议：肩线更平衡、腰线更利落，适合通勤与正式场景。
    `;
  }
});

document.getElementById("exportBtn").addEventListener("click", async () => {
  if (!customizationId) {
    alert("请先生成预期效果（会创建定制记录）");
    return;
  }

  let files = [];
  try {
    const res = await fetch(`${API_BASE}/export/patterns/${customizationId}`, {
      method: "POST",
    });
    const data = await res.json();
    if (!res.ok) {
      throw new Error(data.error || "图纸导出失败");
    }
    files = data.files || [];
  } catch (_e) {
    files = [
      { name: "Pattern.dxf" },
      { name: "Pattern.pdf" },
      { name: "Pattern.svg" },
      { name: "SpecSheet.pdf" },
      { name: "FabricAndTrim.csv" },
    ];
  }

  const list = document.getElementById("exportList");
  list.innerHTML = "";

  files.forEach((f) => {
    const li = document.createElement("li");
    const a = document.createElement("a");
    if (f.url) {
      a.href = f.url;
      a.download = f.name;
      a.textContent = `下载 ${f.name}`;
    } else {
      const blob = new Blob([`Demo file: ${f.name}`], { type: "text/plain;charset=utf-8" });
      a.href = URL.createObjectURL(blob);
      a.download = f.name;
      a.textContent = `下载 ${f.name}`;
    }
    li.appendChild(a);
    list.appendChild(li);
  });
});

function escapeHtml(value) {
  return String(value)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#039;");
}

function renderCaseThumbs() {
  const thumbRoot = document.getElementById("caseThumbs");
  const map = [
    ["front", "正面"],
    ["side", "侧面"],
    ["back", "背面"],
    ["before", "定制前"],
    ["after", "定制后"]
  ];

  thumbRoot.innerHTML = map.map(([key, title]) => {
    const img = caseImages[key]
      ? `<img src="${caseImages[key]}" alt="${title}">`
      : "<img alt=\"未上传\">";
    return `<div class="thumb">${img}<p>${title}</p></div>`;
  }).join("");
}

function bindCaseUpload(inputId, key) {
  document.getElementById(inputId).addEventListener("change", (e) => {
    const file = e.target.files && e.target.files[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      caseImages[key] = String(reader.result || "");
      renderCaseThumbs();
    };
    reader.readAsDataURL(file);
  });
}

function getCurrentCustomization() {
  return {
    fit: document.getElementById("fit").value,
    collar: document.getElementById("collar").value,
    color: document.getElementById("color").value,
    offset: Number(document.getElementById("lengthOffset").value)
  };
}

document.getElementById("exportCaseBtn").addEventListener("click", () => {
  if (!measurements) {
    alert("请先完成量体参数提取，再导出真人案例页");
    return;
  }

  const missing = Object.entries(caseImages)
    .filter(([, v]) => !v)
    .map(([k]) => k);
  if (missing.length) {
    alert(`请先上传完整照片：${missing.join(", ")}`);
    return;
  }

  const name = escapeHtml(document.getElementById("caseName").value || "用户A");
  const age = escapeHtml(document.getElementById("caseAge").value || "29");
  const scene = escapeHtml(document.getElementById("caseScene").value || "商务发布会");
  const c = getCurrentCustomization();
  const now = new Date().toLocaleString();

  const reportHtml = `<!doctype html>
<html lang="zh-CN">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>真人案例页_${name}</title>
  <style>
    body { font-family: "Microsoft YaHei", sans-serif; margin: 0; background: #f8f4ee; color: #1f2a2a; }
    .wrap { max-width: 1080px; margin: 24px auto; background: #fff; border: 1px solid #ddd6cc; border-radius: 14px; padding: 18px; }
    h1 { color: #8a2f24; margin: 0 0 6px; }
    .meta { color: #586868; margin-bottom: 14px; }
    .grid { display: grid; gap: 12px; }
    .g3 { grid-template-columns: repeat(3, 1fr); }
    .g2 { grid-template-columns: repeat(2, 1fr); }
    .card { border: 1px solid #d6ddd8; border-radius: 10px; padding: 10px; background: #fbfdfc; }
    img { width: 100%; height: 280px; object-fit: cover; border-radius: 8px; background: #e8efea; }
    .row { margin: 8px 0; color: #586868; }
    @media (max-width: 900px) { .g3, .g2 { grid-template-columns: 1fr; } img { height: 220px; } }
  </style>
</head>
<body>
  <div class="wrap">
    <h1>FitTailor 真人案例页</h1>
    <div class="meta">姓名：${name}｜年龄：${age}｜场景：${scene}｜导出时间：${escapeHtml(now)}</div>

    <h2>原始拍摄（量体输入）</h2>
    <div class="grid g3">
      <div class="card"><img src="${caseImages.front}" alt="front"><div class="row">front（正面）</div></div>
      <div class="card"><img src="${caseImages.side}" alt="side"><div class="row">side（侧面）</div></div>
      <div class="card"><img src="${caseImages.back}" alt="back"><div class="row">back（背面）</div></div>
    </div>

    <h2>定制前后对比</h2>
    <div class="grid g2">
      <div class="card"><img src="${caseImages.before}" alt="before"><div class="row">before（定制前）</div></div>
      <div class="card"><img src="${caseImages.after}" alt="after"><div class="row">after（定制后）</div></div>
    </div>

    <h2>量体参数与定制结果</h2>
    <div class="card">
      <div class="row">量体：胸围 ${measurements.bust} cm，腰围 ${measurements.waist} cm，臀围 ${measurements.hip} cm，肩宽 ${measurements.shoulder} cm，袖长 ${measurements.sleeve} cm，置信度 ${measurements.confidence}</div>
      <div class="row">款式：${escapeHtml(selectedStyle.name)}；版型：${escapeHtml(c.fit)}；领型：${escapeHtml(c.collar)}；衣长偏移：${c.offset} cm；颜色：${escapeHtml(c.color)}</div>
      <div class="row">导出文件建议：Pattern.dxf / Pattern.pdf / Pattern.svg / SpecSheet.pdf / FabricAndTrim.csv</div>
    </div>
  </div>
</body>
</html>`;

  const blob = new Blob([reportHtml], { type: "text/html;charset=utf-8" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = `真人案例页_${name}.html`;
  a.click();

  document.getElementById("caseExportResult").textContent = "已生成并下载真人案例页（HTML）。";
});

bindCaseUpload("caseFront", "front");
bindCaseUpload("caseSide", "side");
bindCaseUpload("caseBack", "back");
bindCaseUpload("caseBefore", "before");
bindCaseUpload("caseAfter", "after");
renderCaseThumbs();
toggleAvatarPlaceholder(true);

document.getElementById("themeBusiness").addEventListener("click", () => applyTheme("business"));
document.getElementById("themeChina").addEventListener("click", () => applyTheme("china"));

const savedTheme = localStorage.getItem("fitTailorTheme") || "china";
applyTheme(savedTheme);

loadStyles();
