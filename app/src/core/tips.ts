import type { Car } from './types';
import { kgPerKm } from './trip';

export interface Tip {
  id: 'eco' | 'carpool2' | 'extraRemote' | 'ev' | 'walkFriday';
  titleFr: string;
  titleEn: string;
  descFr: string;
  descEn: string;
  gainKg: number;
  applied: boolean;
  actionable: boolean;
}

/** Réduction appliquée aux calculs quand un conseil est essayé. */
export function tipFactor(tried: string[]): number {
  let f = 1;
  if (tried.includes('eco')) f *= 0.9;
  if (tried.includes('carpool2')) f *= 0.8;
  if (tried.includes('extraRemote')) f *= 0.8;
  return f;
}

export function computeTips(car: Car, annualKm: number, tried: string[]): Tip[] {
  const baseKg = annualKm * kgPerKm(car);
  const isEv = car.fuel === 'electric';
  const list: Tip[] = [
    {
      id: 'ev',
      titleFr: 'Passer à l’électrique',
      titleEn: 'Switch to electric',
      descFr: 'Zéro émission à l’échappement. La fabrication et l’électricité ne sont pas comptées ici.',
      descEn: 'Zero tailpipe emissions. This excludes manufacturing and electricity.',
      gainKg: isEv ? 0 : baseKg,
      applied: tried.includes('ev'),
      actionable: false,
    },
    {
      id: 'carpool2',
      titleFr: 'Covoiturer 2 jours par semaine',
      titleEn: 'Carpool 2 days a week',
      descFr: 'À deux dans la voiture, deux de tes jours de travail divisés par deux.',
      descEn: 'Two people in the car, two of your work days halved.',
      gainKg: baseKg * 0.2,
      applied: tried.includes('carpool2'),
      actionable: true,
    },
    {
      id: 'extraRemote',
      titleFr: 'Télétravailler un jour de plus',
      titleEn: 'Work from home one more day',
      descFr: 'Un jour de moins sur la route chaque semaine.',
      descEn: 'One fewer day on the road each week.',
      gainKg: baseKg * 0.2,
      applied: tried.includes('extraRemote'),
      actionable: true,
    },
    {
      id: 'eco',
      titleFr: 'Éco-conduite',
      titleEn: 'Eco-driving',
      descFr: 'Moins 10 % de consommation (estimé) : anticiper, rouler souple.',
      descEn: '10% less fuel (estimate): anticipate, drive smoothly.',
      gainKg: baseKg * 0.1,
      applied: tried.includes('eco'),
      actionable: true,
    },
    {
      id: 'walkFriday',
      titleFr: 'Vendredi à pied ou à vélo',
      titleEn: 'Walk or cycle on Friday',
      descFr: 'Remplacer un trajet court par la marche ou le vélo.',
      descEn: 'Replace one short trip with walking or cycling.',
      gainKg: baseKg * 0.1,
      applied: tried.includes('walkFriday'),
      actionable: false,
    },
  ];
  return list.filter((t) => t.gainKg > 0.0001).sort((a, b) => b.gainKg - a.gainKg);
}
