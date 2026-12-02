"""
Build per-continent annual temperature anomalies from CMIP6 CESM2-WACCM.

Output: data/continent_temperature.csv  (long format, one row per year x continent)

    year, continent, scenario, temp_c, anomaly_c

- scenario   "historical" (1950-2014), "ssp126" (2015-2100, low emissions)
             or "ssp585" (2015-2100, high emissions)
- temp_c     land-only, area-weighted annual mean near-surface air temperature (deg C)
- anomaly_c  temp_c minus that continent's 1951-1980 mean (historical run)

Data: NOAA/Pangeo public CMIP6 Zarr stores on Google Cloud (anonymous access).
Continents: Natural Earth 1:110m admin-0 countries, grouped by their CONTINENT
field, with two fixes (see continent_masks): Russia is split at the Urals
(60 E), and overseas territories counted as "Europe" (e.g. French Guiana)
are excluded from Europe.

Usage:
    pip install -r requirements.txt
    python process_cmip6.py                    # member r1i1p1f1
    python process_cmip6.py --member r2i1p1f1
"""

import argparse
from pathlib import Path

import geopandas as gpd
import numpy as np
import pandas as pd
import regionmask
import xarray as xr

CATALOG_URL = "https://storage.googleapis.com/cmip6/cmip6-zarr-consolidated-stores.csv"
COUNTRIES_URL = "https://naciscdn.org/naturalearth/110m/cultural/ne_110m_admin_0_countries.zip"
STORAGE = {"token": "anon"}

MODEL = "CESM2-WACCM"
CONTINENTS = ["North America", "South America", "Europe", "Africa", "Asia"]
BASELINE = ("1951", "1980")
# experiment: (first year, last year). "historical" must come first (it sets the baseline).
EXPERIMENTS = {
    "historical": (1950, 2014),
    "ssp126": (2015, 2100),  # SSP1-2.6, low emissions
    "ssp585": (2015, 2100),  # SSP5-8.5, high emissions
}
LAND_THRESHOLD = 50  # percent land in a grid cell
URALS_LON = 60       # Russia east of this longitude counts as Asia


def find_store(catalog, experiment, table, variable, member=None):
    rows = catalog[
        (catalog.source_id == MODEL)
        & (catalog.experiment_id == experiment)
        & (catalog.table_id == table)
        & (catalog.variable_id == variable)
    ]
    if member:
        rows = rows[rows.member_id == member]
    if rows.empty:
        raise SystemExit(f"No {MODEL} {experiment} {table}/{variable} store for member {member}")
    # newest version if several are listed
    return rows.sort_values("version").iloc[-1].zstore


def open_store(path):
    return xr.open_zarr(path, consolidated=True, storage_options=STORAGE)


def continent_masks(lat, lon, land):
    """Boolean mask (continent, lat, lon): land cells assigned to each continent."""
    countries = gpd.read_file(COUNTRIES_URL)[["CONTINENT", "geometry"]]
    by_continent = countries.dissolve(by="CONTINENT").reset_index()
    by_continent = by_continent[by_continent.CONTINENT.isin(CONTINENTS)].reset_index(drop=True)

    # Grid is 0..360; regionmask handles the wrap, but we need -180..180 for the fixes below.
    regions = regionmask.from_geopandas(by_continent, names="CONTINENT", overlap=False)
    mask = regions.mask_3D(lon, lat)  # (region, lat, lon) boolean
    mask = mask.assign_coords(region=list(by_continent.CONTINENT)).rename(region="continent")

    lon180 = xr.where(lon > 180, lon - 360, lon)
    europe = mask.sel(continent="Europe")
    asian_russia = europe & (lon180 > URALS_LON)
    overseas = europe & ((lon180 < -30) | (lat < 30))  # French Guiana, Caribbean, etc.

    mask.loc[{"continent": "Asia"}] = mask.sel(continent="Asia") | asian_russia
    mask.loc[{"continent": "Europe"}] = europe & ~asian_russia & ~overseas

    return (mask & land).reindex(continent=CONTINENTS)


def annual_continent_means(tas, masks, first, last):
    tas = tas.sel(time=slice(str(first), str(last))).load()
    weights = np.cos(np.deg2rad(tas.lat))
    out = {}
    for name in CONTINENTS:
        series = tas.where(masks.sel(continent=name)).weighted(weights).mean(("lat", "lon"))
        out[name] = series.groupby("time.year").mean() - 273.15
    return xr.concat(list(out.values()), dim=pd.Index(CONTINENTS, name="continent"), coords="minimal", compat="override")


def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--member", default="r1i1p1f1", help="ensemble member (default r1i1p1f1)")
    parser.add_argument("--out", default="data/continent_temperature.csv")
    args = parser.parse_args()

    print("Reading CMIP6 catalog ...")
    catalog = pd.read_csv(CATALOG_URL)

    land_store = find_store(catalog, "amip", "fx", "sftlf")
    land = open_store(land_store).sftlf.load() > LAND_THRESHOLD

    print("Building continent masks ...")
    masks = continent_masks(land.lat, land.lon, land)
    for name in CONTINENTS:
        print(f"  {name:14s} {int(masks.sel(continent=name).sum()):5d} land cells")

    frames = []
    baseline = None
    for experiment, (first, last) in EXPERIMENTS.items():
        store = find_store(catalog, experiment, "Amon", "tas", args.member)
        print(f"Processing {experiment} {first}-{last}  ({store})")
        tas = open_store(store).tas
        annual = annual_continent_means(tas, masks, first, last)
        if experiment == "historical":  # 1950-2014 contains the baseline years
            baseline = annual.sel(year=slice(int(BASELINE[0]), int(BASELINE[1]))).mean("year")
        df = annual.to_dataframe(name="temp_c").reset_index()
        df["anomaly_c"] = df.temp_c - df.continent.map(baseline.to_series())
        df["scenario"] = experiment
        frames.append(df)

    result = pd.concat(frames)[["year", "continent", "scenario", "temp_c", "anomaly_c"]]
    result = result.sort_values(["scenario", "year", "continent"]).round({"temp_c": 3, "anomaly_c": 3})

    missing = result[["temp_c", "anomaly_c"]].isna().sum().sum()
    if missing:
        raise SystemExit(f"{missing} missing values in output; check the masks")

    out = Path(args.out)
    out.parent.mkdir(parents=True, exist_ok=True)
    result.to_csv(out, index=False)
    print(f"\nWrote {len(result)} rows to {out}")
    print("1951-1980 baseline (deg C):")
    print(baseline.to_series().round(2).to_string())


if __name__ == "__main__":
    main()
