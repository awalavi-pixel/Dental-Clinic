/**
 * Places overlapping events side by side: events that overlap (directly or through a chain) form a
 * cluster, and each event gets the first free lane of its cluster.
 */
export function layoutLanes<T extends { start: number; end: number }>(events: T[]): (T & { lane: number; lanes: number })[] {
  const sorted = [...events].sort((a, b) => a.start - b.start || b.end - a.end);
  const placed: (T & { lane: number; lanes: number })[] = [];
  let cluster: (T & { lane: number; lanes: number })[] = [];
  let laneEnds: number[] = [];
  let clusterEnd = -Infinity;

  const flush = () => {
    for (const event of cluster) event.lanes = laneEnds.length;
    placed.push(...cluster);
    cluster = [];
    laneEnds = [];
  };

  for (const event of sorted) {
    if (cluster.length && event.start >= clusterEnd) flush();
    let lane = laneEnds.findIndex((end) => end <= event.start);
    if (lane === -1) {
      lane = laneEnds.length;
      laneEnds.push(event.end);
    } else {
      laneEnds[lane] = event.end;
    }
    cluster.push({ ...event, lane, lanes: 1 });
    clusterEnd = cluster.length === 1 ? event.end : Math.max(clusterEnd, event.end);
  }
  flush();
  return placed;
}
