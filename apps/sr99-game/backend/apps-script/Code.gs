/**
 * OACT SR-99 serious game: play-log collector (Google Apps Script web app).
 *
 * The game POSTs one JSON record per finished run (text/plain body, so the browser sends it
 * without a CORS preflight). This script validates every field against a fixed whitelist and
 * appends one row to the "runs" sheet of the spreadsheet it is bound to.
 *
 * What it stores: an anonymous random player ID, the run's choices and outcome, timings and
 * the device class. No names, emails, IP addresses or free text.
 *
 * Deploy: Extensions > Apps Script in the target Google Sheet, paste this file, run
 * setup() once, then Deploy > New deployment > Web app, Execute as: Me, Who has access: Anyone.
 * See README.md next to this file.
 */

const SHEET_NAME = 'runs';
const SCHEMA_VERSION = 1;
const MAX_BODY_CHARS = 4000;
const MAX_ROWS = 20000;            // stop accepting once the sheet is this large
const PLAYER_LIMIT = 40;           // runs accepted per player ID ...
const PLAYER_WINDOW_SECONDS = 3600; // ... per hour

const ENUMS = {
  mode: ['standard', 'oact'],
  choice: ['proceed', 'stage', 'review_alternate'],
  tactical: ['hold', 'review_authorized_diversion', 'continue_safe_hold', 'complete_review'],
  outcome: [
    'proceed_hold',
    'proceed_review_failed_hold',
    'stage_hold',
    'review_feasible',
    'proceed_divert_feasible',
    'review_unavailable_stage',
  ],
  role: ['', 'dispatcher', 'agency', 'researcher', 'student', 'other'],
  device: ['mobile', 'tablet', 'desktop'],
};

/** Sheet columns, in order. Each entry: [column name, function(record) -> cell value]. */
const COLUMNS = [
  ['received_at', (r) => new Date()],
  ['player_id', (r) => r.player_id],
  ['run_id', (r) => r.run_id],
  ['run_number', (r) => r.run_number],
  ['started_at', (r) => r.started_at],
  ['finished_at', (r) => r.finished_at],
  ['mode', (r) => r.mode],
  ['alternate_feasible', (r) => r.feasible],
  ['choice_0730', (r) => r.choice],
  ['choice_1511', (r) => r.tactical],
  ['outcome', (r) => r.outcome],
  ['score', (r) => r.score],
  ['safety_score', (r) => r.safety_score],
  ['delay_score', (r) => r.delay_score],
  ['cost_score', (r) => r.cost_score],
  ['extra_cost_usd', (r) => r.extra_cost_usd],
  ['extra_delay_hours', (r) => r.extra_delay_hours],
  ['safety_penalty', (r) => r.safety_penalty],
  ['sec_mission', (r) => r.seconds.mission],
  ['sec_weather', (r) => r.seconds.weather],
  ['sec_decide', (r) => r.seconds.decide],
  ['sec_replay', (r) => r.seconds.replay],
  ['replay_steps_viewed', (r) => r.replay_steps_viewed],
  ['used_autoplay', (r) => r.used_autoplay],
  ['role', (r) => r.role],
  ['device', (r) => r.device],
  ['viewport', (r) => r.viewport],
  ['app_version', (r) => r.app_version],
  ['schema', (r) => r.schema],
];

// ---------------------------------------------------------------------------------------------

function doPost(e) {
  try {
    const body = e && e.postData && e.postData.contents;
    if (!body || body.length > MAX_BODY_CHARS) return reply_(false, 'bad_body');
    let raw;
    try {
      raw = JSON.parse(body);
    } catch (err) {
      return reply_(false, 'bad_json');
    }
    const r = validate_(raw);
    if (typeof r === 'string') return reply_(false, r);
    if (!underRateLimit_(r.player_id)) return reply_(false, 'rate_limited');

    const lock = LockService.getScriptLock();
    lock.waitLock(10000);
    try {
      const sheet = sheet_();
      if (sheet.getLastRow() >= MAX_ROWS) return reply_(false, 'full');
      if (alreadyStored_(sheet, r.run_id)) return reply_(true, 'duplicate');
      sheet.appendRow(COLUMNS.map(([, f]) => safeCell_(f(r))));
      rememberRun_(r.run_id);
    } finally {
      lock.releaseLock();
    }
    return reply_(true, 'stored');
  } catch (err) {
    console.error(err);
    return reply_(false, 'server_error');
  }
}

/** Health check only. Never returns stored data. */
function doGet() {
  return reply_(true, 'oact-sr99-log v' + SCHEMA_VERSION);
}

/** Run once from the editor (and again after updating this file): creates or updates the header row. */
function setup() {
  const s = sheet_();
  console.log('Sheet ready: ' + s.getName() + ', columns: ' + COLUMNS.length);
}

/** Run from the editor to check the pipeline end to end; appends one row marked as a test. */
function testAppend() {
  const sample = {
    schema: SCHEMA_VERSION,
    player_id: 'P-TEST',
    run_id: 'test-' + Utilities.getUuid(),
    run_number: 1,
    started_at: new Date(Date.now() - 120000).toISOString(),
    finished_at: new Date().toISOString(),
    mode: 'oact',
    feasible: true,
    choice: 'stage',
    tactical: 'continue_safe_hold',
    outcome: 'stage_hold',
    score: 80,
    safety_score: 90,
    delay_score: 50,
    cost_score: 88,
    extra_cost_usd: 600,
    extra_delay_hours: 6,
    safety_penalty: 10,
    seconds: { mission: 10, weather: 20, decide: 30, replay: 60 },
    replay_steps_viewed: 8,
    used_autoplay: false,
    role: 'researcher',
    device: 'desktop',
    viewport: '1366x768',
    app_version: 'test',
  };
  const res = doPost({ postData: { contents: JSON.stringify(sample) } });
  console.log(res.getContent());
}

// ---------------------------------------------------------------------------------------------

/** Returns a clean record, or an error code string. Unknown fields are dropped. */
function validate_(x) {
  if (!x || typeof x !== 'object' || Array.isArray(x)) return 'not_object';
  if (x.schema !== SCHEMA_VERSION) return 'bad_schema';

  const str = (v, re) => typeof v === 'string' && re.test(v);
  const int = (v, lo, hi) => Number.isInteger(v) && v >= lo && v <= hi;
  const iso = (v) => typeof v === 'string' && v.length <= 40 && !isNaN(Date.parse(v));
  const oneOf = (v, list) => typeof v === 'string' && list.indexOf(v) !== -1;

  if (!str(x.player_id, /^P-[A-Z0-9]{4,12}$/)) return 'bad_player_id';
  if (!str(x.run_id, /^[A-Za-z0-9-]{8,64}$/)) return 'bad_run_id';
  if (!int(x.run_number, 1, 1000)) return 'bad_run_number';
  if (!iso(x.started_at) || !iso(x.finished_at)) return 'bad_time';
  if (!oneOf(x.mode, ENUMS.mode)) return 'bad_mode';
  if (typeof x.feasible !== 'boolean') return 'bad_feasible';
  if (!oneOf(x.choice, ENUMS.choice)) return 'bad_choice';
  if (!oneOf(x.tactical, ENUMS.tactical)) return 'bad_tactical';
  if (!oneOf(x.outcome, ENUMS.outcome)) return 'bad_outcome';
  if (typeof x.score !== 'number' || !isFinite(x.score) || x.score < 0 || x.score > 100) return 'bad_score';
  for (const k of ['safety_score', 'delay_score', 'cost_score', 'safety_penalty']) {
    if (!int(x[k], 0, 100)) return 'bad_' + k;
  }
  const num = (v, lo, hi) => typeof v === 'number' && isFinite(v) && v >= lo && v <= hi;
  if (!num(x.extra_cost_usd, 0, 1000000)) return 'bad_extra_cost_usd';
  if (!num(x.extra_delay_hours, 0, 1000)) return 'bad_extra_delay_hours';

  const s = x.seconds;
  if (!s || typeof s !== 'object') return 'bad_seconds';
  const secs = {};
  for (const k of ['mission', 'weather', 'decide', 'replay']) {
    if (!int(s[k], 0, 86400)) return 'bad_seconds';
    secs[k] = s[k];
  }
  if (!int(x.replay_steps_viewed, 0, 100)) return 'bad_steps';
  if (typeof x.used_autoplay !== 'boolean') return 'bad_autoplay';
  const role = x.role == null ? '' : x.role;
  if (!oneOf(role, ENUMS.role)) return 'bad_role';
  if (!oneOf(x.device, ENUMS.device)) return 'bad_device';
  if (!str(x.viewport, /^\d{2,5}x\d{2,5}$/)) return 'bad_viewport';
  if (!str(x.app_version, /^[A-Za-z0-9.+-]{1,32}$/)) return 'bad_version';

  return {
    schema: x.schema,
    player_id: x.player_id,
    run_id: x.run_id,
    run_number: x.run_number,
    started_at: x.started_at,
    finished_at: x.finished_at,
    mode: x.mode,
    feasible: x.feasible,
    choice: x.choice,
    tactical: x.tactical,
    outcome: x.outcome,
    score: Math.round(x.score * 10) / 10,
    safety_score: x.safety_score,
    delay_score: x.delay_score,
    cost_score: x.cost_score,
    extra_cost_usd: x.extra_cost_usd,
    extra_delay_hours: x.extra_delay_hours,
    safety_penalty: x.safety_penalty,
    seconds: secs,
    replay_steps_viewed: x.replay_steps_viewed,
    used_autoplay: x.used_autoplay,
    role: role,
    device: x.device,
    viewport: x.viewport,
    app_version: x.app_version,
  };
}

function sheet_() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  let s = ss.getSheetByName(SHEET_NAME);
  if (!s) s = ss.insertSheet(SHEET_NAME);
  const names = COLUMNS.map(([name]) => name);
  const header = s.getLastRow() === 0 ? [] : s.getRange(1, 1, 1, s.getLastColumn()).getValues()[0];
  if (header.join('|') !== names.join('|')) {
    // New sheet, or columns added in an update: (re)write the header row in place.
    s.getRange(1, 1, 1, names.length).setValues([names]).setFontWeight('bold');
    s.setFrozenRows(1);
  }
  return s;
}

/** The game may resend a run (retry after a network drop); keep one row per run_id. */
function alreadyStored_(sheet, runId) {
  const cache = CacheService.getScriptCache();
  if (cache.get('run:' + runId)) return true;
  const col = COLUMNS.findIndex(([name]) => name === 'run_id') + 1;
  const last = sheet.getLastRow();
  const found = last > 1 &&
    sheet.getRange(2, col, last - 1, 1).createTextFinder(runId).matchEntireCell(true).findNext();
  if (found) rememberRun_(runId);
  return !!found;
}

function rememberRun_(runId) {
  CacheService.getScriptCache().put('run:' + runId, '1', 21600);
}

function underRateLimit_(playerId) {
  const cache = CacheService.getScriptCache();
  const key = 'rate:' + playerId;
  const n = Number(cache.get(key) || 0);
  if (n >= PLAYER_LIMIT) return false;
  cache.put(key, String(n + 1), PLAYER_WINDOW_SECONDS);
  return true;
}

/** Values are already whitelisted; this also stops any string being read as a formula. */
function safeCell_(v) {
  if (typeof v === 'string' && /^[=+\-@]/.test(v)) return "'" + v;
  return v;
}

function reply_(ok, code) {
  return ContentService.createTextOutput(JSON.stringify({ ok: ok, code: code }))
    .setMimeType(ContentService.MimeType.JSON);
}
