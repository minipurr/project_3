/* =========================
   1. 設定資訊 (請填寫此區)
========================= */
const CONFIG = {
  CLIENT_ID: "1001328690909-q32ihplg99gli5vdbma8tmmnc4ilkour.apps.googleusercontent.com",
  SPREADSHEET_ID: "1sSVQzqj05zrIgshOS9UD7icSfj4UgfhMh1d2-nK-4Ig",
  SHEET_RECORDS: "記帳紀錄",
  SHEET_FIELDS: "欄位表",
  SCOPES: "https://www.googleapis.com/auth/spreadsheets"
};

/* =========================
   2. 全域狀態與 DOM 元件
========================= */
let accessToken = "";
let tokenClient = null;
let fieldOptions = { typeToCategories: {}, typeToPayments: {} };
let currentMonth = "";
let records = [];

const $ = (sel) => document.querySelector(sel);
const ui = {
  btnSignIn: $("#btnSignIn"), btnSignOut: $("#btnSignOut"),
  btnSubmit: $("#btnSubmit"), btnReload: $("#btnReload"), btnRefresh: $("#btnRefresh"),
  status: $("#status"), monthPicker: $("#monthPicker"),
  fDate: $("#fDate"), fType: $("#fType"), fCategory: $("#fCategory"), 
  fPayment: $("#fPayment"), fAmount: $("#fAmount"), fDescription: $("#fDescription"),
  sumIncome: $("#sumIncome"), sumExpense: $("#sumExpense"), sumNet: $("#sumNet"),
  categoryBreakdown: $("#categoryBreakdown"), paymentBreakdown: $("#paymentBreakdown"),
  recordsTbody: $("#recordsTbody"), recordForm: $("#recordForm")
};

/* =========================
   3. 初始化邏輯
========================= */
(function init() {
  const now = new Date();
  ui.fDate.valueAsDate = now;
  currentMonth = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`;
  ui.monthPicker.value = currentMonth;
  bindEvents();
})();

function bindEvents() {
  ui.btnSignIn.onclick = () => tokenClient.requestAccessToken({ prompt: "consent" });
  ui.btnSignOut.onclick = () => {
    google.accounts.oauth2.revoke(accessToken, () => {
      accessToken = "";
      toggleUi(false);
      setStatus("已登出", false);
    });
  };
  ui.fType.onchange = () => applyOptions(ui.fType.value);
  ui.monthPicker.onchange = () => { currentMonth = ui.monthPicker.value; reloadData(); };
  ui.btnReload.onclick = ui.btnRefresh.onclick = reloadData;
  ui.recordForm.onsubmit = async (e) => { e.preventDefault(); await submitData(); };
}

// GIS Callback
window.onGisLoaded = () => {
  tokenClient = google.accounts.oauth2.initTokenClient({
    client_id: CONFIG.CLIENT_ID, scope: CONFIG.SCOPES,
    callback: (resp) => {
      if (!resp.access_token) return;
      accessToken = resp.access_token;
      onAuthSuccess();
    }
  });
  ui.btnSignIn.disabled = false;
  setStatus("請登入 Google 帳號", false);
};

async function onAuthSuccess() {
  toggleUi(true);
  setStatus("登入成功，讀取設定中...", false);
  await loadFields();
  applyOptions(ui.fType.value);
  await reloadData();
}

/* =========================
   4. 資料操作 (API)
========================= */
async function loadFields() {
  setStatus("同步欄位選項...", false);
  // 讀取 A 到 C 欄的所有內容
  const data = await apiFetch(`${CONFIG.SHEET_FIELDS}!A:C`);
  const rows = data.values || [];
  
  // 重置資料集（我們現在不分收入/支出的 Set，直接抓取各欄獨立內容）
  const categories = new Set();
  const payments = new Set();

  // 跳過第一行標題，從第二行開始
  for (let i = 1; i < rows.length; i++) {
    const row = rows[i];
    
    // B 欄 (Index 1) 是分類
    if (row[1] && row[1].trim() !== "") {
      categories.add(row[1].trim());
    }
    
    // C 欄 (Index 2) 是付款方式
    if (row[2] && row[2].trim() !== "") {
      payments.add(row[2].trim());
    }
  }

  // 確保至少有一個預設值
  if (categories.size === 0) categories.add("其他");
  if (payments.size === 0) payments.add("現金");

  // 將結果存入全域變數，讓收入/支出共用這些項目
  fieldOptions.typeToCategories = { 支出: categories, 收入: categories };
  fieldOptions.typeToPayments = { 支出: payments, 收入: payments };
}

function applyOptions(type) {
  const cats = Array.from(fieldOptions.typeToCategories[type] || ["其他"]);
  const pays = Array.from(fieldOptions.typeToPayments[type] || ["現金"]);
  ui.fCategory.innerHTML = cats.map(c => `<option value="${c}">${c}</option>`).join("");
  ui.fPayment.innerHTML = pays.map(p => `<option value="${p}">${p}</option>`).join("");
}

async function reloadData() {
  setStatus("同步試算表資料...", false);
  const data = await apiFetch(`${CONFIG.SHEET_RECORDS}!A:G`);
  const rows = data.values || [];
  records = rows.slice(1).map(r => ({
    ID: r[0], Date: r[1], Type: r[2], Category: r[3], Amount: Number(r[4] || 0), Desc: r[5], Pay: r[6]
  })).filter(r => String(r.Date).startsWith(currentMonth));

  renderUI();
  setStatus(`更新完成：本月共 ${records.length} 筆紀錄`, false);
}

async function submitData() {
  ui.btnSubmit.disabled = true;
  const row = [Date.now().toString(), ui.fDate.value, ui.fType.value, ui.fCategory.value, ui.fAmount.value, ui.fDescription.value, ui.fPayment.value];
  try {
    await apiFetch(`${CONFIG.SHEET_RECORDS}!A:G:append?valueInputOption=USER_ENTERED`, {
      method: "POST", body: JSON.stringify({ values: [row] })
    });
    ui.fAmount.value = ""; ui.fDescription.value = "";
    await reloadData();
    setStatus("✅ 紀錄已成功寫入試算表", false);
  } catch (e) { setStatus("❌ 寫入失敗，請檢查權限", true); }
  ui.btnSubmit.disabled = false;
}

/* =========================
   5. UI渲染邏輯
========================= */
function renderUI() {
  // 1. 表格渲染
  ui.recordsTbody.innerHTML = records.sort((a,b)=>a.Date>b.Date?1:-1).map(r => `
    <tr><td>${r.Date}</td><td>${r.Type}</td><td>${r.Category}</td>
    <td class="right">${r.Amount.toLocaleString()}</td><td>${r.Desc}</td><td>${r.Pay}</td></tr>
  `).join("") || '<tr><td colspan="6" class="muted center">本月尚無紀錄</td></tr>';

  // 2. 總額統計
  let inc = 0, exp = 0;
  records.forEach(r => r.Type === "收入" ? inc += r.Amount : exp += r.Amount);
  ui.sumIncome.textContent = inc.toLocaleString();
  ui.sumExpense.textContent = exp.toLocaleString();
  ui.sumNet.textContent = (inc - exp).toLocaleString();

  // 3. 分類與支付統計
  renderBars(ui.categoryBreakdown, records.filter(r => r.Type === "支出"), "Category");
  renderBars(ui.paymentBreakdown, records.filter(r => r.Type === "支出"), "Pay");
}

function renderBars(container, items, key) {
  const map = new Map();
  let total = 0;
  items.forEach(r => {
    const val = r[key] || "未分類";
    map.set(val, (map.get(val) || 0) + r.Amount);
    total += r.Amount;
  });
  
  const sorted = Array.from(map.entries()).sort((a,b) => b[1] - a[1]);
  container.innerHTML = sorted.map(([name, amt]) => {
    const pct = total > 0 ? Math.round((amt / total) * 100) : 0;
    return `<div class="barRow"><div>${name}</div><div class="bar"><div style="width:${pct}%"></div></div><div class="right">${amt.toLocaleString()} (${pct}%)</div></div>`;
  }).join("") || '<div class="muted">無數據</div>';
}

/* =========================
   輔助工具
========================= */
async function apiFetch(range, opt = {}) {
  const url = `https://sheets.googleapis.com/v4/spreadsheets/${CONFIG.SPREADSHEET_ID}/values/${range}`;
  const res = await fetch(url, {
    ...opt, headers: { ...opt.headers, Authorization: `Bearer ${accessToken}`, "Content-Type": "application/json" }
  });
  if (!res.ok) throw await res.json();
  return res.json();
}
function setStatus(m, e) { ui.status.textContent = m; ui.status.style.color = e ? "red" : ""; }
function toggleUi(on) { [ui.btnSignOut, ui.btnSubmit, ui.btnReload, ui.btnRefresh, ui.monthPicker].forEach(b => b.disabled = !on); }