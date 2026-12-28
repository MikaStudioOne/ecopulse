export type FuelType = 'petrol' | 'diesel' | 'electric';

export interface Car {
  id: string;
  name: string;
  brand?: string;
  model?: string;
  version?: string;
  fuel: FuelType;
  /** L/100 km pour thermique, kWh/100 km pour électrique (valeur mixte) */
  consumption: number;
  /** Valeurs ADEME basse vitesse (ville) et haute vitesse (autoroute) si connues */
  city?: number | null;
  highway?: number | null;
  /** Prix maison du kWh (électrique) */
  electricityPrice?: number;
  officialConsumption?: number;
  year?: number;
  photo?: string | null;
  source?: string;
  co2?: number | null;
  price?: number | null;
  powerKw?: number | null;
  powerCh?: number | null;
}

export interface Place {
  id: string;
  name: string;
  label?: string;
  lat: number;
  lon: number;
  radius?: number;
}

export interface RegularTrip {
  id: string;
  name: string;
  destId: string;
  kmOneWay: number;
  legsPerDay: 1 | 2;
  /** Jours de la semaine (0 = dimanche). Vide si foisParMois. */
  days?: number[];
  /** « toutes les N semaines » (avec anchorDate) */
  everyNWeeks?: number;
  anchorDate?: string;
  /** « N fois par mois » (sans date) */
  timesPerMonth?: number;
  followWorkCalendar?: boolean;
  active: boolean;
}

export interface CalendarConfig {
  workdays: number[];
  remoteDays: number[];
  holidays: string[];
  leaveDates: string[];
  schoolZone?: 'A' | 'B' | 'C' | null;
}

export interface TripRecord {
  id: string;
  date: string; // YYYY-MM-DD
  at: number; // timestamp ms
  destId?: string;
  destName?: string;
  mode: 'car' | 'walk' | 'other';
  km: number;
  source?: 'manual' | 'native' | 'web-demo' | 'sample' | 'provisional';
  pendingId?: string;
  leg?: 'outbound' | 'return';
  provisionalFor?: string;
  confirmedBy?: string;
  label?: string;
}

export interface FillUp {
  litres: number;
  km: number;
}

export interface RouteInfo {
  km: number;
  minutes: number;
  source: 'osrm' | 'estimated';
  geometry?: [number, number][];
  updatedAt: number;
}

export interface Profile {
  version: number;
  language: 'fr' | 'en' | 'auto';
  setupDone: boolean;
  car: Car;
  home: Place;
  destinations: Place[];
  regularTrips: RegularTrip[];
  calendar: CalendarConfig;
  fuelPrice: number;
  thresholdPct: number;
  triedTips: string[];
  customCars?: Car[];
  countryCode: string;
  countryName?: string;
  fills?: FillUp[];
  workRoute?: RouteInfo;
  monthlyCo2LimitKg?: number;
  monthlyBudget?: number;
  leaveDaysPerYear?: number;
  createdAt: number;
  /** Détection automatique active : un jour sans trajet est un jour sans voiture */
  tracking?: boolean;
  /** Profil d'exemple avec des trajets inventés, toujours signalé à l'écran */
  demo?: boolean;
}

export interface TripUse {
  km: number;
  litres: number;
  kwh: number;
  cost: number;
  co2: number;
}
