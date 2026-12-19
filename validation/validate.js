#!/usr/bin/env node
/**
 * Validates the web simulator against lake observations.
 *
 * For every lake with observations in validation/data/ (see fetch_observations.py), this runs
 * exactly what a user gets from the app's "Weather API → Year Range" mode: ERA5 hourly forcing
 * from Open-Meteo through model/lib/providers.js, the curated lake parameters from
 * model/lib/catalog.js, and the WASM engine (model/flake-engine.js + flake.wasm). The first
 * year is spin-up; the remaining years are compared with
 *   - ESA Lakes_cci daily lake surface water temperature (open-water days with observations),
 *   - ice-on/off dates from ESA Lakes_cci ice cover or NSIDC LIAG records.
 *
 * Writes validation/results/summary.json and docs/VALIDATION.md.
 * ERA5 responses are cached in validation/.cache/ (not committed).
 *
 * Usage: node validation/validate.js [--offline] [--model-dir <path>] [lake ...]
 */
'use strict';
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');
const DATA = path.join(__dirname, 'data');
const CACHE = path.join(__dirname, '.cache');
const RESULTS = path.join(__dirname, 'results');

const rawArgs = process.argv.slice(2);
let offline = false;
let modelDirArg = null;
const only = [];
for (let i = 0; i < rawArgs.length; i++) {
  const a = rawArgs[i];
  if (a === '--offline') {
    offline = true;
  } else if (a === '--model-dir') {
    if (i + 1 >= rawArgs.length) {
      console.error('error: --model-dir requires a path argument');
      process.exit(1);
    }
    modelDirArg = rawArgs[++i];
  } else if (a.startsWith('--model-dir=')) {
    modelDirArg = a.slice('--model-dir='.length);
  } else {
    only.push(a);
  }
}

function resolveModelDir() {
  if (modelDirArg) return path.resolve(modelDirArg);
  if (process.env.FLAKE_WASM_MODEL_DIR) return path.resolve(process.env.FLAKE_WASM_MODEL_DIR);
  const candidates = [
    path.resolve(ROOT, '..', 'flake-lake-model-wasm', 'model'),
    path.join(ROOT, 'flake-lake-model-wasm', 'model')
  ];
  for (const dir of candidates) {
    if (fs.existsSync(path.join(dir, 'flake-engine.js'))) return dir;
  }
  console.error(
    'error: could not locate flake-lake-model-wasm/model/flake-engine.js.\n' +
    'Run via `nix run .#validate` or inside `nix develop`, set FLAKE_WASM_MODEL_DIR,\n' +
    'pass --model-dir <path>, or clone flake-lake-model-wasm as a sibling directory.'
  );
  process.exit(1);
}

const MODEL = resolveModelDir();

require(path.join(MODEL, 'wasm-base64.js'));
const FLakeEngine = require(path.join(MODEL, 'flake-engine.js'));
const { fetchOpenMeteoSeries } = require(path.join(MODEL, 'lib', 'providers.js'));
const { CURATED_BENCHMARKS } = require(path.join(MODEL, 'lib', 'catalog.js'));

// Spin-up year first, then the evaluated years.
const RUNS = {
  cci: { fromYear: 2019, toYear: 2023, evalFrom: '2020-01-01' },
  liag: { fromYear: 2008, toYear: 2017, evalFrom: '2008-07-01' }
};
const ICE_MIN_RUN_DAYS = 5;      // ice must persist this many days to count as ice cover
const MODEL_ICE_M = 0.01;        // model ice thicker than this counts as ice cover
const CCI_ICE_FRAC = 0.5;        // CCI box ice fraction counted as ice cover

// ------------------------------------------------------------------------------------------
function readCsv(file) {
  const lines = fs.readFileSync(file, 'utf8').split('\n').filter(l => l && !l.startsWith('#'));
  const header = lines.shift().split(',');
  return lines.map(l => Object.fromEntries(l.split(',').map((v, i) => [header[i], v])));
}

async function era5Forcing(key, lat, lon, fromYear, toYear) {
  fs.mkdirSync(CACHE, { recursive: true });
  const file = path.join(CACHE, `${key}_${lat.toFixed(3)}_${lon.toFixed(3)}_${fromYear}-${toYear}.json`);
  if (fs.existsSync(file)) return JSON.parse(fs.readFileSync(file, 'utf8'));
  if (offline) throw new Error(`no cached ERA5 forcing for ${key} (${file})`);
  const res = await fetchOpenMeteoSeries(lat, lon, 'years', { fromYear, toYear });
  const out = { steps: res.steps, filledValues: res.filledValues };
  fs.writeFileSync(file, JSON.stringify(out));
  return out;
}

/** Same initial state as the app's API mode (model/app.js handleFetchApiWeather). */
function initialState(steps, depth) {
  const firstAirT = steps[0].T_air;
  const isSubZero = firstAirT <= 0.0;
  const initTsfc = isSubZero ? 0.0 : Math.min(firstAirT, 20.0);
  const isWarm = initTsfc > 4.0;
  return {
    Tsfc: initTsfc, TwML: initTsfc, Tbot: 4.0,
    Tmnw: isSubZero ? 2.0 : isWarm ? (initTsfc + 4.0) / 2 : Math.min(initTsfc, 4.0),
    hML: isSubZero ? depth : isWarm ? Math.max(1.5, Math.min(depth * 0.4, 10.0)) : depth,
    CT: 0.5, hice: isSubZero ? 0.05 : 0.0, Tice: isSubZero ? -1.0 : 0.0, hsnow: 0.0, Tsnow: 0.0
  };
}

async function simulate(lake, steps) {
  const engine = new FLakeEngine();
  await engine.init();
  const res = engine.runTimeSeries(steps, {
    depth: lake.depth, fetch: lake.fetch, extinWater: lake.clarity, lat: lake.lat
  }, initialState(steps, lake.depth));
  // Daily aggregates
  const days = new Map();
  for (const h of res.history) {
    const d = days.get(h.dateStr) || { sum: 0, n: 0, maxIce: 0 };
    d.sum += h.Tsfc; d.n++; d.maxIce = Math.max(d.maxIce, h.hice);
    days.set(h.dateStr, d);
  }
  return new Map([...days].map(([date, d]) => [date, { Tsfc: d.sum / d.n, ice: d.maxIce }]));
}

// ------------------------------------------------------------------------------------------
/** Ice seasons (Jul-Jun) from a daily boolean series: first/last day of runs >= ICE_MIN_RUN_DAYS. */
function iceSeasons(dailyIce) {
  const seasons = new Map();
  const dates = [...dailyIce.keys()].sort();
  let runStart = null, runLen = 0;
  const close = (endDate) => {
    if (runStart && runLen >= ICE_MIN_RUN_DAYS) {
      const y = +runStart.slice(0, 4), m = +runStart.slice(5, 7);
      const season = m >= 7 ? `${y}-${String(y + 1).slice(2)}` : `${y - 1}-${String(y).slice(2)}`;
      const s = seasons.get(season) || { on: runStart, off: endDate };
      s.off = endDate;
      seasons.set(season, s);
    }
    runStart = null; runLen = 0;
  };
  let prev = null;
  for (const date of dates) {
    if (dailyIce.get(date)) {
      if (!runStart) runStart = date;
      runLen++;
    } else if (runStart) {
      close(prev);
    }
    prev = date;
  }
  close(prev);
  return seasons;
}

const dayDiff = (a, b) => Math.round((Date.parse(a) - Date.parse(b)) / 86400000);
const mean = v => v.reduce((x, y) => x + y, 0) / v.length;
const round = (x, n = 2) => (x == null || !Number.isFinite(x) ? null : Math.round(x * 10 ** n) / 10 ** n);

/** Ice season "2020-21" lies fully inside the data when its June 30 is not after `dataEnd`. */
const seasonComplete = (season, dataEnd) => `${+season.slice(0, 4) + 1}-06-30` <= dataEnd;

function compareIce(model, obs, evalFrom, dataEnd) {
  const rows = [];
  for (const [season, o] of obs) {
    if (o.on < evalFrom || !seasonComplete(season, dataEnd)) continue;
    const m = model.get(season);
    rows.push({ season, obsOn: o.on, obsOff: o.off, modelOn: m ? m.on : null, modelOff: m ? m.off : null,
      dOn: m && o.on ? dayDiff(m.on, o.on) : null, dOff: m && o.off ? dayDiff(m.off, o.off) : null });
  }
  for (const [season, m] of model) {
    if (m.on >= evalFrom && seasonComplete(season, dataEnd) && !obs.has(season)) {
      rows.push({ season, obsOn: null, obsOff: null, modelOn: m.on, modelOff: m.off, dOn: null, dOff: null });
    }
  }
  rows.sort((a, b) => a.season.localeCompare(b.season));
  const on = rows.map(r => r.dOn).filter(v => v != null);
  const off = rows.map(r => r.dOff).filter(v => v != null);
  return {
    seasons: rows,
    obsIceSeasons: rows.filter(r => r.obsOn).length,
    modelIceSeasons: rows.filter(r => r.modelOn).length,
    meanIceOnDiffDays: on.length ? round(mean(on), 1) : null,
    meanIceOffDiffDays: off.length ? round(mean(off), 1) : null
  };
}

function compareLswt(model, cci, evalFrom) {
  const pairs = [];
  for (const r of cci) {
    if (r.date < evalFrom || r.lswt_obs_C === '' || +r.n_obs_px === 0) continue;
    if (r.ice_frac !== '' && +r.ice_frac > 0) continue;
    const m = model.get(r.date);
    if (!m || m.ice > 0) continue;
    pairs.push({ date: r.date, model: m.Tsfc, obs: +r.lswt_obs_C });
  }
  if (pairs.length < 10) return { n: pairs.length };
  const d = pairs.map(p => p.model - p.obs);
  const mo = mean(pairs.map(p => p.model)), oo = mean(pairs.map(p => p.obs));
  let sxy = 0, sxx = 0, syy = 0;
  for (const p of pairs) { sxy += (p.model - mo) * (p.obs - oo); sxx += (p.model - mo) ** 2; syy += (p.obs - oo) ** 2; }
  const summer = pairs.filter(p => ['07', '08', '09'].includes(p.date.slice(5, 7)));
  return {
    n: pairs.length,
    biasC: round(mean(d)),
    rmseC: round(Math.sqrt(mean(d.map(x => x * x)))),
    r: round(sxy / Math.sqrt(sxx * syy), 3),
    summerModelC: summer.length ? round(mean(summer.map(p => p.model)), 1) : null,
    summerObsC: summer.length ? round(mean(summer.map(p => p.obs)), 1) : null,
    maxModelC: round(Math.max(...pairs.map(p => p.model)), 1),
    maxObsC: round(Math.max(...pairs.map(p => p.obs)), 1)
  };
}

// ------------------------------------------------------------------------------------------
async function main() {
  const sites = JSON.parse(fs.readFileSync(path.join(DATA, 'cci_sites.json'), 'utf8'));
  const results = [];

  for (const site of sites) {
    if (only.length && !only.includes(site.lake)) continue;
    const lake = CURATED_BENCHMARKS[site.lake];
    const [lat, lon] = site.pixel;
    const { fromYear, toYear, evalFrom } = RUNS.cci;
    process.stdout.write(`${site.lake}: ERA5 ${fromYear}-${toYear} at ${lat},${lon} ... `);
    const forcing = await era5Forcing(site.lake, lat, lon, fromYear, toYear);
    const model = await simulate({ ...lake, lat }, forcing.steps);
    const cci = readCsv(path.join(DATA, `cci_${site.lake}.csv`));
    const cciIce = new Map(cci.filter(r => r.ice_frac !== '').map(r => [r.date, +r.ice_frac >= CCI_ICE_FRAC]));
    const modelIce = new Map([...model].map(([d, v]) => [d, v.ice > MODEL_ICE_M]));
    const res = {
      lake: site.lake, name: lake.name, source: 'ESA Lakes_cci L4 v1.0', pixel: site.pixel,
      shoreKm: site.shore_km, depth: lake.depth, fetch: lake.fetch, clarity: lake.clarity,
      period: `${evalFrom.slice(0, 4)}-${toYear}`, era5FilledValues: forcing.filledValues,
      lswt: compareLswt(model, cci, evalFrom),
      ice: compareIce(iceSeasons(modelIce), iceSeasons(cciIce), evalFrom, `${toYear}-12-31`)
    };
    results.push(res);
    console.log(`LSWT n=${res.lswt.n} bias=${res.lswt.biasC} rmse=${res.lswt.rmseC}; ice seasons obs/model ${res.ice.obsIceSeasons}/${res.ice.modelIceSeasons}`);
  }

  const liagSites = JSON.parse(fs.readFileSync(path.join(DATA, 'liag_sites.json'), 'utf8'));
  for (const site of liagSites) {
    const key = site.lake;
    if (only.length && !only.includes(key)) continue;
    const file = path.join(DATA, `liag_${key}.csv`);
    const lake = CURATED_BENCHMARKS[key];
    // Force at the observing station (for Baikal: Listvyanka on the southern shore)
    const [lat, lon] = site.station;
    const { fromYear, toYear, evalFrom } = RUNS.liag;
    process.stdout.write(`${key}: ERA5 ${fromYear}-${toYear} at ${lat},${lon} ... `);
    const forcing = await era5Forcing(key, lat, lon, fromYear, toYear);
    const model = await simulate({ ...lake, lat }, forcing.steps);
    const obs = new Map(readCsv(file).filter(r => r.ice_on).map(r => [r.season, { on: r.ice_on, off: r.ice_off || null }]));
    const modelIce = new Map([...model].map(([d, v]) => [d, v.ice > MODEL_ICE_M]));
    const ice = compareIce(iceSeasons(modelIce), obs, evalFrom, `${toYear}-12-31`);
    results.push({
      lake: `${key}_ice`, name: `${lake.name} (${site.name})`, source: 'NSIDC G01377 (LIAG)', pixel: [lat, lon],
      depth: lake.depth, fetch: lake.fetch, clarity: lake.clarity,
      period: `${fromYear}-${toYear}`, era5FilledValues: forcing.filledValues, lswt: null, ice
    });
    console.log(`ice seasons obs/model ${ice.obsIceSeasons}/${ice.modelIceSeasons}, mean dOn ${ice.meanIceOnDiffDays} d, dOff ${ice.meanIceOffDiffDays} d`);
  }

  fs.mkdirSync(RESULTS, { recursive: true });
  const summary = { generated: new Date().toISOString().slice(0, 10), results };
  if (!only.length) {
    fs.writeFileSync(path.join(RESULTS, 'summary.json'), JSON.stringify(summary, null, 1) + '\n');
    fs.writeFileSync(path.join(ROOT, 'docs', 'VALIDATION.md'), renderMarkdown(summary));
    console.log('wrote validation/results/summary.json and docs/VALIDATION.md');
  }
}

// Approximate real mean depths (m), to compare with the catalog depths the app uses.
const REAL_MEAN_DEPTH_M = {
  mueggelsee: 4.9, balaton: 3.2, geneva: 154, constance: 90, tahoe: 300, superior: 147,
  ladoga: 51, victoria: 40, baikal: 744
};

function findings(results) {
  const by = Object.fromEntries(results.map(r => [r.lake, r]));
  const lines = [];
  const shallow = results.filter(r => r.lswt && r.lswt.n >= 10 && r.depth <= 10);
  if (shallow.length) {
    lines.push(`- **Shallow lakes, FLake's home ground**: ${shallow.map(r => `${r.name} (depth ${r.depth} m) bias ${r.lswt.biasC} °C, RMSE ${r.lswt.rmseC} °C, r = ${r.lswt.r}`).join('; ')}.`);
  }
  const tooShallow = results.filter(r => r.lswt && r.lswt.n >= 10 && REAL_MEAN_DEPTH_M[r.lake] > 1.5 * r.depth);
  if (tooShallow.length) {
    lines.push(`- **Deep lakes run with a capped depth.** ${tooShallow.map(r => `${r.name} (${r.depth} m, real mean ~${REAL_MEAN_DEPTH_M[r.lake]} m)`).join(', ')} use 40–50 m in the catalog, ` +
      `the usual FLake practice for lakes deeper than its ~50 m design range (as in NWP models). ` +
      `They are simulated too warm in summer (Jul–Sep ${tooShallow.map(r => `${r.lswt.summerModelC} vs ${r.lswt.summerObsC} °C`).join(', ')}), ` +
      `consistent with the capped column storing less heat than the real lake. This is a known limitation of the cap, not a catalog error.`);
  }
  if (by.baikal && by.baikal.lswt) {
    lines.push(`- **Baikal (744 m) is outside FLake's design range.** Its surface stays near ${by.baikal.lswt.summerModelC} °C in summer (observed ${by.baikal.lswt.summerObsC} °C), and at the Listvyanka station the model never freezes in ${by.baikal_ice ? by.baikal_ice.ice.obsIceSeasons : '—'} observed ice seasons.`);
  }
  if (by.victoria && by.victoria.lswt) {
    lines.push(`- **Victoria** is ${-by.victoria.lswt.biasC} °C too cold at a depth matching the real mean depth, so depth does not explain it; ERA5 forcing over this large tropical lake is the first suspect.`);
  }
  if (by.stechlin_ice) {
    const i = by.stechlin_ice.ice;
    lines.push(`- **Stechlin ice** (LIAG, ${by.stechlin_ice.period}): the model freezes in ${i.modelIceSeasons} of ${i.obsIceSeasons} observed ice seasons, on average ${i.meanIceOnDiffDays} days late and thawing ${-i.meanIceOffDiffDays} days early.`);
  }
  return lines.join('\n');
}

function renderMarkdown({ generated, results }) {
  const f = (v, unit = '') => (v == null ? '—' : `${v}${unit}`);
  const lswt = results.filter(r => r.lswt && r.lswt.n >= 10);
  const ice = results.filter(r => r.ice && (r.ice.obsIceSeasons || r.ice.modelIceSeasons));
  return `# Validation Against Lake Observations

_Generated by \`validation/validate.js\` on ${generated}. Re-run with \`make validate\`._

The web simulator is run the way a user runs it: **Weather API → Year Range**, i.e. hourly ERA5
from Open-Meteo, the curated lake's depth, fetch and light extinction from
\`model/lib/catalog.js\`, the lake latitude for the Coriolis parameter, and the WASM engine. The
first year is spin-up. There is no calibration: these numbers describe the app as shipped.

## Lake surface water temperature (ESA Lakes_cci, daily)

Daily mean simulated surface temperature against the satellite lake surface water temperature
of a 3×3-pixel box around the most offshore pixel, on days with satellite observations
(analysis flag 1–2), excluding days with ice in either the model or the observations.

| Lake | Depth (m) | Period | Days | Bias (°C) | RMSE (°C) | r | Jul–Sep mean, model / obs (°C) | Max, model / obs (°C) |
|---|---|---|---|---|---|---|---|---|
${lswt.map(r => `| ${r.name} | ${r.depth} | ${r.period} | ${r.lswt.n} | ${f(r.lswt.biasC)} | ${f(r.lswt.rmseC)} | ${f(r.lswt.r)} | ${f(r.lswt.summerModelC)} / ${f(r.lswt.summerObsC)} | ${f(r.lswt.maxModelC)} / ${f(r.lswt.maxObsC)} |`).join('\n')}

## Ice cover

Ice cover = at least ${ICE_MIN_RUN_DAYS} consecutive days with simulated ice thicker than
${MODEL_ICE_M * 100} cm, or with an ESA CCI box ice fraction of at least ${CCI_ICE_FRAC}. Differences are
model minus observation, in days (positive = model later).

| Lake | Source | Period | Ice seasons, obs / model | Mean Δ ice-on (d) | Mean Δ ice-off (d) |
|---|---|---|---|---|---|
${ice.map(r => `| ${r.name} | ${r.source} | ${r.period} | ${r.ice.obsIceSeasons} / ${r.ice.modelIceSeasons} | ${f(r.ice.meanIceOnDiffDays)} | ${f(r.ice.meanIceOffDiffDays)} |`).join('\n')}

Per-season dates are in \`validation/results/summary.json\`. Seasons that do not fit completely
inside the data window are left out.

## Findings

${findings(results)}

## Caveats

- **Skin vs bulk temperature.** The satellite measures the skin of the surface from day and night
  overpasses; FLake's surface temperature is the mixed-layer value. A few tenths of a degree of
  difference are expected, more under calm, sunny conditions.
- **One point per lake.** A single offshore box stands for the whole lake, while the model uses the
  catalog's mean depth and one fetch. Large lakes (Superior, Baikal, Ladoga, Victoria) are not
  well described by a single column; deep lakes are also far from FLake's design range.
- **ERA5 at the lake pixel.** ERA5's ~30 km grid mixes land and water; for small lakes
  (Müggelsee: 9 pixels, 1.2 km from shore) the forcing is essentially over land.
- **Ice records.** LIAG Baikal dates are from the Listvyanka shore station; CCI ice cover has
  occasional false ice, which the ${ICE_MIN_RUN_DAYS}-day rule suppresses.
- **Snow.** Open-Meteo snowfall enters the model as water equivalent (7:1 snow-to-water ratio,
  \`model/lib/providers.js\`); snow on ice slows ice growth, so its quality matters for ice dates.

## Data sources and attribution

- ESA Lakes_cci L4 v1.0 gap-filled lake surface water temperature and lake ice cover,
  2000–2023, CEDA Archive, record \`eac4f125ae6d4909b706a130e20ceeab\` (ESA CCI data policy: free
  and open access with citation). Subsets in \`validation/data/cci_*.csv\`.
- Benson, B., Magnuson, J., Sharma, S.: Global Lake and River Ice Phenology Database, Version 1,
  NSIDC, doi:10.7265/N5W66HP8 (G01377). Subsets in \`validation/data/liag_*.csv\`.
- ERA5 hourly reanalysis via the Open-Meteo archive API (CC BY 4.0), not stored in the repository.
`;
}

main().catch(e => { console.error(e); process.exit(1); });
