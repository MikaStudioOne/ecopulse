import rawModel from '../data/model.json';

export interface ModelStats {
  center: number[];
  scale: number[];
  yMean: number;
  yStd: number;
}

export interface ModelMember {
  W1: number[][];
  b1: number[];
  W2: number[];
  b2: number;
}

export interface EnsembleModel {
  hidden: number;
  seeds: number;
  paramsPerNet: number;
  paramsTotal: number;
  stats: ModelStats;
  members: ModelMember[];
}

export interface ModelFile {
  version: number;
  created_at: string;
  architecture: { inputs: number; hidden: number; outputs: number; activation: string };
  featureSpec: Record<string, unknown>;
  /** Demi-largeur relative de la fourchette (0,226 = ±22,6 %) */
  interval: { relative: number };
  proof: EnsembleModel;
  final: EnsembleModel;
  fuel: Record<
    'e10' | 'gazole',
    {
      coef: number[];
      mae_cents: number;
      persistence_mae_cents: number;
      gain_pct: number;
      test_weeks: number;
      last_week: string;
      last_price: number;
      next_change_cents: number;
      direction: 'up' | 'down';
    }
  >;
}

export const model = rawModel as unknown as ModelFile;
export const FEATURE_CLIP = 0.5;
export const TARGET_CLIP = 0.25;

export interface BuiltFeatures {
  feat: number[];
  current: number;
  relChange: number;
}

export function buildFeatures(
  values: Record<string, number>,
  featureYear: number,
): BuiltFeatures | null {
  const nums: number[] = [];
  for (let k = 10; k >= 0; k--) {
    const v = values[String(featureYear - k)];
    if (v == null || !Number.isFinite(v)) return null;
    nums.push(v);
  }
  const cur = values[String(featureYear)];
  if (cur == null || cur <= 0) return null;
  if (nums.some((v) => v <= 0)) return null;
  const g: number[] = [];
  for (let i = 1; i <= 10; i++) {
    const raw = (nums[i] - nums[i - 1]) / nums[i - 1];
    g.push(Math.max(-FEATURE_CLIP, Math.min(FEATURE_CLIP, raw)));
  }
  const mean10 = g.reduce((a, b) => a + b, 0) / 10;
  const mean3 = g.slice(-3).reduce((a, b) => a + b, 0) / 3;
  return { feat: [...g, cur, mean10, mean3], current: cur, relChange: 0 };
}

function forward(member: ModelMember, x: number[]): number {
  let out = member.b2;
  const h: number[] = new Array(member.b1.length);
  for (let j = 0; j < member.b1.length; j++) {
    let s = member.b1[j];
    for (let i = 0; i < x.length; i++) s += x[i] * member.W1[i][j];
    h[j] = Math.tanh(s);
  }
  for (let j = 0; j < member.W2.length; j++) out += h[j] * member.W2[j];
  return out;
}

export function ensemblePredict(
  ens: EnsembleModel,
  feat: number[],
): { relChange: number; std: number } {
  const { center, scale, yMean, yStd } = ens.stats;
  const xn = feat.map((v, i) => (v - center[i]) / scale[i]);
  const preds = ens.members.map((m) => forward(m, xn) * yStd + yMean);
  const mean = preds.reduce((a, b) => a + b, 0) / preds.length;
  const variance = preds.reduce((a, b) => a + (b - mean) ** 2, 0) / preds.length;
  return { relChange: mean, std: Math.sqrt(variance) };
}

export interface LevelPrediction {
  current: number;
  relChange: number;
  predicted: number;
  low: number;
  high: number;
  std: number;
}

export function predictLevel(
  values: Record<string, number>,
  featureYear: number,
  which: 'proof' | 'final' = 'final',
): LevelPrediction | null {
  const built = buildFeatures(values, featureYear);
  if (!built) return null;
  const ens = model[which];
  const { relChange, std } = ensemblePredict(ens, built.feat);
  const predicted = built.current * (1 + relChange);
  const half = model.interval.relative * predicted;
  return {
    current: built.current,
    relChange,
    predicted,
    low: predicted - half,
    high: predicted + half,
    std,
  };
}

export function fuelPrediction(
  key: 'e10' | 'gazole',
  last7Weeks: number[],
): { changeCents: number; direction: 'up' | 'down'; maeCents: number } | null {
  if (last7Weeks.length < 7) return null;
  const n = last7Weeks.length;
  const x: number[] = [];
  for (let k = 0; k < 6; k++) {
    x.push((last7Weeks[n - 1 - k] - last7Weeks[n - 2 - k]) * 100);
  }
  const recent = last7Weeks.slice(-6);
  const mean = recent.reduce((a, b) => a + b, 0) / recent.length;
  x.push((last7Weeks[n - 1] - mean) * 100);
  x.push(1);
  const fm = model.fuel[key];
  // ordre Python : 6 variations puis écart puis intercept
  const coef = fm.coef;
  const changeCents =
    x[0] * coef[0] + x[1] * coef[1] + x[2] * coef[2] + x[3] * coef[3] +
    x[4] * coef[4] + x[5] * coef[5] + x[6] * coef[6] + coef[7];
  return { changeCents, direction: changeCents > 0 ? 'up' : 'down', maeCents: fm.mae_cents };
}
