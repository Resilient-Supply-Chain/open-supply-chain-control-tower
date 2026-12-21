/** Typed access to the generated scenario.json (see scripts/build_game_data.py). */
import raw from './scenario.json';
import type { Polyline } from '../model/geo';

export interface ReplayStep {
  id: string;
  kind: 'chp' | 'pems';
  time: string;
  place: string;
  summary: string;
  abs_pm: number;
  source_type: string;
  incident_id?: number;
  detail_id?: number | null;
  station?: number;
  speed_mph?: number;
  flow?: number;
}

export interface HourObs {
  hour: number;
  speed_mph: number;
  flow: number;
  pct_observed: number;
}

export interface DetectorRow {
  station: number;
  name: string;
  direction: string;
  abs_pm: number;
  pct_observed: number;
  speed_mph: number;
  flow: number;
}

/** I-5 alongside the SR-99 slice on the same day: the alternate route's real status. */
export interface I5Status {
  day: string;
  abs_pm_range: [number, number];
  stations_mainline: number;
  stations_reporting: number;
  stations_reliable_nb: number;
  reliable_rule: string;
  nb_hourly: { hour: number; median_speed_mph: number; min_speed_mph: number; stations: number }[];
  slowest: { station: number; name: string; abs_pm: number; hour: number; speed_mph: number };
  chp_incidents: number;
  chp_closures: number;
  flood_reports: { incident_id: number; time: string; location: string }[];
  note: string;
}

export interface Scenario {
  scenario_id: string;
  time_note: string;
  map: {
    sr99: Polyline;
    i5: Polyline;
    cities: { name: string; lat: number; lon: number }[];
    landmarks: { name: string; abs_pm: number }[];
    closure_span: { begin_abs_pm: number; end_abs_pm: number; note: string };
  };
  replay: ReplayStep[];
  later_reports: ReplayStep[];
  observations: { woodbridge_nb: HourObs[]; turner_nb: HourObs[] };
  detector_contrast_noon: DetectorRow[];
  weather: {
    county: string;
    ar_days: number;
    window_days: number;
    prior_flood_reports: { incident_id: number; time: string; location: string }[];
    soil_moisture_jan15: number;
    soil_moisture_pct_prior_window: number;
    soil_moisture_prior_n: number;
    soil_moisture_pct_full_period: number;
    soil_moisture_full_n: number;
    /** Share of days strictly drier than January 15 (January 15 itself not counted). */
    soil_moisture_wetter_than_pct_prior_window: number;
    soil_moisture_wetter_than_pct_full_period: number;
  };
  i5_status: I5Status;
  freight: { year: number; location: string; abs_pm: number; truck_aadt: number; truck_share_pct: number; note: string };
  sources: string[];
}

export const SCENARIO = raw as unknown as Scenario;
