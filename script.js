// Climate explorer: temperature anomaly by continent, 1950–2100.
// Data: CMIP6 CESM2-WACCM land-only annual means, anomalies vs. 1951–1980.
// Built by process_cmip6.py -> data/continent_temperature.csv
//
// One continuous timeline per continent: the historical run (1950–2014)
// continues into a future scenario (2015–2100). The reader picks
// high emissions, low emissions, or compares both for one continent.

// Okabe–Ito colors: distinguishable with the common kinds of color blindness.
const CONTINENTS = [
  { name: "North America", color: "#009E73" },
  { name: "South America", color: "#E69F00" },
  { name: "Europe",        color: "#0072B2" },
  { name: "Africa",        color: "#D55E00" },
  { name: "Asia",          color: "#CC79A7" }
];

const SCENARIOS = {
  ssp585: { short: "High emissions", long: "High emissions (SSP5-8.5)" },
  ssp126: { short: "Low emissions",  long: "Low emissions (SSP1-2.6)" }
};

const YEARS = { first: 1950, last: 2100, historyEnd: 2014 };
const BASELINE = { first: 1951, last: 1980 };
const END_WINDOW = { first: 2091, last: 2100 };   // "the 2090s", used for callouts
const TODAY = Math.min(new Date().getFullYear(), YEARS.last);

const DATA_URL = "data/continent_temperature.csv";
const SOURCE_NOTE = "CMIP6 CESM2-WACCM · land only";

const LAYOUT = {
  maxHeight: 480,
  minHeight: 280,
  aspect: 0.45,
  labelBreakpoint: 640,
  labelGap: 15,
  tooltipWidth: 220
};

const chart = document.getElementById("chart");
const tooltip = document.getElementById("tooltip");

let state = {
  scenario: "ssp585",      // "ssp585" | "ssp126" | "compare"
  selected: null,          // continent name or null
  start: YEARS.first,
  end: YEARS.last,
  fitY: false,             // false: y-axis covers all years, so zooming never exaggerates noise
  smooth: true             // draw an 11-year centered average over faint yearly lines
};

const SMOOTH_HALF = 5;     // 5 years each side + the year itself = 11-year average
let home = "North America"; // the reader's continent (hero picker)

const MIN_SPAN = 10;       // shortest period (years) the brush allows

function setState(changes) {
  state = { ...state, ...changes };
  render();
}

/* ---------- Data ---------- */

let DATA = [];
// SERIES.get(scenario).get(continent) -> rows sorted by year
let SERIES = new Map();

function parseRow(d) {
  return {
    year: +d.year,
    continent: d.continent,
    scenario: d.scenario,
    value: +d.anomaly_c
  };
}

function indexData(rows) {
  DATA = rows;
  SERIES = d3.group(rows, d => d.scenario, d => d.continent);
  SERIES.forEach(byContinent =>
    byContinent.forEach(list => list.sort((a, b) => a.year - b.year))
  );
}

// Historical run followed by one scenario: one continuous 1950–2100 series.
function fullSeries(continent, scenario) {
  return SERIES.get("historical").get(continent).concat(SERIES.get(scenario).get(continent));
}

// Centered moving average over the continuous series (shorter window at the ends).
const smoothCache = new Map();
function smoothSeries(continent, scenario) {
  const key = scenario + "|" + continent;
  if (!smoothCache.has(key)) {
    const rows = fullSeries(continent, scenario);
    smoothCache.set(key, rows.map((d, i) => ({
      ...d,
      value: d3.mean(rows.slice(Math.max(0, i - SMOOTH_HALF), i + SMOOTH_HALF + 1), r => r.value)
    })));
  }
  return smoothCache.get(key);
}

// The series as drawn (smoothed or yearly), limited to the selected years.
// raw = true always returns yearly values (used for trends).
function seriesFor(continent, scenario, raw = false) {
  const rows = state.smooth && !raw ? smoothSeries(continent, scenario) : fullSeries(continent, scenario);
  return rows.filter(d => d.year >= state.start && d.year <= state.end);
}

// Value of the drawn line at one year ("historical" = the shared pre-2015 part).
function valueAt(continent, scenario, year) {
  const s = scenario === "historical" ? "ssp585" : scenario;
  const rows = state.smooth ? smoothSeries(continent, s) : fullSeries(continent, s);
  const row = rows.find(d => d.year === year);
  return row ? row.value : null;
}

function windowMean(continent, scenario, first, last) {
  return d3.mean(
    SERIES.get(scenario).get(continent).filter(d => d.year >= first && d.year <= last),
    d => d.value
  );
}

const endOfCentury = (continent, scenario) =>
  windowMean(continent, scenario, END_WINDOW.first, END_WINDOW.last);

function largestGapContinent() {
  return d3.greatest(CONTINENTS, c =>
    endOfCentury(c.name, "ssp585") - endOfCentury(c.name, "ssp126")
  ).name;
}

function colorOf(name) {
  return CONTINENTS.find(c => c.name === name).color;
}

const fmt = v => (v >= 0 ? "+" : "") + v.toFixed(1) + " °C";

/* ---------- Controls and text ---------- */

function setPressed(button, isOn) {
  button.classList.toggle("active", isOn);
  button.setAttribute("aria-pressed", String(isOn));
}

function updateControls() {
  document.querySelectorAll("[data-scenario]").forEach(button =>
    setPressed(button, button.dataset.scenario === state.scenario)
  );

  const label = state.scenario === "compare"
    ? "High vs. low emissions"
    : SCENARIOS[state.scenario].long;
  document.getElementById("chartNote").textContent =
    `${label} · ${YEARS.first}–${YEARS.last} · ${SOURCE_NOTE}`;

  document.getElementById("rangeLabel").textContent = state.start + " – " + state.end;
  document.getElementById("fitY").checked = state.fitY;
  document.getElementById("smooth").checked = state.smooth;
  document.getElementById("resetRange").disabled =
    state.start === YEARS.first && state.end === YEARS.last;
}

// The headline finding for the current view (always about the 2090s,
// so it does not jump around while the period changes).
function updateCallout() {
  const callout = document.getElementById("callout");
  const sel = state.selected;

  if (state.scenario === "compare") {
    const high = endOfCentury(sel, "ssp585");
    const low = endOfCentury(sel, "ssp126");
    callout.innerHTML =
      `<strong>${sel} in the 2090s:</strong> ${fmt(high)} with high emissions, ` +
      `${fmt(low)} with low emissions. The shaded gap, <strong>${(high - low).toFixed(1)} °C</strong>, ` +
      `is the warming that emission choices decide.`;
    return;
  }

  const scenario = SCENARIOS[state.scenario];
  if (sel) {
    callout.innerHTML =
      `<strong>${sel} in the 2090s:</strong> ${fmt(endOfCentury(sel, state.scenario))} ` +
      `warmer than 1951–1980 with ${scenario.short.toLowerCase()}.`;
    return;
  }

  const ranked = CONTINENTS
    .map(c => ({ name: c.name, value: endOfCentury(c.name, state.scenario) }))
    .sort((a, b) => b.value - a.value);
  const top = ranked[0];
  const bottom = ranked[ranked.length - 1];
  callout.innerHTML =
    `<strong>${scenario.short}, 2090s:</strong> ${top.name} warms the most (${fmt(top.value)}), ` +
    `${bottom.name} the least (${fmt(bottom.value)}).`;
}

function drawLegend() {
  const legend = d3.select("#legend");

  legend.selectAll("button")
    .data(CONTINENTS, c => c.name)
    .join(enter => {
      const button = enter.append("button");
      button.append("span").attr("class", "dot").style("background", c => c.color);
      button.append("span").text(c => c.name);
      return button;
    })
    .classed("selected", c => state.selected === c.name)
    .attr("aria-pressed", c => String(state.selected === c.name))
    .style("opacity", c => (state.selected && state.selected !== c.name ? 0.4 : 1))
    .on("click", (event, c) => {
      // Compare mode always shows one continent, so clicking it again keeps it.
      const unselect = state.selected === c.name && state.scenario !== "compare";
      setState({ selected: unselect ? null : c.name });
    });

  d3.select("#lineKey").style("display", state.scenario === "compare" ? null : "none");
}

/* ---------- Chart pieces ---------- */

function chartSize() {
  const width = Math.max(chart.clientWidth, 280);
  const height = Math.round(
    Math.min(LAYOUT.maxHeight, Math.max(LAYOUT.minHeight, width * LAYOUT.aspect))
  );
  const showLabels = width >= LAYOUT.labelBreakpoint;
  const margin = {
    top: 26,
    right: showLabels ? (state.scenario === "compare" ? 150 : 112) : 14,
    bottom: 40,
    left: width < LAYOUT.labelBreakpoint ? 52 : 62
  };
  return { width, height, margin, showLabels };
}

// Rows that can appear in the current mode (any continent, any year).
function modeRows() {
  const scenarios = state.scenario === "compare" ? ["ssp585", "ssp126"] : [state.scenario];
  return DATA.filter(d => d.scenario === "historical" || scenarios.includes(d.scenario));
}

// The y domain covers every scenario in this mode, so the axis stays put while
// the reader clicks between continents. Unless "zoom y-axis" is on, it also
// covers all years, so narrowing the period never stretches small wiggles.
function makeScales(size) {
  const { width, height, margin } = size;
  const values = modeRows().filter(d => !state.fitY || inView(d.year));

  const x = d3.scaleLinear()
    .domain([state.start, state.end])
    .range([margin.left, width - margin.right]);

  const [low, high] = d3.extent(values, d => d.value);
  const pad = Math.max((high - low) * 0.1, 0.25);
  const y = d3.scaleLinear()
    .domain([Math.min(low - pad, 0), high + pad])
    .nice()
    .range([height - margin.bottom, margin.top]);

  return { x, y };
}

const inView = year => year >= state.start && year <= state.end;

// Annotations that sit behind the data: baseline period, "today", projections.
function drawBackdrop(svg, scales, size) {
  const { height, margin } = size;
  const { x } = scales;
  const top = margin.top;
  const bottom = height - margin.bottom;

  const b0 = Math.max(BASELINE.first, state.start);
  const b1 = Math.min(BASELINE.last, state.end);
  if (b1 > b0) {
    svg.append("rect")
      .attr("x", x(b0)).attr("width", x(b1) - x(b0))
      .attr("y", top).attr("height", bottom - top)
      .attr("fill", "#eef4ef");
    svg.append("text")
      .attr("class", "annotation")
      .attr("x", (x(b0) + x(b1)) / 2).attr("y", top - 8)
      .attr("text-anchor", "middle")
      .text(b1 - b0 > 12 ? "1951–1980 baseline" : "baseline");
  }

  if (inView(YEARS.historyEnd + 1)) {
    svg.append("text")
      .attr("class", "annotation subtle")
      .attr("x", x(YEARS.historyEnd + 1) + 6).attr("y", bottom - 8)
      .text("Model projections →");
  }

  if (inView(TODAY)) {
    svg.append("line")
      .attr("x1", x(TODAY)).attr("x2", x(TODAY))
      .attr("y1", top).attr("y2", bottom)
      .attr("stroke", "#7f978f").attr("stroke-width", 1)
      .attr("stroke-dasharray", "2,4");
    svg.append("text")
      .attr("class", "annotation")
      .attr("x", x(TODAY)).attr("y", top - 8)
      .attr("text-anchor", "middle")
      .text("Today");
  }
}

function drawAxes(svg, scales, size) {
  const { width, height, margin } = size;
  const { x, y } = scales;
  const xTicks = Math.min(width < LAYOUT.labelBreakpoint ? 4 : 8, state.end - state.start);

  svg.append("g")
    .attr("class", "axis")
    .attr("transform", `translate(0,${height - margin.bottom})`)
    .call(d3.axisBottom(x).ticks(xTicks).tickFormat(d3.format("d")))
    .call(g => g.select(".domain").attr("stroke", "#bdcec5"));

  svg.append("g")
    .attr("class", "axis")
    .attr("transform", `translate(${margin.left},0)`)
    .call(d3.axisLeft(y).ticks(6).tickSize(-(width - margin.left - margin.right)))
    .call(g => g.select(".domain").remove())
    .call(g => g.selectAll(".tick line")
      .attr("stroke", "#e0eae4")
      .attr("stroke-dasharray", "4,6"));

  // Solid line at 0 = the 1951–1980 average.
  svg.append("line")
    .attr("x1", margin.left)
    .attr("x2", width - margin.right)
    .attr("y1", y(0))
    .attr("y2", y(0))
    .attr("stroke", "#9fb5ab")
    .attr("stroke-width", 1.2);

  svg.append("text")
    .attr("class", "axis-title")
    .attr("transform", `translate(14,${(margin.top + height - margin.bottom) / 2}) rotate(-90)`)
    .attr("text-anchor", "middle")
    .text("Temperature anomaly vs. 1951–1980 (°C)");
}

// Which lines to draw for the current mode.
function visibleSeries() {
  if (state.scenario !== "compare") {
    return CONTINENTS.map(c => ({
      name: c.name,
      scenario: state.scenario,
      values: seriesFor(c.name, state.scenario),
      raw: seriesFor(c.name, state.scenario, true),
      opacity: state.selected && state.selected !== c.name ? 0.14 : 0.95,
      width: state.selected === c.name ? 4.5 : 2.6,
      dashed: false
    }));
  }

  const others = CONTINENTS
    .filter(c => c.name !== state.selected)
    .map(c => ({
      name: c.name, scenario: "ssp585", values: seriesFor(c.name, "ssp585"),
      raw: [], opacity: 0.1, width: 2, dashed: false
    }));
  return others.concat([
    { name: state.selected, scenario: "ssp126", values: seriesFor(state.selected, "ssp126"),
      raw: seriesFor(state.selected, "ssp126", true), opacity: 0.95, width: 3, dashed: true },
    { name: state.selected, scenario: "ssp585", values: seriesFor(state.selected, "ssp585"),
      raw: seriesFor(state.selected, "ssp585", true), opacity: 0.95, width: 3.4, dashed: false }
  ]);
}

function drawGapBand(svg, scales) {
  const name = state.selected;
  const rows = SERIES.get("ssp585").get(name)
    .filter(d => inView(d.year))
    .map(d => ({
      year: d.year,
      high: valueAt(name, "ssp585", d.year),
      low: valueAt(name, "ssp126", d.year)
    }));

  // Start the band at the last historical year so it opens from a point.
  const joinValue = valueAt(name, "historical", YEARS.historyEnd);
  if (inView(YEARS.historyEnd) && rows.length) {
    rows.unshift({ year: YEARS.historyEnd, high: joinValue, low: joinValue });
  }
  if (rows.length < 2) return;

  svg.append("path")
    .datum(rows)
    .attr("fill", colorOf(name))
    .attr("opacity", 0.18)
    .attr("d", d3.area()
      .x(d => scales.x(d.year))
      .y0(d => scales.y(d.low))
      .y1(d => scales.y(d.high))
      .curve(d3.curveMonotoneX));
}

function drawLines(svg, seriesList, scales) {
  const line = d3.line()
    .x(d => scales.x(d.year))
    .y(d => scales.y(d.value))
    .curve(d3.curveMonotoneX);

  // With smoothing on, the yearly values stay visible as thin faint lines,
  // so the reader still sees how much years vary around the trend.
  if (state.smooth) {
    svg.append("g")
      .selectAll("path")
      .data(seriesList.filter(s => s.raw.length))
      .join("path")
      .attr("fill", "none")
      .attr("stroke", s => colorOf(s.name))
      .attr("stroke-width", 1)
      .attr("stroke-dasharray", s => (s.dashed ? "3,3" : null))
      .attr("opacity", s => s.opacity * 0.28)
      .attr("d", s => line(s.raw));
  }

  svg.append("g")
    .selectAll("path")
    .data(seriesList)
    .join("path")
    .attr("fill", "none")
    .attr("stroke", s => colorOf(s.name))
    .attr("stroke-width", s => s.width)
    .attr("stroke-dasharray", s => (s.dashed ? "7,5" : null))
    .attr("stroke-linecap", "round")
    .attr("stroke-linejoin", "round")
    .attr("opacity", s => s.opacity)
    .attr("d", s => line(s.values));
}

// Spread end-of-line labels apart so they never overlap.
function dodgeLabels(labels, gap) {
  const sorted = [...labels].sort((a, b) => a.y - b.y);
  return sorted.reduce((placed, label) => {
    const prev = placed[placed.length - 1];
    const y = prev ? Math.max(label.y, prev.y + gap) : label.y;
    return [...placed, { ...label, y }];
  }, []);
}

function drawLineLabels(svg, seriesList, scales, size) {
  const x0 = size.width - size.margin.right + 8;

  if (state.scenario !== "compare") {
    const raw = seriesList
      .filter(s => s.values.length)
      .map(s => ({
        name: s.name,
        text: s.name,
        opacity: s.opacity,
        y: scales.y(s.values[s.values.length - 1].value)
      }));

    svg.append("g")
      .selectAll("text")
      .data(dodgeLabels(raw, LAYOUT.labelGap))
      .join("text")
      .attr("class", "line-label")
      .attr("x", x0)
      .attr("y", d => d.y)
      .attr("dy", "0.35em")
      .attr("fill", d => colorOf(d.name))
      .attr("opacity", d => d.opacity)
      .text(d => d.text);
    return;
  }

  // Compare mode: a bracket at the right edge measuring the gap
  // between the two scenarios over the last 10 years in view.
  if (state.end <= YEARS.historyEnd) return;
  const name = state.selected;
  const last = state.end;
  const first = Math.max(YEARS.historyEnd + 1, last - 9, state.start);
  const high = windowMean(name, "ssp585", first, last);
  const low = windowMean(name, "ssp126", first, last);
  const yHigh = scales.y(high);
  const yLow = scales.y(low);
  const color = colorOf(name);
  const g = svg.append("g").attr("class", "gap-bracket");

  g.append("path")
    .attr("d", `M${x0},${yHigh} h6 V${yLow} h-6`)
    .attr("fill", "none")
    .attr("stroke", color)
    .attr("stroke-width", 1.5);

  const labels = [
    { y: yHigh, text: `High ${fmt(high)}`, weight: 600 },
    { y: yLow, text: `Low ${fmt(low)}`, weight: 600 }
  ];
  g.selectAll("text.end")
    .data(labels)
    .join("text")
    .attr("class", "line-label end")
    .attr("x", x0 + 12)
    .attr("y", d => d.y)
    .attr("dy", "0.35em")
    .attr("fill", color)
    .text(d => d.text);

  if (Math.abs(yLow - yHigh) > 40) {
    g.append("text")
      .attr("class", "annotation strong")
      .attr("x", x0 + 12)
      .attr("y", (yHigh + yLow) / 2)
      .attr("dy", "0.35em")
      .text(`Gap ${(high - low).toFixed(1)} °C`);
  }
  g.append("text")
    .attr("class", "annotation subtle")
    .attr("x", x0 + 12)
    .attr("y", Math.max(yHigh, yLow) + 18)
    .text(first === last ? `${last}` : `${first}–${last} avg`);
}

/* ---------- Hover / touch ---------- */

// Rows for the tooltip and hover dots at one year.
function hoverRows(year) {
  if (state.scenario === "compare") {
    const name = state.selected;
    if (year <= YEARS.historyEnd) {
      return [{ label: name, color: colorOf(name), value: valueAt(name, "historical", year) }];
    }
    const high = valueAt(name, "ssp585", year);
    const low = valueAt(name, "ssp126", year);
    return [
      { label: "High emissions", color: colorOf(name), value: high },
      { label: "Low emissions", color: colorOf(name), value: low, hollow: true },
      { label: "Gap", value: high - low, noDot: true }
    ];
  }

  return CONTINENTS
    .filter(c => !state.selected || c.name === state.selected)
    .map(c => ({ label: c.name, color: c.color, value: valueAt(c.name, state.scenario, year) }))
    .sort((a, b) => b.value - a.value);
}

function tooltipHtml(year, rows) {
  const scenarioNote = year <= YEARS.historyEnd
    ? "Historical simulation"
    : state.scenario === "compare" ? "Projection" : SCENARIOS[state.scenario].short;
  const note = scenarioNote + (state.smooth ? " · 11-yr avg" : "");
  const body = rows
    .map(d => {
      const dot = d.noDot
        ? `<span class="dot" style="background:transparent"></span>`
        : `<span class="dot" style="${d.hollow ? `border:2px solid ${d.color}` : `background:${d.color}`}"></span>`;
      const value = d.noDot ? d.value.toFixed(1) + " °C" : fmt(d.value);
      return `<div class="tooltip-row"><span>${dot}${d.label}</span><span>${value}</span></div>`;
    })
    .join("");
  return `<strong>${year}</strong> <span class="tooltip-note">${note}</span>${body}`;
}

function placeTooltip(event) {
  const bounds = chart.getBoundingClientRect();
  const left = Math.min(event.clientX - bounds.left + 14, bounds.width - LAYOUT.tooltipWidth);
  tooltip.style.left = Math.max(0, left) + "px";
  tooltip.style.top = Math.max(0, event.clientY - bounds.top - 80) + "px";
}

function addHover(svg, scales, size) {
  const { height, margin, width } = size;
  const { x, y } = scales;

  const guide = svg.append("line")
    .attr("y1", margin.top)
    .attr("y2", height - margin.bottom)
    .attr("stroke", "#a0b9ae")
    .attr("stroke-dasharray", "4,5")
    .style("display", "none");

  const points = svg.append("g");

  const show = function(event) {
    // d3.pointer already returns SVG coordinates — no margin offset needed.
    const [px] = d3.pointer(event, this);
    const year = Math.max(state.start, Math.min(state.end, Math.round(x.invert(px))));
    const rows = hoverRows(year);

    guide.attr("x1", x(year)).attr("x2", x(year)).style("display", null);

    points.selectAll("circle")
      .data(rows.filter(d => !d.noDot), d => d.label)
      .join("circle")
      .attr("cx", x(year))
      .attr("cy", d => y(d.value))
      .attr("r", 5)
      .attr("fill", d => (d.hollow ? "white" : d.color))
      .attr("stroke", d => (d.hollow ? d.color : "white"))
      .attr("stroke-width", 2);

    tooltip.innerHTML = tooltipHtml(year, rows);
    tooltip.style.opacity = "1";
    placeTooltip(event);
  };

  hideHover = () => {
    tooltip.style.opacity = "0";
    guide.style("display", "none");
    points.selectAll("*").remove();
  };

  svg.append("rect")
    .attr("class", "hover-surface")
    .attr("x", margin.left)
    .attr("y", margin.top)
    .attr("width", width - margin.left - margin.right)
    .attr("height", height - margin.top - margin.bottom)
    .attr("fill", "transparent")
    .on("pointermove pointerdown", show)
    .on("pointerleave", event => {
      // On touch screens keep the tooltip after the finger lifts;
      // it closes when the user taps outside the chart.
      if (event.pointerType !== "touch") hideHover();
    });
}

let hideHover = () => {};

document.addEventListener("pointerdown", event => {
  if (!chart.contains(event.target)) hideHover();
});

/* ---------- Render ---------- */

function render() {
  if (!DATA.length) return; // data still loading
  updateCallout();
  drawLegend();
  renderRange();
  renderOverview();
}

// Everything that depends on the selected years (called live while brushing).
function renderRange() {
  updateControls();
  renderMain();
  renderRates();
}

function renderMain() {
  hideHover();
  d3.select(chart).select("svg").remove();

  const size = chartSize();
  const scales = makeScales(size);
  const seriesList = visibleSeries();

  const svg = d3.select(chart)
    .insert("svg", ":first-child")
    .attr("width", size.width)
    .attr("height", size.height)
    .attr("viewBox", `0 0 ${size.width} ${size.height}`)
    .attr("role", "img")
    .attr("aria-label", "Line chart of CMIP6 temperature anomalies by continent, 1950 to 2100");

  drawBackdrop(svg, scales, size);
  drawAxes(svg, scales, size);
  if (state.scenario === "compare") drawGapBand(svg, scales);
  drawLines(svg, seriesList, scales);
  if (size.showLabels) drawLineLabels(svg, seriesList, scales, size);
  addHover(svg, scales, size);
}

/* ---------- Overview strip with brush ---------- */

const overview = document.getElementById("overview");
let overviewKey = null;
let overviewBrush = null;
let overviewX = null;

function overviewSeries() {
  if (state.scenario === "compare") {
    return [
      { name: state.selected, scenario: "ssp585", dashed: false },
      { name: state.selected, scenario: "ssp126", dashed: true }
    ];
  }
  return CONTINENTS.map(c => ({ name: c.name, scenario: state.scenario, dashed: false }));
}

function renderOverview() {
  const main = chartSize();
  const key = [state.scenario, state.selected, main.width, main.margin.left, main.margin.right].join("|");
  if (key === overviewKey) {
    syncBrush();
    return;
  }
  overviewKey = key;

  const width = main.width;
  const height = 86;
  const margin = { top: 6, right: main.margin.right, bottom: 22, left: main.margin.left };

  d3.select(overview).select("svg").remove();
  const svg = d3.select(overview).append("svg")
    .attr("width", width)
    .attr("height", height)
    .attr("viewBox", `0 0 ${width} ${height}`);

  overviewX = d3.scaleLinear()
    .domain([YEARS.first, YEARS.last])
    .range([margin.left, width - margin.right]);
  const y = d3.scaleLinear()
    .domain(d3.extent(modeRows(), d => d.value))
    .range([height - margin.bottom, margin.top]);

  svg.append("g")
    .attr("class", "axis")
    .attr("transform", `translate(0,${height - margin.bottom})`)
    .call(d3.axisBottom(overviewX).ticks(width < LAYOUT.labelBreakpoint ? 4 : 8).tickFormat(d3.format("d")))
    .call(g => g.select(".domain").attr("stroke", "#bdcec5"));

  const line = d3.line()
    .x(d => overviewX(d.year))
    .y(d => y(d.value));

  svg.append("g")
    .selectAll("path")
    .data(overviewSeries())
    .join("path")
    .attr("fill", "none")
    .attr("stroke", s => colorOf(s.name))
    .attr("stroke-width", 1.2)
    .attr("stroke-dasharray", s => (s.dashed ? "4,3" : null))
    .attr("opacity", s => (state.selected && state.scenario !== "compare" && s.name !== state.selected ? 0.25 : 0.8))
    .attr("d", s => line(
      SERIES.get("historical").get(s.name).concat(SERIES.get(s.scenario).get(s.name))
    ));

  overviewBrush = d3.brushX()
    .extent([[margin.left, margin.top], [width - margin.right, height - margin.bottom]])
    .on("brush end", brushed);

  svg.append("g")
    .attr("class", "brush")
    .call(overviewBrush);

  syncBrush();
}

// Move the brush to match state (programmatic moves have no sourceEvent).
// With all years selected the brush is cleared, so a drag anywhere on the
// strip draws a new window instead of trying to move a full-width one.
function syncBrush() {
  if (!overviewBrush) return;
  const all = state.start === YEARS.first && state.end === YEARS.last;
  d3.select(overview).select(".brush")
    .call(overviewBrush.move, all ? null : [overviewX(state.start), overviewX(state.end)]);
}

function clampRange(start, end) {
  start = Math.max(YEARS.first, Math.min(start, YEARS.last - MIN_SPAN));
  end = Math.min(YEARS.last, Math.max(end, start + MIN_SPAN));
  return [start, end];
}

function brushed(event) {
  if (!event.sourceEvent) return; // our own syncBrush call

  if (!event.selection) {
    // A click without a drag clears the brush: go back to all years.
    if (event.type === "end") {
      Object.assign(state, { start: YEARS.first, end: YEARS.last });
      renderRange();
      syncBrush();
    }
    return;
  }

  const [x0, x1] = event.selection.map(overviewX.invert);
  const [start, end] = clampRange(Math.round(x0), Math.round(x1));
  if (start !== state.start || end !== state.end) {
    Object.assign(state, { start, end });
    renderRange();
  }
  if (event.type === "end") syncBrush(); // snap to whole years / minimum span
}

/* ---------- Warming-rate bars ---------- */

const ratesEl = document.getElementById("rates");

// Least-squares slope of value against year, in °C per decade.
function trendPerDecade(rows) {
  if (rows.length < 2) return null;
  const mx = d3.mean(rows, d => d.year);
  const my = d3.mean(rows, d => d.value);
  const num = d3.sum(rows, d => (d.year - mx) * (d.value - my));
  const den = d3.sum(rows, d => (d.year - mx) ** 2);
  return (num / den) * 10;
}

const fmtRate = v => {
  const rounded = Math.round(v * 100) / 100;
  if (rounded === 0) return "0.00";
  return (rounded > 0 ? "+" : "−") + Math.abs(rounded).toFixed(2);
};

function rateRows() {
  const both = state.scenario === "compare" && state.end > YEARS.historyEnd;
  const main = state.scenario === "compare" ? "ssp585" : state.scenario;
  return CONTINENTS.map(c => ({
    name: c.name,
    value: trendPerDecade(seriesFor(c.name, main, true)),
    low: both ? trendPerDecade(seriesFor(c.name, "ssp126", true)) : null
  })).sort((a, b) => b.value - a.value);
}

function updateRatesText(rows) {
  const period = `${state.start}–${state.end}`;
  document.getElementById("ratesTitle").textContent = `Warming rate by continent, ${period}`;

  const summary = document.getElementById("ratesSummary");
  if (rows[0].low !== null) {
    const high = d3.mean(rows, d => d.value);
    const low = d3.mean(rows, d => d.low);
    summary.innerHTML =
      `Average across continents: <strong>${fmtRate(high)} °C/decade</strong> with high emissions, ` +
      `<strong>${fmtRate(low)} °C/decade</strong> with low emissions.`;
    return;
  }

  const fast = rows[0];
  const slow = rows[rows.length - 1];
  let text =
    `Fastest: <strong>${fast.name} (${fmtRate(fast.value)} °C/decade)</strong>. ` +
    `Slowest: ${slow.name} (${fmtRate(slow.value)}).`;
  if (fast.value - slow.value < 0.1) {
    text += " In this period the continents warm at nearly the same rate.";
  } else if (slow.value > 0.05) {
    text += ` ${fast.name} warms ${(fast.value / slow.value).toFixed(1)}× as fast.`;
  }
  summary.innerHTML = text;
}

function renderRates() {
  const rows = rateRows();
  updateRatesText(rows);

  const compare = rows[0].low !== null;
  const width = Math.max(ratesEl.clientWidth, 280);
  const narrow = width < LAYOUT.labelBreakpoint;
  const margin = { top: 22, right: 64, bottom: 4, left: narrow ? 104 : 124 };
  const rowHeight = compare ? 34 : 26;
  const height = margin.top + rows.length * rowHeight + margin.bottom;

  // Fixed minimum scale so small rates look small, not stretched to fill.
  const values = rows.flatMap(d => (compare ? [d.value, d.low] : [d.value]));
  const x = d3.scaleLinear()
    .domain([Math.min(0, d3.min(values)), Math.max(1, d3.max(values))])
    .nice()
    .range([margin.left, width - margin.right]);
  const band = d3.scaleBand()
    .domain(rows.map(d => d.name))
    .range([margin.top, height - margin.bottom])
    .padding(0.22);

  d3.select(ratesEl).select("svg").remove();
  const svg = d3.select(ratesEl).append("svg")
    .attr("width", width)
    .attr("height", height)
    .attr("viewBox", `0 0 ${width} ${height}`)
    .attr("role", "img")
    .attr("aria-label", `Bar chart of warming rate by continent, ${state.start} to ${state.end}`);

  svg.append("g")
    .attr("class", "axis")
    .attr("transform", `translate(0,${margin.top - 4})`)
    .call(d3.axisTop(x).ticks(narrow ? 3 : 6).tickSize(-(height - margin.top)).tickFormat(d => d + "°"))
    .call(g => g.select(".domain").remove())
    .call(g => g.selectAll(".tick line").attr("stroke", "#e6eee8"));

  svg.append("line")
    .attr("x1", x(0)).attr("x2", x(0))
    .attr("y1", margin.top - 4).attr("y2", height - margin.bottom)
    .attr("stroke", "#9fb5ab");

  const faded = d => state.selected && state.scenario !== "compare" && d.name !== state.selected;

  const row = svg.append("g")
    .selectAll("g")
    .data(rows, d => d.name)
    .join("g")
    .attr("class", "rate-row")
    .attr("opacity", d => (faded(d) ? 0.35 : 1))
    .on("click", (event, d) => {
      const unselect = state.selected === d.name && state.scenario !== "compare";
      setState({ selected: unselect ? null : d.name });
    });

  row.append("rect")  // full-row hit area
    .attr("x", 0).attr("width", width)
    .attr("y", d => band(d.name) - 2).attr("height", band.bandwidth() + 4)
    .attr("fill", "transparent");

  row.append("text")
    .attr("class", "rate-label")
    .attr("x", margin.left - 10)
    .attr("y", d => band(d.name) + band.bandwidth() / 2)
    .attr("dy", "0.35em")
    .attr("text-anchor", "end")
    .attr("font-weight", d => (d.name === state.selected ? 700 : 500))
    .text(d => d.name);

  const bars = d => (compare
    ? [{ key: "high", v: d.value, y: band(d.name), h: band.bandwidth() / 2 },
       { key: "low", v: d.low, y: band(d.name) + band.bandwidth() / 2 + 1, h: band.bandwidth() / 2 - 1 }]
    : [{ key: "main", v: d.value, y: band(d.name), h: band.bandwidth() }]);

  row.each(function(d) {
    const g = d3.select(this);
    const color = colorOf(d.name);
    bars(d).forEach(b => {
      g.append("rect")
        .attr("x", Math.min(x(0), x(b.v)))
        .attr("width", Math.abs(x(b.v) - x(0)))
        .attr("y", b.y)
        .attr("height", b.h)
        .attr("rx", 3)
        .attr("fill", b.key === "low" ? "white" : color)
        .attr("stroke", b.key === "low" ? color : "none")
        .attr("stroke-dasharray", b.key === "low" ? "4,3" : null)
        .attr("stroke-width", 1.5);
      g.append("text")
        .attr("class", "rate-value")
        .attr("x", Math.max(x(0), x(b.v)) + 6)
        .attr("y", b.y + b.h / 2)
        .attr("dy", "0.35em")
        .text(fmtRate(b.v) + (compare ? (b.key === "high" ? " high" : " low") : ""));
    });
  });

  svg.append("text")
    .attr("class", "annotation subtle")
    .attr("x", margin.left - 10)
    .attr("y", 10)
    .attr("text-anchor", "end")
    .text("°C / decade");
}

/* ---------- Story: hook, home continent, takeaway ---------- */

function updateHook() {
  const high = endOfCentury(home, "ssp585");
  const low = endOfCentury(home, "ssp126");
  document.querySelector(".hook-place").textContent = home;
  document.querySelector(".hook-high").textContent = fmt(high);
  document.querySelector(".hook-low").textContent = fmt(low);
  document.getElementById("takeawayHome").innerHTML =
    `For <strong>${home}</strong>: ${fmt(low)} with low emissions, ` +
    `${fmt(high)} with high emissions. <strong>${(high - low).toFixed(1)} °C</strong> ` +
    `of that is still up to us.`;
}

function renderHomeButtons() {
  d3.select("#homeButtons")
    .selectAll("button")
    .data(CONTINENTS, c => c.name)
    .join(enter => {
      const button = enter.append("button");
      button.append("span").attr("class", "dot").style("background", c => c.color);
      button.append("span").text(c => c.name);
      return button;
    })
    .classed("active", c => c.name === home)
    .attr("aria-pressed", c => String(c.name === home))
    .on("click", (event, c) => {
      home = c.name;
      renderStory();
      setState({ selected: c.name });
    });
}

// Small static summary for the takeaway: 2090s warming under each path.
function renderGapSummary() {
  const rows = CONTINENTS
    .map(c => ({
      name: c.name,
      color: c.color,
      low: endOfCentury(c.name, "ssp126"),
      high: endOfCentury(c.name, "ssp585")
    }))
    .sort((a, b) => (b.high - b.low) - (a.high - a.low));
  const max = Math.ceil(d3.max(rows, d => d.high));
  const pct = v => (100 * v / max).toFixed(2) + "%";

  d3.select("#gapRows")
    .selectAll("div.gap-row")
    .data(rows, d => d.name)
    .join(enter => {
      const row = enter.append("div").attr("class", "gap-row");
      row.append("div").attr("class", "gap-name");
      const track = row.append("div").attr("class", "gap-track");
      track.append("div").attr("class", "gap-low");
      track.append("div").attr("class", "gap-high");
      row.append("div").attr("class", "gap-value");
      return row;
    })
    .order()
    .classed("home", d => d.name === home)
    .call(row => {
      row.select(".gap-name").text(d => d.name);
      row.select(".gap-low")
        .style("width", d => pct(d.low))
        .style("background", d => d.color);
      row.select(".gap-high")
        .style("left", d => pct(d.low))
        .style("width", d => pct(d.high - d.low))
        .style("border-color", d => d.color)
        .style("background", d => d.color + "33");
      row.select(".gap-value").html(d =>
        `${fmt(d.low)} → ${fmt(d.high)} <strong>gap ${(d.high - d.low).toFixed(1)} °C</strong>`
      );
    });
}

function renderStory() {
  updateHook();
  renderHomeButtons();
  renderGapSummary();
}

// "Show this on the chart" buttons in the story sections.
function applyView(button) {
  const select = button.dataset.select;
  Object.assign(state, {
    scenario: button.dataset.viewScenario,
    start: +button.dataset.start,
    end: +button.dataset.end,
    selected: select === "home" ? home : select === "none" ? null : select
  });
  render();
  document.querySelector(".dashboard").scrollIntoView({ behavior: "smooth", block: "start" });
}

document.querySelectorAll(".story-link").forEach(button => {
  button.onclick = () => applyView(button);
});

/* ---------- Events ---------- */

function switchScenario(next) {
  const changes = { scenario: next };
  if (next === "compare" && !state.selected) changes.selected = largestGapContinent();
  setState(changes);
}

document.querySelectorAll("[data-scenario]").forEach(button => {
  button.onclick = () => switchScenario(button.dataset.scenario);
});

document.getElementById("smooth").onchange = function() {
  state.smooth = this.checked;
  renderRange();
};

document.getElementById("fitY").onchange = function() {
  state.fitY = this.checked;
  renderRange();
};

document.getElementById("resetRange").onclick = () => {
  Object.assign(state, { start: YEARS.first, end: YEARS.last });
  renderRange();
  syncBrush();
};

d3.csv(DATA_URL, parseRow)
  .then(rows => {
    indexData(rows);
    renderStory();

    let resizeFrame = null;
    new ResizeObserver(() => {
      cancelAnimationFrame(resizeFrame);
      resizeFrame = requestAnimationFrame(render);
    }).observe(chart);

    render();
  })
  .catch(error => {
    console.error(error);
    document.getElementById("chartNote").textContent =
      "Could not load " + DATA_URL + ". Serve the page over http (see README).";
  });
