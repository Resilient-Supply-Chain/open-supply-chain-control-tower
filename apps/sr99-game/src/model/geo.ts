/**
 * Map geometry: turning a road measure (absolute postmile) into a point, and projecting
 * lon/lat into the SVG's pixel space. Pure, so it is unit-tested.
 */

export interface Polyline {
  measures: number[];
  coordinates: [number, number][];
}

/** Lon/lat at a road measure, interpolated along the polyline (clamped to its ends). */
export function pointAtMeasure(line: Polyline, measure: number): [number, number] {
  const m = line.measures;
  const t = Math.max(m[0], Math.min(m[m.length - 1], measure));
  let hi = m.findIndex((x) => x >= t);
  if (hi <= 0) hi = Math.max(1, hi === -1 ? m.length - 1 : 1);
  const lo = hi - 1;
  const f = m[hi] === m[lo] ? 0 : (t - m[lo]) / (m[hi] - m[lo]);
  const a = line.coordinates[lo];
  const b = line.coordinates[hi];
  return [a[0] + f * (b[0] - a[0]), a[1] + f * (b[1] - a[1])];
}

/** The polyline's vertices between two measures, with interpolated end points. */
export function sliceBetween(line: Polyline, from: number, to: number): [number, number][] {
  const lo = Math.min(from, to);
  const hi = Math.max(from, to);
  const inner = line.coordinates.filter((_, i) => line.measures[i] > lo && line.measures[i] < hi);
  return [pointAtMeasure(line, lo), ...inner, pointAtMeasure(line, hi)];
}

export interface Projection {
  width: number;
  height: number;
  project: (lonLat: [number, number]) => [number, number];
}

/**
 * Equirectangular projection with a cos(latitude) correction, fitted to a bounding box.
 * Good enough over ~60 miles; this is a schematic of real geometry, not a navigation map.
 */
export function fitProjection(
  points: [number, number][],
  width: number,
  height: number,
  pad: number,
): Projection {
  const lons = points.map((p) => p[0]);
  const lats = points.map((p) => p[1]);
  const [minLon, maxLon] = [Math.min(...lons), Math.max(...lons)];
  const [minLat, maxLat] = [Math.min(...lats), Math.max(...lats)];
  const k = Math.cos((((minLat + maxLat) / 2) * Math.PI) / 180);
  const spanX = (maxLon - minLon) * k || 1e-6;
  const spanY = maxLat - minLat || 1e-6;
  const scale = Math.min((width - 2 * pad) / spanX, (height - 2 * pad) / spanY);
  const offX = (width - spanX * scale) / 2;
  const offY = (height - spanY * scale) / 2;
  return {
    width,
    height,
    project: ([lon, lat]) => [offX + (lon - minLon) * k * scale, offY + (maxLat - lat) * scale],
  };
}

export function pathD(points: [number, number][], proj: Projection): string {
  return points
    .map((p, i) => {
      const [x, y] = proj.project(p);
      return `${i ? 'L' : 'M'}${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(' ');
}

/** Minutes since midnight for an ISO-like "YYYY-MM-DDTHH:MM:SS" source time. */
export function minutesOfDay(iso: string): number {
  return Number(iso.slice(11, 13)) * 60 + Number(iso.slice(14, 16));
}
