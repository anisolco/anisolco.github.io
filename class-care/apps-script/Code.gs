/**
 * 안이솔 수업관리 (Class Care) — 구글 시트 동기화 서버 (Google Apps Script)
 *
 * 구조
 *  - 탭 `sync` : 앱이 보낸 PIN 암호화 데이터(blob)를 조각내어 저장. 사람이 읽을 내용은 없습니다.
 *  - 탭 `명단` : 반·학생 이름 미러(사람이 보기용, 시트는 비공개)
 *  - 탭 `기록` : 날짜별 학생 기록 미러(사람이 보기용)
 *
 * 동작
 *  - GET  ?action=ping&callback=cb                 → {ok, rev}
 *  - GET  ?action=load&key=KEY&callback=cb         → {ok, rev, updatedAt, blob}
 *  - POST {action:'save', key, baseRev, blob, summary} → 낙관적 잠금(baseRev==rev)으로만 저장
 */
const SHEET_SYNC = 'sync';
const SHEET_ROSTER = '명단';
const SHEET_LOG = '기록';
const SYNC_KEY = 'kik-dT-Eazx0PiREgLQd_JJb';
const MAX_CHUNKS = 390;   // 40,000자 × 390 ≈ 1,560만 자
const CHUNK = 40000;

function respond_(obj, cb) {
  const json = JSON.stringify(obj);
  if (cb) {
    return ContentService.createTextOutput(cb + '(' + json + ');')
      .setMimeType(ContentService.MimeType.JAVASCRIPT);
  }
  return ContentService.createTextOutput(json).setMimeType(ContentService.MimeType.JSON);
}

function syncSheet_() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  let sh = ss.getSheetByName(SHEET_SYNC);
  if (!sh) {
    sh = ss.insertSheet(SHEET_SYNC, 1);
    sh.getRange('A1:C1').setValues([['rev', 'updatedAt', 'blob']]).setFontWeight('bold');
    sh.setFrozenRows(1);
  }
  return sh;
}

function readSync_() {
  const sh = syncSheet_();
  const vals = sh.getRange(2, 1, MAX_CHUNKS, 3).getValues();
  let rev = 0, updatedAt = '';
  const chunks = [];
  if (vals.length) {
    rev = Number(vals[0][0]) || 0;
    const u = vals[0][1];
    updatedAt = u ? (u instanceof Date ? u.toISOString() : String(u)) : '';
    for (let i = 0; i < vals.length; i++) {
      const c = vals[i][2];
      if (c !== '' && c !== null && c !== undefined) chunks.push(String(c));
    }
  }
  return { rev: rev, updatedAt: updatedAt, blob: chunks.join('') };
}

function doGet(e) {
  const p = (e && e.parameter) || {};
  const cb = String(p.callback || '').replace(/[^A-Za-z0-9_.$]/g, '').slice(0, 64);
  let out;
  try {
    if (p.action === 'ping') {
      out = { ok: true, rev: readSync_().rev };
    } else if (p.action === 'load') {
      if (String(p.key || '') !== SYNC_KEY) {
        out = { ok: false, error: 'key' };
      } else {
        const d = readSync_();
        out = { ok: true, rev: d.rev, updatedAt: d.updatedAt, blob: d.blob, serverTime: new Date().toISOString() };
      }
    } else {
      out = { ok: false, error: 'action' };
    }
  } catch (err) {
    out = { ok: false, error: String(err) };
  }
  return respond_(out, cb);
}

function cell_(v) {
  if (v === null || v === undefined) return '';
  if (typeof v === 'string' && v.charAt(0) === '=') return "'" + v;
  if (typeof v === 'number' && isNaN(v)) return '';
  return v;
}

function writeReadable_(name, rows) {
  if (!rows || !rows.length) return;
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  let sh = ss.getSheetByName(name);
  if (!sh) sh = ss.insertSheet(name);
  let cols = 0;
  for (let i = 0; i < rows.length; i++) cols = Math.max(cols, rows[i].length);
  if (cols < 1) cols = 1;
  if (sh.getMaxRows() < rows.length) sh.insertRowsAfter(sh.getMaxRows(), rows.length - sh.getMaxRows() + 10);
  if (sh.getMaxColumns() < cols) sh.insertColumnsAfter(sh.getMaxColumns(), cols - sh.getMaxColumns() + 2);
  sh.clear();
  const norm = rows.map(function (r) {
    const x = [];
    for (let j = 0; j < cols; j++) x.push(cell_(r[j]));
    return x;
  });
  sh.getRange(1, 1, norm.length, cols).setValues(norm);
  sh.getRange(1, 1, 1, cols).setFontWeight('bold').setBackground('#e7efe8').setFontColor('#1b2a41');
  sh.setFrozenRows(1);
}

function doPost(e) {
  const lock = LockService.getScriptLock();
  try {
    const body = JSON.parse((e && e.postData && e.postData.contents) || '{}');
    if (String(body.key || '') !== SYNC_KEY) return respond_({ ok: false, error: 'key' });
    if (body.action === 'alimtalk') return respond_(alimtalk_(body));
    if (body.action !== 'save') return respond_({ ok: false, error: 'action' });
    const blob = String(body.blob || '');
    if (!blob || blob.length > CHUNK * MAX_CHUNKS) return respond_({ ok: false, error: 'blob' });
    const baseRev = Number(body.baseRev);
    if (isNaN(baseRev)) return respond_({ ok: false, error: 'baseRev' });

    lock.waitLock(25000);
    try {
      const cur = readSync_();
      // 같은 내용을 다시 보낸 경우(응답 유실 후 재시도) → 이미 저장된 것으로 처리
      if (cur.rev > 0 && blob === cur.blob) {
        return respond_({ ok: true, rev: cur.rev, updatedAt: cur.updatedAt, same: true });
      }
      if (baseRev !== cur.rev) {
        return respond_({ ok: false, conflict: true, rev: cur.rev, updatedAt: cur.updatedAt, blob: cur.blob });
      }
      const nextRev = cur.rev + 1;
      const now = new Date().toISOString();
      const sh = syncSheet_();
      const chunks = [];
      for (let i = 0; i < blob.length; i += CHUNK) chunks.push(blob.slice(i, i + CHUNK));
      sh.getRange(2, 1, MAX_CHUNKS + 30, 3).clearContent();
      sh.getRange(2, 1, 1, 2).setValues([[nextRev, now]]);
      if (chunks.length) {
        sh.getRange(2, 3, chunks.length, 1).setValues(chunks.map(function (c) { return [c]; }));
      }
      try {
        if (body.summary) {
          writeReadable_(SHEET_ROSTER, body.summary.roster || []);
          writeReadable_(SHEET_LOG, body.summary.log || []);
        }
      } catch (ignored) { /* 미러 탭 실패가 동기화 자체를 막지 않게 */ }
      return respond_({ ok: true, rev: nextRev, updatedAt: now });
    } finally {
      try { lock.releaseLock(); } catch (ignored2) {}
    }
  } catch (err) {
    return respond_({ ok: false, error: String(err) });
  }
}

/**
 * 카카오 알림톡 실제 발송(승인 후) — 솔라피(Solapi) Messages v4 API 프록시.
 * 자격증명은 요청마다 앱(PIN 암호화 보관)에서 전달받아 여기서는 저장하지 않습니다.
 * 승인 전에는 앱이 테스트(미리보기) 모드로만 동작하며 이 함수를 호출하지 않습니다.
 */
function alimtalk_(body) {
  try {
    if (String(body.provider || '') !== 'solapi') return { ok: false, error: 'provider' };
    const apiKey = String(body.apiKey || '');
    const apiSecret = String(body.apiSecret || '');
    const to = String(body.to || '').replace(/[^0-9]/g, '');
    const from = String(body.from || '').replace(/[^0-9]/g, '');
    if (!apiKey || !apiSecret) return { ok: false, error: 'credentials' };
    if (!to || !from) return { ok: false, error: 'phone' };
    const date = new Date().toISOString();
    const salt = Utilities.getUuid().slice(0, 12);
    const raw = Utilities.computeHmacSha256Signature(date + salt, apiSecret);
    let signature = '';
    for (let i = 0; i < raw.length; i++) {
      const v = (raw[i] < 0 ? raw[i] + 256 : raw[i]).toString(16);
      signature += v.length < 2 ? '0' + v : v;
    }
    const payload = {
      message: {
        to: to,
        from: from,
        text: String(body.text || ''),
        kakaoOptions: {
          pfId: String(body.pfId || ''),
          templateId: String(body.templateId || ''),
          variables: body.variables || {}
        }
      }
    };
    const res = UrlFetchApp.fetch('https://api.solapi.com/messages/v4/send', {
      method: 'post',
      contentType: 'application/json',
      headers: { Authorization: 'HMAC-SHA256 apiKey=' + apiKey + ', date=' + date + ', salt=' + salt + ', signature=' + signature },
      payload: JSON.stringify(payload),
      muteHttpExceptions: true
    });
    const code = res.getResponseCode();
    return { ok: code >= 200 && code < 300, status: code, response: res.getContentText().slice(0, 600) };
  } catch (err) {
    return { ok: false, error: String(err) };
  }
}
