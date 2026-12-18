#!/usr/bin/env node
/**
 * Native-vs-WASM parity test.
 *
 * Runs one FLake example through the native CLI (gfortran) and through flake.wasm (LFortran),
 * driving the WASM exports with exactly the CLI's time loop (app/flake_cli.f90): same initial
 * state, q = SfcFlx_spechum(e_a, P_a), Q_lw = -SfcFlx_lwradatm(T_a, e_a, cl, cl), no clamping
 * of the forcing. The web app's FLakeEngine.step() is deliberately bypassed, because it adds its
 * own input limits. Both builds compile the same src/, so any difference beyond the CLI's
 * 5-significant-digit output means a compiler or binding problem.
 *
 * Usage: parity.js --cli <flake binary> --wasm <flake.wasm> --engine <flake-engine.js>
 *                  --nml <example.nml> [--out <dir>] [--rtol 5.01e-5] [--atol 1e-7]
 */
'use strict';
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

const args = {};
for (let i = 2; i < process.argv.length; i += 2) args[process.argv[i].replace(/^--/, '')] = process.argv[i + 1];
for (const k of ['cli', 'wasm', 'engine', 'nml']) {
  if (!args[k]) { console.error(`missing --${k}`); process.exit(2); }
}
// The CLI prints G13.5 (5 significant digits): half a unit in the last place is at most
// 5e-5 relative, so the default means "identical up to the CLI's output rounding".
const rtol = parseFloat(args.rtol || '5.01e-5');
const atol = parseFloat(args.atol || '1e-7');
const outDir = args.out || fs.mkdtempSync(path.join(os.tmpdir(), 'flake-parity-'));

// --- namelist (only the scalar keys the CLI uses) -------------------------------------------
function readNamelist(file) {
  const vals = {};
  for (let line of fs.readFileSync(file, 'utf8').split(/\r?\n/)) {
    line = line.replace(/!.*$/, '');
    for (const m of line.matchAll(/([A-Za-z_]\w*)(?:\(1\))?\s*=\s*('[^']*'|"[^"]*"|[^,\s/]+)/g)) {
      let v = m[2];
      if (/^['"]/.test(v)) v = v.slice(1, -1);
      else if (/^\.(true|t)\.$/i.test(v)) v = true;
      else if (/^\.(false|f)\.$/i.test(v)) v = false;
      else v = parseFloat(v.replace(/[dD]/, 'e'));
      vals[m[1].toLowerCase()] = v;
    }
  }
  return vals;
}
const nml = readNamelist(args.nml);
const get = (k, d) => (nml[k] !== undefined ? nml[k] : d);
const cfg = {
  delTime: get('del_time_lk', 86400), nSteps: get('time_step_number', 0),
  TwML0: get('t_wml_in', 4), Tbot0: get('t_bot_in', 4), hML0: get('h_ml_in', 0),
  zWind: get('z_wind_m', 10), zTq: get('z_taqa_m', 2), Pa: get('p_a_pa', 101325),
  depth: get('depth_w_lk'), fetch: get('fetch_lk'), sediments: get('sediments_on', true),
  depthBs: get('depth_bs_lk', 3), Tbs: get('t_bs_lk', 4), lat: get('latitude_lk'),
  extinc: get('extincoef_optic', 1), meteofile: get('meteofile')
};

// --- native run ---------------------------------------------------------------------------
const rslt = path.join(outDir, path.basename(args.nml).replace(/\.nml$/, '') + '.native.rslt');
execFileSync(args.cli, [args.nml, rslt], { stdio: ['ignore', 'ignore', 'inherit'] });
const rsltLines = fs.readFileSync(rslt, 'utf8').trim().split('\n');
const header = rsltLines[1].trim().split(/\s+/);
const col = name => header.indexOf(name);
const nativeRows = rsltLines.slice(2).map(l => l.trim().split(/\s+/).map(Number));

// --- WASM run -----------------------------------------------------------------------------
async function runWasm() {
  global.FLAKE_WASM_BASE64 = fs.readFileSync(args.wasm).toString('base64');
  const FLakeEngine = require(path.resolve(args.engine));
  const engine = new FLakeEngine();
  await engine.init();
  const ex = engine.instance.exports;
  const p = engine.ptrs;
  const K = 273.15;
  const mv = () => engine.memView;
  const set = (ptr, v) => mv().setFloat64(ptr, v, true);
  const getv = ptr => mv().getFloat64(ptr, true);

  set(p.depth_w, cfg.depth);
  set(p.fetch, cfg.fetch);
  set(p.depth_bs, cfg.depthBs);
  set(p.T_bs, cfg.Tbs + K);
  set(p.par_Coriolis, 2.0 * 7.292115e-5 * Math.sin((cfg.lat * Math.PI) / 180.0));
  set(p.del_time, cfg.delTime);
  set(p.height_u_in, cfg.zWind);
  set(p.height_tq_in, cfg.zTq);
  set(p.P_a_in, cfg.Pa);
  set(p.opticpar_water + 88, cfg.extinc);
  if (!cfg.sediments) throw new Error('parity harness supports sediments_on = .TRUE. only');

  // Initial state exactly as app/flake_cli.f90
  const TwML = cfg.TwML0 + K, Tbot = cfg.Tbot0 + K, CT = 0.5;
  set(p.T_sfc_p, TwML); set(p.T_wML_in, TwML); set(p.T_bot_in, Tbot);
  set(p.h_ML_in, cfg.hML0); set(p.C_T_in, CT);
  set(p.T_mnw_in, TwML - (1.0 - cfg.hML0 / cfg.depth) * CT * (TwML - Tbot));
  set(p.h_ice_in, 0); set(p.h_snow_in, 0); set(p.T_ice_in, K); set(p.T_snow_in, K);
  set(p.H_B1_in, cfg.depthBs); set(p.T_B1_in, cfg.Tbs + K);

  const meteo = fs.readFileSync(path.join(path.dirname(args.nml), cfg.meteofile), 'utf8')
    .trim().split(/\r?\n/).map(l => l.trim().split(/\s+/).map(Number));
  const n = Math.min(cfg.nSteps || meteo.length, meteo.length);
  const pairs = [['T_snow_in', 'T_snow_out'], ['T_ice_in', 'T_ice_out'], ['T_mnw_in', 'T_mnw_out'],
    ['T_wML_in', 'T_wML_out'], ['T_bot_in', 'T_bot_out'], ['T_B1_in', 'T_B1_out'], ['C_T_in', 'C_T_out'],
    ['h_snow_in', 'h_snow_out'], ['h_ice_in', 'h_ice_out'], ['h_ML_in', 'h_ML_out'], ['H_B1_in', 'H_B1_out'],
    ['T_sfc_p', 'T_sfc_n']];
  const rows = [];
  for (let k = 0; k < n; k++) {
    const [, I_atm, Ta_c, ea_hPa, U, cl] = meteo[k];
    const Ta = Ta_c + K, eaPa = ea_hPa * 100.0;
    set(p.sp_ea, eaPa); set(p.sp_Pa, cfg.Pa);
    const q = ex.__module_sfcflx_sfcflx_spechum(p.sp_ea, p.sp_Pa);
    set(p.lw_Ta, Ta); set(p.lw_ea, eaPa); set(p.lw_cl, cl); set(p.lw_cl_low, cl);
    const Qlw = -ex.__module_sfcflx_sfcflx_lwradatm(p.lw_Ta, p.lw_ea, p.lw_cl, p.lw_cl_low);
    set(p.dMsnowdt_in, 0); set(p.I_atm_in, I_atm); set(p.Q_atm_lw_in, Qlw);
    set(p.U_a_in, U); set(p.T_a_in, Ta); set(p.q_a_in, q); set(p.P_a_in, cfg.Pa);
    ex.flake_interface(
      p.dMsnowdt_in, p.I_atm_in, p.Q_atm_lw_in, p.height_u_in, p.height_tq_in,
      p.U_a_in, p.T_a_in, p.q_a_in, p.P_a_in,
      p.depth_w, p.fetch, p.depth_bs, p.T_bs, p.par_Coriolis, p.del_time,
      p.T_snow_in, p.T_ice_in, p.T_mnw_in, p.T_wML_in, p.T_bot_in, p.T_B1_in,
      p.C_T_in, p.h_snow_in, p.h_ice_in, p.h_ML_in, p.H_B1_in, p.T_sfc_p,
      p.albedo_water, p.albedo_ice, p.albedo_snow,
      p.opticpar_water, p.opticpar_ice, p.opticpar_snow,
      p.T_snow_out, p.T_ice_out, p.T_mnw_out, p.T_wML_out, p.T_bot_out, p.T_B1_out,
      p.C_T_out, p.h_snow_out, p.h_ice_out, p.h_ML_out, p.H_B1_out, p.T_sfc_n);
    for (const [i, o] of pairs) set(p[i], getv(p[o]));
    rows.push({
      Ts: getv(p.T_sfc_n) - K, Tm: getv(p.T_mnw_out) - K, Tb: getv(p.T_bot_out) - K,
      h_ML: getv(p.h_ML_out), C_T: getv(p.C_T_out), H_B1: getv(p.H_B1_out), T_B1: getv(p.T_B1_out) - K,
      H_ice: getv(p.h_ice_out), H_snow: getv(p.h_snow_out),
      T_ice: getv(p.T_ice_out) - K, T_snow: getv(p.T_snow_out) - K, Q_lwa: Qlw
    });
  }
  return rows;
}

runWasm().then(wasmRows => {
  const vars = ['Ts', 'Tm', 'Tb', 'h_ML', 'C_T', 'H_B1', 'T_B1', 'H_ice', 'H_snow', 'T_ice', 'T_snow', 'Q_lwa'];
  // Native row k (k >= 1) is the state after k steps; row 0 is the initial state.
  const native = nativeRows.filter(r => r[0] >= 1);
  if (native.length !== wasmRows.length) {
    console.error(`step count differs: native ${native.length}, wasm ${wasmRows.length}`);
    process.exit(1);
  }
  let failed = 0;
  const report = [];
  for (const v of vars) {
    const c = col(v);
    if (c < 0) continue;
    let maxAbs = 0, worst = -1;
    for (let k = 0; k < native.length; k++) {
      const a = native[k][c], b = wasmRows[k][v];
      const d = Math.abs(a - b);
      if (d > atol + rtol * Math.abs(a) && worst < 0) worst = k + 1;
      if (d > maxAbs) maxAbs = d;
    }
    report.push(`${v.padEnd(7)} max|native-wasm| = ${maxAbs.toExponential(2)}${worst > 0 ? `  FAIL from step ${worst}` : ''}`);
    if (worst > 0) failed++;
  }
  console.log(`${path.basename(args.nml)}: ${native.length} steps, tolerance ${atol} + ${rtol}*|x|`);
  console.log(report.map(r => '  ' + r).join('\n'));
  process.exit(failed ? 1 : 0);
}).catch(e => { console.error(e); process.exit(1); });
