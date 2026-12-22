/** A path for a column with its data end (top) rounded and its baseline end square. */
function columnPath(x: number, top: number, width: number, height: number, radius: number): string {
  const r = Math.min(radius, width / 2, height);
  return `M${x},${top + height}V${top + r}Q${x},${top} ${x + r},${top}H${x + width - r}Q${x + width},${top} ${x + width},${top + r}V${top + height}Z`;
}

export type SparkPoint = { label: string; value: number; display: string };

/**
 * The trend in a stat tile: one column per period, earlier periods in the de-emphasis gray and the
 * current period in the accent. Each column names its period and value on hover.
 */
export function SparkBars({ points, label }: { points: SparkPoint[]; label: string }) {
  const width = 68;
  const height = 32;
  const gap = 2;
  const bar = (width - gap * (points.length - 1)) / points.length;
  const max = Math.max(0, ...points.map((p) => p.value));
  return (
    <svg viewBox={`0 0 ${width} ${height}`} preserveAspectRatio="xMaxYMax meet" role="img" aria-label={label} className="block h-8 w-full">
      {points.map((p, i) => {
        const h = max > 0 && p.value > 0 ? Math.max((p.value / max) * (height - 1), 2) : 0;
        const x = i * (bar + gap);
        return (
          <g key={p.label}>
            <title>{`${p.label}: ${p.display}`}</title>
            <rect x={x - gap / 2} y={0} width={bar + gap} height={height} fill="transparent" />
            {h > 0 && <path d={columnPath(x, height - 1 - h, bar, h, 1.5)} className={i === points.length - 1 ? "fill-series-1" : "fill-chart-deemph"} />}
          </g>
        );
      })}
      <line x1={0} x2={width} y1={height - 0.5} y2={height - 0.5} stroke="var(--chart-axis)" />
    </svg>
  );
}
