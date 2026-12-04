"use client";

import { useEffect, useRef, useState } from "react";
import {
  AreaSeries,
  ColorType,
  CrosshairMode,
  PriceScaleMode,
  createChart,
  createSeriesMarkers,
  type SeriesMarkerBar,
  type Time,
  type UTCTimestamp,
} from "lightweight-charts";
import type { Candle, Marker } from "@/lib/autopsy";
import { usd } from "@/lib/format";
import { buttonClass } from "./Button";

type Props = { daily: Candle[]; hourly: Candle[]; markers: Marker[]; peakPrice?: number };

function cssVar(name: string, fallback: string) {
  return getComputedStyle(document.documentElement).getPropertyValue(name).trim() || fallback;
}

/** 6-digit hex + alpha → rgba() */
function withAlpha(hex: string, alpha: number) {
  const m = /^#([0-9a-f]{6})$/i.exec(hex);
  if (!m) return hex;
  const n = parseInt(m[1], 16);
  return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${alpha})`;
}

export function PriceChart({ daily, hourly, markers, peakPrice }: Props) {
  const ref = useRef<HTMLDivElement>(null);
  // Open on the crash: daily candles start after an intraday dump, so they hide the story.
  const [view, setView] = useState<"day" | "hour">(hourly.length >= 2 ? "hour" : "day");
  const candles = view === "day" ? daily : hourly;

  useEffect(() => {
    const el = ref.current;
    if (!el || candles.length === 0) return;

    const muted = cssVar("--muted", "#64748b");
    const border = cssVar("--border", "#e5e7eb");
    const down = cssVar("--down", "#e5484d");
    const peak = cssVar("--peak", "#ba7517");
    const fg = cssVar("--fg", "#0f172a");

    const chart = createChart(el, {
      autoSize: true,
      layout: {
        background: { type: ColorType.Solid, color: "transparent" },
        textColor: muted,
        fontFamily: "var(--font-inter), ui-sans-serif, system-ui, sans-serif",
        fontSize: 11,
        attributionLogo: false,
      },
      grid: { vertLines: { visible: false }, horzLines: { color: border } },
      crosshair: { mode: CrosshairMode.Magnet },
      // Logarithmic: meme coins move 100×; a linear axis flattens everything after the peak.
      rightPriceScale: { mode: PriceScaleMode.Logarithmic, borderVisible: false, scaleMargins: { top: 0.08, bottom: 0.08 } },
      timeScale: { borderVisible: false, timeVisible: view === "hour" },
      // Let the page scroll normally; drag still pans the chart.
      handleScroll: { mouseWheel: false, pressedMouseMove: true, horzTouchDrag: true, vertTouchDrag: false },
      handleScale: { mouseWheel: false, pinch: true, axisPressedMouseMove: true },
    });

    const series = chart.addSeries(AreaSeries, {
      lineColor: down,
      lineWidth: 2,
      topColor: withAlpha(down, 0.22),
      bottomColor: withAlpha(down, 0),
      priceLineVisible: false,
      priceFormat: { type: "custom", formatter: (p: number) => usd(p), minMove: 1e-12 },
      // The line plots closes; stretch the axis so the intraday peak stays in view.
      autoscaleInfoProvider: (original: () => { priceRange: { minValue: number; maxValue: number } } | null) => {
        const r = original();
        if (!r || !peakPrice) return r;
        return { ...r, priceRange: { minValue: r.priceRange.minValue, maxValue: Math.max(r.priceRange.maxValue, peakPrice) } };
      },
    });
    series.setData(candles.map((c) => ({ time: c.time as UTCTimestamp, value: c.close })));
    if (peakPrice) {
      series.createPriceLine({
        price: peakPrice,
        color: peak,
        lineWidth: 1,
        lineStyle: 2, // dashed
        axisLabelVisible: true,
        title: "Peak",
      });
    }

    const style: Record<Marker["kind"], Pick<SeriesMarkerBar<Time>, "position" | "shape" | "color">> = {
      drop: { position: "belowBar", shape: "arrowUp", color: down },
      death: { position: "aboveBar", shape: "square", color: fg },
    };

    // Snap each marker to the candle that contains it; skip markers outside this view.
    const step = view === "day" ? 86_400 : 3_600;
    const first = candles[0].time;
    const lastEnd = candles[candles.length - 1].time + step;
    const snapped: SeriesMarkerBar<Time>[] = [];
    for (const m of markers) {
      if (m.time < first || m.time >= lastEnd) continue;
      let t = first;
      for (const c of candles) if (c.time <= m.time) t = c.time;
      snapped.push({ time: t as UTCTimestamp, text: m.label, ...style[m.kind] });
    }
    snapped.sort((a, b) => (a.time as number) - (b.time as number));
    createSeriesMarkers(series, snapped);

    chart.timeScale().fitContent();
    return () => chart.remove();
  }, [candles, markers, view, peakPrice]);

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="inline-flex gap-2">
          {(["hour", "day"] as const).map((v) => (
            <button
              key={v}
              type="button"
              onClick={() => setView(v)}
              disabled={v === "hour" && hourly.length === 0}
              aria-pressed={view === v}
              className={`${buttonClass(view === v ? "primary" : "secondary", "sm")} disabled:pointer-events-none disabled:opacity-40`}
            >
              {v === "day" ? "Full life (daily)" : "The crash (hourly)"}
            </button>
          ))}
        </div>
        <div className="flex items-center gap-3 text-xs text-muted">
          <span className="flex items-center gap-1.5">
            <i className="h-0 w-3 border-t-2 border-dashed border-peak" /> Peak
          </span>
          <span className="flex items-center gap-1.5">
            <i className="h-2 w-2 bg-down" /> Worst 24h fall
          </span>
          <span className="flex items-center gap-1.5">
            <i className="h-2 w-2 bg-fg" /> Death
          </span>
          <span>Log scale</span>
        </div>
      </div>
      <div ref={ref} className="h-72 w-full sm:h-96" />
    </div>
  );
}
