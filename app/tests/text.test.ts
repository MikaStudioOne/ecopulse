import { describe, it, expect } from 'vitest';
import { L, carName } from '../src/i18n';
import { money } from '../src/core/cost';

describe('Textes affichés', () => {
  it('ne répète pas le modèle de la voiture', () => {
    expect(carName('Renault CLIO CLIO (67ch)')).toBe('Renault CLIO (67ch)');
    expect(carName('Mazda 3 3.0')).toBe('Mazda 3 3.0');
  });
  it('garde le nombre et son unité sur la même ligne', () => {
    expect(L('fr', 'Tu économises 4,6 kg et 3,80 €. Sûr ?', '')).toBe('Tu économises 4,6\u00a0kg et 3,80\u00a0€. Sûr\u00a0?');
    expect(L('en', '', '3 tips, 18 km')).toBe('3 tips, 18\u00a0km');
    expect(money(3.8, 'fr')).toBe('3,80\u00a0€');
  });
});
