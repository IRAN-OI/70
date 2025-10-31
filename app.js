const DATA_URL = "processed_data_14040730.json";
const MAX_BAR_SYMBOLS = 10;

class SymbolStore {
  constructor() {
    this.data = [];
    this.filtered = [];
    this.selected = null;
  }

  hydrate(raw) {
    this.data = raw.map(entry => ({
      ...entry,
      volume_7days: Number(entry.volume_7days ?? 0),
      monthly_volume: Number(entry.monthly_volume ?? 0),
      pm_ratio: Number(entry.pm_ratio ?? 0),
      diff_3month: Number(entry.diff_3month ?? 0),
      risk: Number(entry.risk ?? 0),
      buy_ratio: Number(entry.buy_ratio ?? 0),
      sell_ratio: Number(entry.sell_ratio ?? 0)
    }));
    this.filtered = [...this.data];
  }

  sortByVolumeDesc() {
    return [...this.data]
      .sort((a, b) => b.volume_7days - a.volume_7days)
      .slice(0, MAX_BAR_SYMBOLS);
  }

  setFilter(predicate) {
    this.filtered = this.data.filter(predicate);
    if (this.selected && !this.filtered.find(x => x.symbol === this.selected.symbol)) {
      this.selected = null;
    }
  }

  select(symbol) {
    this.selected = this.data.find(x => x.symbol === symbol) ?? null;
  }

  getSelected() {
    return this.selected;
  }

  getFiltered() {
    return this.filtered;
  }
}

class SymbolOIManager {
  constructor() {
    this.store = new SymbolStore();
    this.tableBody = document.querySelector("#symbolsTable tbody");
    this.noResults = document.getElementById("noResults");
    this.lastUpdated = document.getElementById("lastUpdated");
    this.searchInput = document.getElementById("symbolSearch");
    this.movingAverageSelect = document.getElementById("movingAverage");
    this.timeRangeSelect = document.getElementById("timeRange");
    this.selectedSymbolHeading = document.getElementById("selectedSymbol");
    this.backToListBtn = document.getElementById("backToList");
    this.symbolChartCtx = document.getElementById("symbolChart").getContext("2d");
    this.volumeChartCtx = document.getElementById("volumeBarChart").getContext("2d");

    this.symbolChart = null;
    this.volumeChart = null;

    this.registerEvents();
    this.init();
  }

  async init() {
    this.showLoader();
    try {
      const response = await fetch(DATA_URL);
      if (!response.ok) throw new Error("Failed to load data");
      const json = await response.json();
      this.store.hydrate(json);
      this.renderTable();
      this.renderVolumeBars();
      this.updateLastUpdated(json);
    } catch (error) {
      this.tableBody.innerHTML = `<tr><td colspan="8">خطا در بارگذاری داده‌ها</td></tr>`;
      console.error("Load error:", error);
    } finally {
      this.hideLoader();
    }
  }

  registerEvents() {
    this.searchInput.addEventListener("input", () => {
      const query = this.searchInput.value.trim();
      this.store.setFilter((item) =>
        item.symbol.includes(query)
      );
      this.renderTable();
    });

    this.timeRangeSelect.addEventListener("change", () => {
      if (this.store.getSelected()) {
        this.renderSymbolChart();
      }
    });

    this.movingAverageSelect.addEventListener("change", () => {
      if (this.store.getSelected()) {
        this.renderSymbolChart();
      }
    });

    this.backToListBtn.addEventListener("click", () => {
      this.clearSelection();
    });
  }

  showLoader() {
    this.tableBody.innerHTML = `<tr><td colspan="8"><div class="loader">در حال بارگذاری...</div></td></tr>`;
  }

  hideLoader() {
    const loaderRow = this.tableBody.querySelector(".loader");
    if (loaderRow) {
      this.tableBody.innerHTML = "";
    }
  }

  renderTable() {
    const rows = this.store.getFiltered();

    this.tableBody.innerHTML = rows
      .map((item) => `
        <tr data-symbol="${item.symbol}">
          <td>${item.symbol}</td>
          <td>${this.formatNumber(item.pm_ratio)}</td>
          <td>${this.formatNumber(item.diff_3month)}%</td>
          <td>${this.formatNumber(item.risk)}%</td>
          <td>${this.formatNumber(item.volume_7days)}</td>
          <td>${this.formatNumber(item.monthly_volume)}</td>
          <td>${this.formatNumber(item.buy_ratio)}</td>
          <td>${this.formatNumber(item.sell_ratio)}</td>
        </tr>
      `)
      .join("");

    this.noResults.style.display = rows.length ? "none" : "block";

    this.tableBody.querySelectorAll("tr").forEach((row) => {
      row.addEventListener("click", () => {
        const symbol = row.dataset.symbol;
        this.store.select(symbol);
        this.highlightSelectedRow(symbol);
        this.updateSymbolHeader(symbol);
        this.renderSymbolChart();
      });
    });

    if (this.store.getSelected()) {
      this.highlightSelectedRow(this.store.getSelected().symbol);
    }
  }

  renderSymbolChart() {
    const selected = this.store.getSelected();
    if (!selected) {
      this.destroySymbolChart();
      return;
    }

    const points = this.generateMockOI(selected);
    const movingAverageWindow = parseInt(this.movingAverageSelect.value, 10);

    const truncated = movingAverageWindow
      ? this.applyMovingAverage(points, movingAverageWindow)
      : points;

    const labels = truncated.map((p) => p.label);
    const openInterest = truncated.map((p) => p.oi);

    this.destroySymbolChart();
    this.symbolChart = new Chart(this.symbolChartCtx, {
      type: "line",
      data: {
        labels,
        datasets: [
          {
            label: "OI",
            data: openInterest,
            borderColor: "#2563eb",
            borderWidth: 2,
            pointRadius: 0,
            tension: 0.3,
            fill: false
          }
        ]
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        plugins: {
          legend: { display: false },
          tooltip: {
            callbacks: {
              label: (context) => `OI: ${this.formatNumber(context.parsed.y)}`
            }
          }
        },
        scales: {
          x: {
            ticks: { maxTicksLimit: 6 },
            grid: { display: false }
          },
          y: {
            grid: { borderDash: [5, 5] }
          }
        }
      }
    });
  }

  renderVolumeBars() {
    const top = this.store.sortByVolumeDesc();
    const labels = top.map((item) => item.symbol);
    const buyVolumes = top.map((item) => Math.max(item.buy_ratio, 0));
    const sellVolumes = top.map((item) => Math.max(item.sell_ratio, 0));

    this.destroyVolumeChart();
    this.volumeChart = new Chart(this.volumeChartCtx, {
      type: "bar",
      data: {
        labels,
        datasets: [
          {
            label: "خرید",
            data: buyVolumes,
            backgroundColor: "#22c55e",
            borderRadius: 4,
            barPercentage: 0.6
          },
          {
            label: "فروش",
            data: sellVolumes,
            backgroundColor: "#ef4444",
            borderRadius: 4,
            barPercentage: 0.6
          }
        ]
      },
      options: {
        indexAxis: "y",
        responsive: true,
        maintainAspectRatio: false,
        plugins: {
          legend: {
            position: "bottom"
          },
          tooltip: {
            callbacks: {
              label: (context) => `${context.dataset.label}: ${this.formatNumber(context.parsed.x)}`
            }
          }
        },
        scales: {
          x: {
            grid: {
              borderDash: [4, 4]
            }
          },
          y: {
            grid: { display: false }
          }
        }
      }
    });
  }

  clearSelection() {
    this.store.select(null);
    this.highlightSelectedRow(null);
    this.updateSymbolHeader("انتخاب نماد");
    this.destroySymbolChart();
  }

  updateSymbolHeader(symbol) {
    this.selectedSymbolHeading.textContent = symbol;
  }

  highlightSelectedRow(symbol) {
    this.tableBody.querySelectorAll("tr").forEach((row) => {
      row.classList.toggle("selected", row.dataset.symbol === symbol);
    });
  }

  destroySymbolChart() {
    if (this.symbolChart) {
      this.symbolChart.destroy();
      this.symbolChart = null;
    }
  }

  destroyVolumeChart() {
    if (this.volumeChart) {
      this.volumeChart.destroy();
      this.volumeChart = null;
    }
  }

  generateMockOI(item) {
    const range = parseInt(this.timeRangeSelect.value, 10);
    const points = [];
    const today = new Date();

    for (let i = range - 1; i >= 0; i--) {
      const date = new Date(today);
      date.setDate(today.getDate() - i);
      const label = new Intl.DateTimeFormat("fa-IR", {
        month: "2-digit",
        day: "2-digit"
      }).format(date);

      const base = item.volume_7days * 10;
      const noise = (Math.sin(i / 2) + Math.random() * 0.8) * (item.pm_ratio / 5);
      const oi = Math.max(base + noise, 0);
      points.push({ label, oi });
    }

    return points;
  }

  applyMovingAverage(points, window) {
    if (window <= 1 || window >= points.length) return points;

    const averaged = [];
    for (let i = window - 1; i < points.length; i++) {
      const slice = points.slice(i - window + 1, i + 1);
      const sum = slice.reduce((acc, curr) => acc + curr.oi, 0);
      averaged.push({
        label: points[i].label,
        oi: sum / window
      });
    }
    return averaged;
  }

  updateLastUpdated(data) {
    if (!Array.isArray(data) || !data.length) return;
    const date = data[0].date ?? "";
    const jalali = this.formatJalali(date);
    this.lastUpdated.textContent = jalali ? `آخرین به‌روزرسانی: ${jalali}` : "";
  }

  formatJalali(dateNumber) {
    if (!dateNumber) return "";
    const str = String(dateNumber);
    if (str.length !== 8) return "";
    const year = str.slice(0, 4);
    const month = str.slice(4, 6);
    const day = str.slice(6, 8);
    return `${year}/${month}/${day}`;
  }

  formatNumber(value) {
    if (value === null || value === undefined || Number.isNaN(value)) return "-";
    return new Intl.NumberFormat("fa-IR", { maximumFractionDigits: 2 }).format(value);
  }
}

document.addEventListener("DOMContentLoaded", () => {
  new SymbolOIManager();
});
