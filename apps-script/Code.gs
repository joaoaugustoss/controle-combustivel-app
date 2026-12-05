/**
 * Controle Combustível — Unified Google Apps Script Backend
 * Supports BOTH:
 *   1. GitHub Pages PWA (and Android app) via CORS-free JSON endpoints (?action=sync / POST text/plain)
 *   2. Direct Apps Script HtmlService hosting (when opened without ?action=...)
 *
 * SETUP FOR GITHUB PAGES PWA:
 * 1. Open your "Controle Combustível" Google Sheet -> Extensions -> Apps Script.
 * 2. Paste this file into Code.gs and change API_SECRET below to a strong passphrase.
 * 3. Click Deploy -> Manage deployments -> Edit -> Version: New version
 *    - Execute as: Me
 *    - Who has access: Anyone  (required for GitHub Pages fetch; protected by API_SECRET!)
 * 4. Copy the Web App URL (/exec) and paste it + your API_SECRET into the PWA Settings (⚙).
 */

const API_SECRET = 'CHANGE_ME_TO_A_STRONG_SECRET';
const FUEL_SHEET_NAME = 'Página1';
const MAINTENANCE_SHEET_NAME = 'Página2';
const PROP_GEMINI_KEY = 'GEMINI_API_KEY';
const PROP_GEMINI_MODEL = 'GEMINI_MODEL';
const PROP_MONTHLY_BUDGET = 'MONTHLY_BUDGET_BRL';
const PROP_LANGUAGE = 'APP_LANGUAGE';
const DEFAULT_GEMINI_MODEL = 'gemini-3.8-flash';
const DEPRECATED_MODELS = {
  'gemini-2.5-flash': 'gemini-3.8-flash',
  'gemini-2.0-flash': 'gemini-3.8-flash',
  'gemini-2.5-pro': 'gemini-3.8-flash'
};

function getSpreadsheet_() {
  return SpreadsheetApp.getActiveSpreadsheet();
}

function normalizeModel_(model) {
  const m = String(model || '').trim();
  if (!m) return DEFAULT_GEMINI_MODEL;
  return DEPRECATED_MODELS[m] || m;
}

function isAuthorized_(token) {
  return Boolean(API_SECRET) && Boolean(token) && String(token).trim() === API_SECRET;
}

function jsonResponse_(obj) {
  return ContentService
    .createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}

/**
 * GET handler:
 * - ?action=ping&token=...  -> returns JSON connection test
 * - ?action=sync&token=...  -> returns JSON fillUps + maintenance + settings
 * - (no action param)       -> serves Index.html for direct Apps Script hosting
 */
function doGet(e) {
  const params = (e && e.parameter) ? e.parameter : {};
  if (params.action) {
    try {
      if (!isAuthorized_(params.token)) {
        return jsonResponse_({ ok: false, error: 'Unauthorized: invalid API_SECRET token' });
      }
      if (params.action === 'ping') {
        const ss = getSpreadsheet_();
        return jsonResponse_({
          ok: true,
          spreadsheetName: ss.getName(),
          serverTime: new Date().toISOString(),
          settings: getServerSettings()
        });
      }
      if (params.action === 'sync') {
        const data = readAllData_();
        data.settings = getServerSettings();
        return jsonResponse_(data);
      }
      return jsonResponse_({ ok: false, error: 'Unknown GET action: ' + params.action });
    } catch (err) {
      return jsonResponse_({ ok: false, error: String(err) });
    }
  }

  let output;
  try {
    output = HtmlService.createHtmlOutputFromFile('Index');
  } catch (_) {
    output = HtmlService.createHtmlOutputFromFile('index');
  }
  return output
    .setTitle('Controle Combustível')
    .addMetaTag('viewport', 'width=device-width, initial-scale=1, maximum-scale=1, viewport-fit=cover')
    .setXFrameOptionsMode(HtmlService.XFrameOptionsMode.ALLOWALL);
}

/**
 * POST handler (accepts both text/plain CORS-simple JSON from GitHub Pages PWA
 * and application/json from the Android app).
 */
function doPost(e) {
  const lock = LockService.getScriptLock();
  try {
    const raw = (e && e.postData && e.postData.contents) ? e.postData.contents : '{}';
    const body = JSON.parse(raw);
    if (!isAuthorized_(body.token)) {
      return jsonResponse_({ ok: false, error: 'Unauthorized: invalid API_SECRET token' });
    }

    const action = body.action || '';

    // Actions that don't need spreadsheet write lock
    if (action === 'generateInsights') {
      const insights = generateGeminiInsightsServer(body.datasetContext || '', body.language || 'pt-BR');
      return jsonResponse_({ ok: true, insights: insights });
    }
    if (action === 'chat') {
      const reply = chatWithGeminiServer(body.datasetContext || '', body.history || [], body.message || '', body.language || 'pt-BR');
      return jsonResponse_({ ok: true, reply: reply });
    }
    if (action === 'saveSettings') {
      const settings = saveServerSettings(body.settings || {});
      return jsonResponse_({ ok: true, settings: settings });
    }

    lock.waitLock(20000);
    if (action === 'addFillUp') {
      const row = insertFillUp_(body.fillUp || body);
      const data = readAllData_();
      data.insertedRow = row;
      data.settings = getServerSettings();
      return jsonResponse_(data);
    }
    if (action === 'addMaintenance') {
      const row = insertMaintenance_(body.maintenance || body);
      const data = readAllData_();
      data.insertedRow = row;
      data.settings = getServerSettings();
      return jsonResponse_(data);
    }
    if (action === 'batchSync') {
      const fillUps = Array.isArray(body.fillUps) ? body.fillUps : [];
      const maintenance = Array.isArray(body.maintenance) ? body.maintenance : [];
      fillUps.forEach(function (f) { insertFillUp_(f); });
      maintenance.forEach(function (m) { insertMaintenance_(m); });
      const data = readAllData_();
      data.settings = getServerSettings();
      return jsonResponse_(data);
    }

    return jsonResponse_({ ok: false, error: 'Unknown POST action: ' + action });
  } catch (err) {
    return jsonResponse_({ ok: false, error: String(err) });
  } finally {
    try { lock.releaseLock(); } catch (_) {}
  }
}

// Direct google.script.run helpers (kept for backward compatibility with direct Apps Script UI)
function getInitialData() {
  const data = readAllData_();
  data.settings = getServerSettings();
  return data;
}

function addFillUp(item) {
  const lock = LockService.getScriptLock();
  try {
    lock.waitLock(20000);
    const row = insertFillUp_(item);
    const data = readAllData_();
    data.insertedRow = row;
    data.settings = getServerSettings();
    return data;
  } finally {
    try { lock.releaseLock(); } catch (_) {}
  }
}

function addMaintenance(item) {
  const lock = LockService.getScriptLock();
  try {
    lock.waitLock(20000);
    const row = insertMaintenance_(item);
    const data = readAllData_();
    data.insertedRow = row;
    data.settings = getServerSettings();
    return data;
  } finally {
    try { lock.releaseLock(); } catch (_) {}
  }
}

function batchSyncFromClient(payload) {
  const lock = LockService.getScriptLock();
  try {
    lock.waitLock(20000);
    const fillUps = (payload && Array.isArray(payload.fillUps)) ? payload.fillUps : [];
    const maintenance = (payload && Array.isArray(payload.maintenance)) ? payload.maintenance : [];
    fillUps.forEach(function (f) { insertFillUp_(f); });
    maintenance.forEach(function (m) { insertMaintenance_(m); });
    const data = readAllData_();
    data.settings = getServerSettings();
    return data;
  } finally {
    try { lock.releaseLock(); } catch (_) {}
  }
}

function saveServerSettings(settings) {
  const props = PropertiesService.getUserProperties();
  if (settings.geminiApiKey !== undefined && settings.geminiApiKey !== '__UNCHANGED__') {
    props.setProperty(PROP_GEMINI_KEY, String(settings.geminiApiKey || '').trim());
  }
  if (settings.geminiModel) {
    props.setProperty(PROP_GEMINI_MODEL, normalizeModel_(settings.geminiModel));
  }
  if (settings.monthlyBudgetBrl !== undefined) {
    props.setProperty(PROP_MONTHLY_BUDGET, String(Number(settings.monthlyBudgetBrl) || 600));
  }
  if (settings.language) {
    props.setProperty(PROP_LANGUAGE, String(settings.language));
  }
  return getServerSettings();
}

function getServerSettings() {
  const props = PropertiesService.getUserProperties();
  const key = props.getProperty(PROP_GEMINI_KEY) || '';
  return {
    hasGeminiKey: Boolean(key),
    geminiModel: normalizeModel_(props.getProperty(PROP_GEMINI_MODEL)),
    monthlyBudgetBrl: Number(props.getProperty(PROP_MONTHLY_BUDGET) || 600),
    language: props.getProperty(PROP_LANGUAGE) || 'pt-BR'
  };
}

function generateGeminiInsightsServer(datasetContext, language) {
  const props = PropertiesService.getUserProperties();
  const apiKey = props.getProperty(PROP_GEMINI_KEY) || '';
  const model = normalizeModel_(props.getProperty(PROP_GEMINI_MODEL));
  if (!apiKey) {
    throw new Error('Gemini API key not configured. Add it in Settings.');
  }
  const langName = language === 'pt-BR' ? 'Brazilian Portuguese (pt-BR)' : 'English';
  const systemPrompt =
    'You are an expert automotive fuel-economy and personal-finance analyst. ' +
    'Analyze the user\'s real vehicle fuel log ("Controle Combustível") and produce 5 actionable, data-grounded insights. ' +
    'Respond ONLY with valid JSON matching: ' +
    '{"insights":[{"category":"ECONOMY|PRICING|HABITS|MAINTENANCE|FORECAST","title":"short title","summary":"2 concise sentences citing exact numbers","metricBadge":"short KPI pill e.g. 10.8 km/L","tone":"POSITIVE|WARNING|INFO"}]}. ' +
    'Write all titles and summaries in ' + langName + '. Use R$ for currency.';

  const text = callGeminiApi_(apiKey, model, {
    systemInstruction: { parts: [{ text: systemPrompt }] },
    contents: [{ role: 'user', parts: [{ text: 'Analyze this fuel database:\n\n' + datasetContext }] }],
    generationConfig: { responseMimeType: 'application/json' }
  });
  const cleaned = text.trim().replace(/^```json\s*/i, '').replace(/^```\s*/i, '').replace(/```\s*$/i, '').trim();
  const parsed = JSON.parse(cleaned);
  return parsed.insights || [];
}

function chatWithGeminiServer(datasetContext, history, userMessage, language) {
  const props = PropertiesService.getUserProperties();
  const apiKey = props.getProperty(PROP_GEMINI_KEY) || '';
  const model = normalizeModel_(props.getProperty(PROP_GEMINI_MODEL));
  if (!apiKey) {
    throw new Error('Gemini API key not configured. Add it in Settings.');
  }
  const langName = language === 'pt-BR' ? 'Brazilian Portuguese (pt-BR)' : 'English';
  const systemPrompt =
    'You are the AI co-pilot inside the "Controle Combustível" web app. ' +
    'Answer the user\'s questions accurately using ONLY the fuel & maintenance dataset below. ' +
    'Be concise, practical, and cite exact numbers/dates from the data. ' +
    'Reply in ' + langName + ' unless the user writes in another language.\n\n' + datasetContext;

  const contents = [];
  (history || []).slice(-12).forEach(function (m) {
    contents.push({ role: m.isUser ? 'user' : 'model', parts: [{ text: m.text }] });
  });
  contents.push({ role: 'user', parts: [{ text: userMessage }] });

  return callGeminiApi_(apiKey, model, {
    systemInstruction: { parts: [{ text: systemPrompt }] },
    contents: contents
  });
}

function callGeminiApi_(apiKey, model, payload) {
  const key = String(apiKey || '').trim();
  const base = key.indexOf('AQ.') === 0
    ? 'https://aiplatform.googleapis.com/v1/publishers/google/models/'
    : 'https://generativelanguage.googleapis.com/v1beta/models/';
  const url = base + encodeURIComponent(model) + ':generateContent?key=' + encodeURIComponent(key);
  const resp = UrlFetchApp.fetch(url, {
    method: 'post',
    contentType: 'application/json',
    payload: JSON.stringify(payload),
    muteHttpExceptions: true
  });
  const code = resp.getResponseCode();
  const body = resp.getContentText();
  const parsed = JSON.parse(body || '{}');
  if (code < 200 || code >= 300) {
    throw new Error('Gemini HTTP ' + code + ': ' + ((parsed.error && parsed.error.message) || body.slice(0, 200)));
  }
  const parts = (parsed.candidates && parsed.candidates[0] && parsed.candidates[0].content && parsed.candidates[0].content.parts) || [];
  return parts.map(function (p) { return p.text || ''; }).join('\n').trim();
}

// ============================================================================
// Spreadsheet Read / Formula-Safe Write Helpers
// ============================================================================

function readAllData_() {
  const ss = getSpreadsheet_();
  const tz = ss.getSpreadsheetTimeZone() || 'America/Sao_Paulo';

  const fuelSheet = ss.getSheetByName(FUEL_SHEET_NAME);
  const fillUps = [];
  if (fuelSheet) {
    const lastRow = fuelSheet.getLastRow();
    if (lastRow >= 2) {
      const values = fuelSheet.getRange(2, 1, lastRow - 1, 8).getValues();
      for (let i = 0; i < values.length; i++) {
        const row = values[i];
        if (row[0] === '' || row[0] === null || row[0] === undefined) continue;
        const dateStr = formatDateIso_(row[0], tz);
        if (!dateStr) continue;
        const autoVal = (row[5] === '' || row[5] === null || row[5] === undefined) ? null : Number(row[5]);
        fillUps.push({
          sheetRow: i + 2,
          date: dateStr,
          odometerKm: Number(row[1]) || 0,
          totalValue: Number(row[2]) || 0,
          liters: Number(row[3]) || 0,
          distanceKm: Number(row[4]) || 0,
          autonomyKm: (autoVal !== null && !isNaN(autoVal)) ? autoVal : null,
          pricePerLiter: Number(row[6]) || 0,
          engineTimeSeconds: parseDurationSeconds_(row[7])
        });
      }
    }
  }

  const maintSheet = ss.getSheetByName(MAINTENANCE_SHEET_NAME);
  const maintenance = [];
  if (maintSheet) {
    const lastRow = maintSheet.getLastRow();
    const numCols = Math.max(2, Math.min(5, maintSheet.getLastColumn() || 2));
    if (lastRow >= 1) {
      const values = maintSheet.getRange(1, 1, lastRow, numCols).getValues();
      for (let i = 0; i < values.length; i++) {
        const row = values[i];
        const desc = String(row[0] || '').trim();
        const km = row[1];
        if (!desc && (km === '' || km === null || km === undefined)) continue;
        if (i === 0 && (desc.toLowerCase() === 'descrição' || desc.toLowerCase() === 'description')) continue;
        const dateVal = numCols >= 3 && row[2] ? formatDateIso_(row[2], tz) : null;
        const nextDueVal = (numCols >= 4 && row[3] !== '' && row[3] !== null && row[3] !== undefined) ? Number(row[3]) : null;
        const notesVal = numCols >= 5 && row[4] ? String(row[4]) : '';
        maintenance.push({
          sheetRow: i + 1,
          description: desc,
          odometerKm: Number(km) || 0,
          date: dateVal,
          nextDueKm: (nextDueVal !== null && !isNaN(nextDueVal)) ? nextDueVal : null,
          notes: notesVal
        });
      }
    }
  }

  return {
    ok: true,
    spreadsheetName: ss.getName(),
    serverTime: new Date().toISOString(),
    fillUps: fillUps,
    maintenance: maintenance
  };
}

function insertFillUp_(item) {
  const ss = getSpreadsheet_();
  const sheet = ss.getSheetByName(FUEL_SHEET_NAME);
  if (!sheet) throw new Error('Sheet not found: ' + FUEL_SHEET_NAME);

  const tz = ss.getSpreadsheetTimeZone() || 'America/Sao_Paulo';
  const maxRows = Math.max(sheet.getLastRow(), 2);
  const existingCols = sheet.getRange(2, 1, maxRows - 1, 4).getValues();

  const targetDate = String(item.date || '').trim();
  const targetKm = Number(item.odometerKm);
  const targetVal = Number(item.totalValue);
  for (let i = 0; i < existingCols.length; i++) {
    if (!existingCols[i][0]) continue;
    if (formatDateIso_(existingCols[i][0], tz) === targetDate &&
        Math.abs(Number(existingCols[i][1]) - targetKm) < 0.01 &&
        Math.abs(Number(existingCols[i][2]) - targetVal) < 0.02) {
      return i + 2;
    }
  }

  let targetRow = maxRows + 1;
  for (let i = 0; i < existingCols.length; i++) {
    if (existingCols[i][0] === '' || existingCols[i][0] === null || existingCols[i][0] === undefined) {
      targetRow = i + 2;
      break;
    }
  }
  if (targetRow > sheet.getMaxRows()) sheet.insertRowAfter(sheet.getMaxRows());

  sheet.getRange(targetRow, 1).setValue(parseIsoDate_(targetDate)).setNumberFormat('dd/MM/yyyy');
  sheet.getRange(targetRow, 2).setValue(targetKm);
  sheet.getRange(targetRow, 3).setValue(targetVal);
  sheet.getRange(targetRow, 4).setValue(Number(item.liters));
  if (item.autonomyKm !== null && item.autonomyKm !== undefined && item.autonomyKm !== '') {
    sheet.getRange(targetRow, 6).setValue(Number(item.autonomyKm));
  }
  if (item.engineTimeSeconds !== null && item.engineTimeSeconds !== undefined && item.engineTimeSeconds !== '') {
    sheet.getRange(targetRow, 8).setValue(Number(item.engineTimeSeconds) / 86400).setNumberFormat('[h]:mm:ss');
  }

  ensureFormula_(sheet, targetRow, 5, '=IF(OR(B' + targetRow + '=0, B' + (targetRow + 1) + '=0),0,B' + (targetRow + 1) + '-B' + targetRow + ')');
  ensureFormula_(sheet, targetRow, 7, '=IF(OR(C' + targetRow + '=0, D' + targetRow + '=0),0,C' + targetRow + '/D' + targetRow + ')');
  ensureFormula_(sheet, targetRow, 9, '=IF(ISBLANK(A' + targetRow + '), "", TEXT(A' + targetRow + ', "mm/yyyy"))');
  ensureFormula_(sheet, targetRow, 10, '=IF(ISBLANK(A' + targetRow + '), "", MONTH(A' + targetRow + '))');
  ensureFormula_(sheet, targetRow, 11, '=IF(ISBLANK(A' + targetRow + '), "", YEAR(A' + targetRow + '))');

  SpreadsheetApp.flush();
  return targetRow;
}

function insertMaintenance_(item) {
  const ss = getSpreadsheet_();
  let sheet = ss.getSheetByName(MAINTENANCE_SHEET_NAME);
  if (!sheet) sheet = ss.insertSheet(MAINTENANCE_SHEET_NAME);

  const desc = String(item.description || '').trim();
  const km = Number(item.odometerKm) || 0;
  const maxRows = Math.max(sheet.getLastRow(), 2);
  const existing = sheet.getRange(1, 1, maxRows, 2).getValues();

  for (let i = 0; i < existing.length; i++) {
    if (String(existing[i][0] || '').trim().toLowerCase() === desc.toLowerCase() &&
        Math.abs(Number(existing[i][1]) - km) < 0.01) {
      return i + 1;
    }
  }

  let targetRow = maxRows + 1;
  for (let i = 1; i < existing.length; i++) {
    if (!existing[i][0] && (existing[i][1] === '' || existing[i][1] === null)) {
      targetRow = i + 1;
      break;
    }
  }

  sheet.getRange(targetRow, 1).setValue(desc);
  sheet.getRange(targetRow, 2).setValue(km);
  if (item.date) sheet.getRange(targetRow, 3).setValue(parseIsoDate_(String(item.date))).setNumberFormat('dd/MM/yyyy');
  if (item.nextDueKm !== null && item.nextDueKm !== undefined && item.nextDueKm !== '') sheet.getRange(targetRow, 4).setValue(Number(item.nextDueKm));
  if (item.notes) sheet.getRange(targetRow, 5).setValue(String(item.notes));

  SpreadsheetApp.flush();
  return targetRow;
}

function ensureFormula_(sheet, row, col, formula) {
  const cell = sheet.getRange(row, col);
  if (!cell.getFormula()) cell.setFormula(formula);
}

function parseIsoDate_(isoStr) {
  const p = isoStr.split('-');
  return p.length === 3 ? new Date(Number(p[0]), Number(p[1]) - 1, Number(p[2])) : new Date(isoStr);
}

function formatDateIso_(value, tz) {
  if (value instanceof Date && !isNaN(value.getTime())) {
    return Utilities.formatDate(value, tz, 'yyyy-MM-dd');
  }
  const s = String(value).trim();
  const br = s.match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
  if (br) return br[3] + '-' + br[2] + '-' + br[1];
  return /^\d{4}-\d{2}-\d{2}$/.test(s) ? s : '';
}

function parseDurationSeconds_(value) {
  if (value === '' || value === null || value === undefined) return null;
  if (value instanceof Date) {
    const epoch = new Date(1899, 11, 30, 0, 0, 0);
    const diffSec = Math.round((value.getTime() - epoch.getTime()) / 1000);
    return diffSec >= 0 ? diffSec : null;
  }
  if (typeof value === 'number') return Math.round(value * 86400);
  const parts = String(value).trim().split(':');
  if (parts.length >= 2) {
    return (Number(parts[0]) || 0) * 3600 + (Number(parts[1]) || 0) * 60 + (parts.length >= 3 ? (Number(parts[2]) || 0) : 0);
  }
  return null;
}
