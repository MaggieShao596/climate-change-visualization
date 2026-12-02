# Climate Change: Regional Temperature Trends and Future Projections

DSC 106 final project by **Data Dumplings**: Jacey Chow, Weder Qin, Jingyun Xiong, Maggie Shao.

Live site: https://maggieshao596.github.io/climate-change-visualization/

## Research question

How have temperature trends varied across world regions, and which regions are projected to experience the greatest warming in the future?

## The story

The page follows an "and, but, therefore" structure:

1. **Hook:** how warm the reader's continent could be by 2100 under high vs. low emissions (pick your continent at the top; the numbers update).
2. **And:** every continent has already warmed, after decades when the trend was hidden by year-to-year noise.
3. **But:** warming is uneven (northern continents first), and after about 2040 the two emissions paths split.
4. **Therefore (takeaway):** by the 2090s the gap between the paths is 4–6 °C on every continent, more than the differences between continents, so most of the warming ahead is still a choice.

Buttons in each story step set the chart to the matching view (scenario, years, continent).

## The chart

One interactive D3 line chart compares five continents (North America, South America, Europe, Africa, Asia) on a single 1950–2100 timeline:

- Switch between **High emissions** (SSP5-8.5), **Low emissions** (SSP1-2.6), and **Compare**, which shows one continent under both scenarios with the gap between them shaded and measured
- Lines show an 11-year centered average by default, with yearly values faint behind them ("Smooth" checkbox)
- Continent colors use the Okabe–Ito palette, which stays distinguishable for color-blind readers
- Hover (or tap) the chart to see values for a year
- Click a continent in the legend to highlight it (or, in Compare, to switch continents)
- Drag across the overview strip under the chart (a D3 brush) to pick a period of at least 10 years; the main chart zooms to it
- A bar chart ranks the continents by warming rate (linear trend, °C per decade) over the selected period, and in Compare shows high- and low-emission rates side by side; click a bar to highlight that continent
- The y-axis stays fixed to the whole 1950–2100 range so zooming doesn't exaggerate noise ("Zoom y-axis to period" turns this off)
- Annotations mark the 1951–1980 baseline, today, and where projections begin; a callout above the chart states the main finding for the current view

## Data

- **Model:** CMIP6, CESM2-WACCM, ensemble member r1i1p1f1
- **Variable:** near-surface air temperature (`tas`), monthly
- **Experiments:** `historical` (1950–2014), `ssp126` and `ssp585` (2015–2100)
- **Processing:** land cells only (land fraction > 50%), area-weighted (cos latitude), averaged into years
- **Anomaly baseline:** 1951–1980, computed separately for each continent
- **Continents:** Natural Earth 1:110m countries grouped by continent; Russia split at 60°E (Urals), overseas territories removed from Europe, Greenland counted as North America
- **Source:** [NOAA Public CMIP6 Dataset on Google Cloud](https://console.cloud.google.com/marketplace/product/noaa-public/cmip6)

Results come from a single, fairly high-sensitivity model, so they show possible paths under each scenario, not predictions.

### Rebuilding the data

```bash
pip install -r requirements.txt
python process_cmip6.py
```

This reads the Zarr stores anonymously from Google Cloud (a few minutes) and writes `data/continent_temperature.csv` with columns `year, continent, scenario, temp_c, anomaly_c` (`scenario` is `historical`, `ssp126` or `ssp585`).

## Files

| File | Purpose |
|------|---------|
| `index.html` | Page structure and text |
| `style.css` | Styles |
| `script.js` | Loads the CSV; chart and interactions (D3 v7) |
| `data/continent_temperature.csv` | Per-continent annual temperatures and anomalies |
| `process_cmip6.py` | Builds the CSV from CMIP6 |
| `requirements.txt` | Python packages for `process_cmip6.py` |

## Run locally

```bash
python3 -m http.server 8000
```

Then open http://localhost:8000.
