#!/usr/bin/env python3
"""Download the lake observations used by validate.js into validation/data/. Stdlib only.

1. ESA Lakes_cci L4 v1.0 (gap-filled LSWT + lake ice cover, daily, 1/120 deg) via CEDA THREDDS
   OPeNDAP. For each lake, the most offshore lake pixel and the lake pixels of its 3x3 box are
   averaged; only pixels flagged as observations (lswt_analysis_flag 1 or 2) enter lswt_obs_C.
   -> data/cci_<lake>.csv  (date, lswt_obs_C, n_obs_px, ice_frac)
2. NSIDC G01377 Global Lake and River Ice Phenology (LIAG) ice-on/off dates.
   -> data/liag_<lake>.csv (season, ice_on, ice_off)

Attribution (required by the providers, see docs/VALIDATION.md):
  ESA Lakes_cci: CEDA record eac4f125ae6d4909b706a130e20ceeab.
  NSIDC G01377: Benson, Magnuson & Sharma, doi:10.7265/N5W66HP8.

Usage: python3 -I validation/fetch_observations.py [--liag-only] [lake ...]
"""
import csv
import datetime
import io
import json
import os
import re
import sys
import urllib.request

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(HERE, "data")
UA = {"User-Agent": "flake-lake-project-validation"}
CCI_URL = ("https://data.cci.ceda.ac.uk/thredds/dodsC/esacci/lakes/data/gapfilled_lswt_lic/L4/"
           "v1.0/per_lake/ESACCI-LAKES-L4-LK_PRODUCTS-LSWT_LIC-LAKE{id:09d}-2000_2023-fv1.0.0.nc")
LIAG_URL = "https://noaadata.apps.nsidc.org/NOAA/G01377/liag_freeze_thaw_table.csv"

# Catalog key (model/lib/catalog.js CURATED_BENCHMARKS) -> ESA CCI lake id
CCI_LAKES = {
    "mueggelsee": 300165102, "geneva": 327, "constance": 352, "tahoe": 380, "balaton": 310,
    "ladoga": 16, "baikal": 8, "superior": 2, "victoria": 3,
}
# Catalog key -> LIAG lake code (Stechlin is not in ESA CCI; Baikal at Listvyanka)
LIAG_LAKES = {"stechlin": "RA3", "baikal": "NG1"}
CCI_START, CCI_END = datetime.date(2019, 1, 1), datetime.date(2023, 12, 31)
FILL = -32768
OBS_FLAGS = {1, 2}  # 1 = LSWT observation, 2 = observation set to 0 C under ice


def get(url, timeout=300):
    for attempt in range(3):
        try:
            with urllib.request.urlopen(urllib.request.Request(url, headers=UA), timeout=timeout) as r:
                return r.read()
        except Exception:
            if attempt == 2:
                raise


def dap_arrays(url, query):
    """Fetch a DAP2 ASCII response and parse it into {name: [numbers]}."""
    txt = get(url + ".ascii?" + query).decode()
    body = txt.split("-" * 45, 1)[1]
    out, cur = {}, None
    for line in body.splitlines():
        line = line.strip()
        if not line:
            continue
        m = re.match(r"^([\w.]+)(\[\d+\])+$", line)
        if m:
            cur = m.group(1)
            out[cur] = []
        elif cur is not None:
            vals = re.sub(r"^(\[\d+\])+,\s*", "", line)
            out[cur].extend(float(v) for v in vals.split(",") if v.strip())
    return out


def fetch_cci(key):
    lid = CCI_LAKES[key]
    url = CCI_URL.format(id=lid)
    a = dap_arrays(url, "lake_mask_CCI_clipped,distance_to_land,time")
    lat = a["lake_mask_CCI_clipped.lat"]
    lon = a["lake_mask_CCI_clipped.lon"]
    mask = a["lake_mask_CCI_clipped.lake_mask_CCI_clipped"]
    dist = a["distance_to_land.distance_to_land"]
    times = [datetime.date(1970, 1, 1) + datetime.timedelta(seconds=t) for t in a["time"]]
    ny, nx = len(lat), len(lon)
    lake_px = [(k // nx, k % nx) for k in range(ny * nx) if mask[k] == lid]
    j0, i0 = max(lake_px, key=lambda p: dist[p[0] * nx + p[1]])
    jlo, jhi, ilo, ihi = max(j0 - 1, 0), min(j0 + 1, ny - 1), max(i0 - 1, 0), min(i0 + 1, nx - 1)
    box = [(j, i) for j in range(jlo, jhi + 1) for i in range(ilo, ihi + 1) if mask[j * nx + i] == lid]
    t_first = next(k for k, d in enumerate(times) if d >= CCI_START)
    t_last = max(k for k, d in enumerate(times) if d <= CCI_END)

    names = ("lake_surface_water_temperature_analysis", "lswt_analysis_flag", "lake_ice_cover_analysis")
    T, F, L = [], [], []
    step = 2000 if len(lake_px) < 5000 else 400   # the server reads whole daily grids for big lakes
    for t0 in range(t_first, t_last + 1, step):
        t1 = min(t0 + step - 1, t_last)
        sl = f"[{t0}:1:{t1}][{jlo}:1:{jhi}][{ilo}:1:{ihi}]"
        arr = dap_arrays(url, ",".join(v + sl for v in names))
        T += arr[names[0] + "." + names[0]]
        F += arr[names[1] + "." + names[1]]
        L += arr[names[2] + "." + names[2]]

    bw, bh = ihi - ilo + 1, jhi - jlo + 1
    path = os.path.join(OUT, f"cci_{key}.csv")
    obs_days = 0
    with open(path, "w", newline="") as fh:
        fh.write(f"# ESA Lakes_cci L4 v1.0 lake {lid}, {len(box)} pixels around "
                 f"{lat[j0]:.4f},{lon[i0]:.4f} ({dist[j0 * nx + i0] * 0.1:.1f} km from shore)\n")
        fh.write("date,lswt_obs_C,n_obs_px,ice_frac\n")
        for n, t in enumerate(range(t_first, t_last + 1)):
            obs, ice = [], []
            for (j, i) in box:
                k = n * bh * bw + (j - jlo) * bw + (i - ilo)
                if T[k] != FILL and int(F[k]) in OBS_FLAGS:
                    obs.append(T[k] * 0.01)    # stored as K-273.15 scaled by 0.01
                if L[k] in (1, 2):
                    ice.append(1 if L[k] == 2 else 0)
            obs_days += bool(obs)
            fh.write(f"{times[t].isoformat()},{round(sum(obs) / len(obs), 2) if obs else ''},"
                     f"{len(obs)},{round(sum(ice) / len(ice), 2) if ice else ''}\n")
    return {"lake": key, "cci_id": lid, "pixel": [round(lat[j0], 4), round(lon[i0], 4)],
            "shore_km": round(dist[j0 * nx + i0] * 0.1, 1), "box_px": len(box), "obs_days": obs_days}


def fetch_liag():
    rows = list(csv.DictReader(io.StringIO(get(LIAG_URL).decode("latin-1"))))
    sites = []
    for key, code in LIAG_LAKES.items():
        station = next(r for r in rows if r["lakecode"] == code)
        sites.append({"lake": key, "code": code, "name": station["lakename"],
                      "station": [float(station["latitude"]), float(station["longitude"])]})
        date = lambda r, p: ("" if "-999" in (r[p + "_year"], r[p + "_month"], r[p + "_day"])
                             else f"{int(r[p + '_year']):04d}-{int(r[p + '_month']):02d}-{int(r[p + '_day']):02d}")
        with open(os.path.join(OUT, f"liag_{key}.csv"), "w", newline="") as fh:
            fh.write(f"# NSIDC G01377 LIAG lake code {code}\nseason,ice_on,ice_off\n")
            for r in rows:
                if r["lakecode"] == code and int(r["season"][:4]) >= 1990:
                    fh.write(f"{r['season']},{date(r, 'iceon')},{date(r, 'iceoff')}\n")
    with open(os.path.join(OUT, "liag_sites.json"), "w") as fh:
        json.dump(sites, fh, indent=1)


if __name__ == "__main__":
    os.makedirs(OUT, exist_ok=True)
    if "--liag-only" in sys.argv:
        fetch_liag()
        sys.exit(0)
    keys = sys.argv[1:] or list(CCI_LAKES)
    sites_path = os.path.join(OUT, "cci_sites.json")
    sites = {}
    if os.path.exists(sites_path):
        sites = {m["lake"]: m for m in json.load(open(sites_path))}
    for key in keys:
        print(f"ESA CCI {key} ...", flush=True)
        sites[key] = fetch_cci(key)
        print("  ", json.dumps(sites[key]), flush=True)
    with open(sites_path, "w") as fh:
        json.dump([sites[k] for k in CCI_LAKES if k in sites], fh, indent=1)
    print("NSIDC LIAG ...", flush=True)
    fetch_liag()
