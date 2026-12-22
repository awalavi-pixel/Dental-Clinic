export type SparkPoint = { label: string; value: number; display: string };

const WIDTH = 100;
const HEIGHT = 32;
/** Room for the marker at the highest and lowest value. */
const EDGE = 3;

/** One smooth curve per step between points, which never swings past the values themselves (monotone cubic). */
function curves(points: [x: number, y: number][]): string[] {
  const slopes = points.map(([x, y], i) => {
    const [before, after] = [points[i - 1], points[i + 1]];
    if (!before || !after) return 0;
    const [incoming, outgoing] = [(y - before[1]) / (x - before[0]), (after[1] - y) / (after[0] - x)];
    return incoming * outgoing <= 0 ? 0 : (2 * incoming * outgoing) / (incoming + outgoing);
  });
  return points.slice(1).map(([x, y], i) => {
    const [fromX, fromY] = points[i];
    const third = (x - fromX) / 3;
    return `C${fromX + third},${fromY + slopes[i] * third} ${x - third},${y - slopes[i + 1] * third} ${x},${y}`;
  });
}

/**
 * The trend in a figure card, in the card's colour. The marker stands on the period that is running, `now`
 * (the last one unless told otherwise). What can still change, from there on and on the way there, is dashed.
 * Every period names its value on hover.
 */
export function SparkLine({ points, label, now = points.length - 1 }: { points: SparkPoint[]; label: string; now?: number }) {
  const max = Math.max(1, ...points.map((p) => p.value));
  const step = WIDTH / (points.length - 1);
  const at = points.map((p, i): [number, number] => [i * step, HEIGHT - EDGE - (p.value / max) * (HEIGHT - 2 * EDGE)]);
  const steps = curves(at);
  const final = Math.max(now - 1, 0);
  const start = ([x, y]: [number, number]) => `M${x},${y}`;
  const line = { fill: "none", stroke: "currentColor", strokeWidth: 2, strokeLinecap: "round", vectorEffect: "non-scaling-stroke" } as const;
  return (
    <svg viewBox={`0 0 ${WIDTH} ${HEIGHT}`} preserveAspectRatio="none" role="img" aria-label={label} className="block h-9 w-full overflow-visible">
      <path d={`${start(at[0])}${steps.join("")}V${HEIGHT}H0Z`} fill="currentColor" opacity={0.1} />
      <path d={start(at[0]) + steps.slice(0, final).join("")} {...line} />
      <path d={start(at[final]) + steps.slice(final).join("")} {...line} strokeDasharray="1 5" />
      <path d={`${start(at[now])}h0`} {...line} strokeWidth={7} />
      {points.map((p, i) => (
        <rect key={p.label} x={(i - 0.5) * step} width={step} height={HEIGHT} fill="transparent">
          <title>{`${p.label}: ${p.display}`}</title>
        </rect>
      ))}
    </svg>
  );
}
