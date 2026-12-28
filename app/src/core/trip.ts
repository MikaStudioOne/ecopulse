import type { Car, FillUp, TripUse } from './types';

/** Facteurs ADEME Base Carbone (kg CO2 par litre, du réservoir à la roue). */
export const CO2_PER_LITRE: Record<'petrol' | 'diesel', number> = {
  petrol: 2.26, // SP95-E10 (plan §4)
  diesel: 2.65,
};

export function co2PerLitre(car: Pick<Car, 'fuel'>): number {
  if (car.fuel === 'diesel') return CO2_PER_LITRE.diesel;
  if (car.fuel === 'petrol') return CO2_PER_LITRE.petrol;
  return 0;
}

/**
 * Adaptation indicative de la consommation à la vitesse moyenne (facteurs
 * inspirés des écarts ville / route / autoroute de l'ADEME).
 */
export function speedFactor(avgSpeedKmh?: number): number {
  if (avgSpeedKmh == null || !Number.isFinite(avgSpeedKmh) || avgSpeedKmh <= 0) return 1;
  if (avgSpeedKmh < 30) return 1.2;
  if (avgSpeedKmh > 110) return 1.15;
  return 1;
}

export function consumptionAtSpeed(car: Car, avgSpeedKmh?: number): number {
  if (avgSpeedKmh != null && avgSpeedKmh > 0 && car.city != null && car.highway != null) {
    if (avgSpeedKmh <= 30) return car.city;
    if (avgSpeedKmh <= 70) return car.city + (car.consumption - car.city) * ((avgSpeedKmh - 30) / 40);
    if (avgSpeedKmh <= 110) return car.consumption + (car.highway - car.consumption) * ((avgSpeedKmh - 70) / 40);
    return car.highway;
  }
  return car.consumption * speedFactor(avgSpeedKmh);
}

/** Consommation corrigée par les pleins saisis (litres et km réels). */
export function correctedConsumption(official: number, fills: FillUp[]): number {
  const valid = fills.filter((f) => f.litres > 0 && f.km > 0);
  const km = valid.reduce((s, f) => s + f.km, 0);
  const litres = valid.reduce((s, f) => s + f.litres, 0);
  if (km < 100 || litres <= 0) return official;
  return (litres / km) * 100;
}

export function tripUse(
  km: number,
  car: Car,
  fuelPrice: number,
  opts?: { avgSpeedKmh?: number; electricityPrice?: number },
): TripUse {
  const cons = consumptionAtSpeed(car, opts?.avgSpeedKmh);
  if (car.fuel === 'electric') {
    const kwh = (km * cons) / 100;
    const price = opts?.electricityPrice ?? car.electricityPrice ?? 0.25;
    return { km, litres: 0, kwh, cost: kwh * price, co2: 0 };
  }
  const litres = (km * cons) / 100;
  return {
    km,
    litres,
    kwh: 0,
    cost: litres * fuelPrice,
    co2: litres * co2PerLitre(car),
  };
}

/** CO2 par km pour un trajet voiture (pour le natif). */
export function kgPerKm(car: Car, opts?: { avgSpeedKmh?: number }): number {
  const cons = consumptionAtSpeed(car, opts?.avgSpeedKmh);
  if (car.fuel === 'electric') return 0;
  return (cons / 100) * co2PerLitre(car);
}
