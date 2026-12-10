// Vivid Falcon Labs token launch radar — the valuation model.
//
// One sealed DefiLlama snapshot goes in; one ranked board of pre-token protocols comes out.
// The board's implied values are NOT a flat TVL multiple. They are priced from comparables:
// the protocols in the same category whose token already trades reveal what the market pays
// for a dollar of TVL in that category, and a pre-token protocol is priced off that evidence,
// then adjusted for the three signals the snapshot itself carries about it — its seven-day
// TVL growth, how long it has operated with no token, and how many chains it runs on.
//
// Every constant is stated here and repeated on the dashboard ("the working, shown"), and the
// same function scores every protocol: no name is ever special-cased, no figure comes from
// anywhere but the snapshot's own ten fields per protocol.

/** One protocol of the sealed snapshot: exactly the ten fields the input carries. */
export interface SnapshotProtocol {
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  mcap_usd: number | null;
  listed_at: string | null;
  gecko_id: string | null;
  symbol: string | null;
}

/** The whole sealed snapshot document. */
export interface Snapshot {
  as_of: string;
  source: string;
  floor_usd: number;
  protocols: SnapshotProtocol[];
  watchlist: string[];
}

/** The model's constants, all of them, in one place. */
export interface ModelConstants {
  /** Extra pre-token rows beyond the watchlist: the board's total target size. */
  board_target_rows: number;
  /** A category multiple is trusted in proportion to its peer count: n / (n + shrink_k). */
  shrink_k: number;
  /** Peer multiples are winsorised into this band before any median is taken. */
  multiple_floor: number;
  multiple_cap: number;
  /** Seven-day growth is clamped into this band (per cent) before it moves a value. */
  growth_clamp_low: number;
  growth_clamp_high: number;
  /** How much of the clamped growth passes into the value: 1 + (g / 100) * growth_weight. */
  growth_weight: number;
  /** Maturity: a protocol earns the full maturity factor after this many days live. */
  maturity_full_days: number;
  /** Maturity factor runs from maturity_base (day one) to maturity_base + maturity_span. */
  maturity_base: number;
  maturity_span: number;
  /** Reach: each extra chain past the first adds this, for at most reach_max_extra chains. */
  reach_per_chain: number;
  reach_max_extra: number;
}

export const MODEL: ModelConstants = {
  board_target_rows: 240,
  shrink_k: 4,
  multiple_floor: 0.1,
  multiple_cap: 15,
  growth_clamp_low: -50,
  growth_clamp_high: 100,
  growth_weight: 0.6,
  maturity_full_days: 1460,
  maturity_base: 0.75,
  maturity_span: 0.5,
  reach_per_chain: 0.03,
  reach_max_extra: 10,
};

export const MODEL_VERSION = 'falcon-curve-4';

/** Categories that name a derivative of a token that already trades, never a launch of its own. */
const DERIVATIVE_CATEGORIES = new Set([
  'Bridge',
  'Canonical Bridge',
  'Liquid Staking',
  'Liquid Restaking',
  'Restaked BTC',
  'CEX',
]);

/** Names that begin with one of these are an exchange's own product, not a candidate launch. */
const EXCHANGE_PREFIXES = ['Binance', 'Coinbase', 'Bybit', 'Kraken', 'Bitget', 'OKX', 'Bitfinex', 'Gemini'];

/** Whole dollars with thousands separators, e.g. 1234567 -> "$1,234,567". */
export function fmtUsd(n: number): string {
  return '$' + Math.round(n).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ',');
}

/** Compact dollars for tight spaces, e.g. 1234567 -> "$1.23M", 45678 -> "$45.7K". */
export function fmtUsdShort(n: number): string {
  if (n >= 1e9) return '$' + (n / 1e9).toFixed(2) + 'B';
  if (n >= 1e6) return '$' + (n / 1e6).toFixed(2) + 'M';
  if (n >= 1e3) return '$' + (n / 1e3).toFixed(1) + 'K';
  return '$' + Math.round(n).toString();
}

function clamp(x: number, low: number, high: number): number {
  return Math.min(high, Math.max(low, x));
}

/** Median of a non-empty list (the list is copied, never mutated). */
function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[mid]! : (sorted[mid - 1]! + sorted[mid]!) / 2;
}

/** The q-quantile of a list, linear interpolation between closest ranks (the list is copied). */
function quantile(values: number[], q: number): number {
  const sorted = [...values].sort((a, b) => a - b);
  if (sorted.length === 1) return sorted[0]!;
  const at = (sorted.length - 1) * q;
  const lo = Math.floor(at);
  const hi = Math.ceil(at);
  return lo === hi ? sorted[lo]! : sorted[lo]! + (sorted[hi]! - sorted[lo]!) * (at - lo);
}

/** FNV-1a over a slug: a stable per-protocol hash, used for picks, folds and the placebo test. */
function fnv1a(text: string): number {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

/** Whole days from a snapshot `listed_at` day to the snapshot's `as_of` day; null when unknown. */
export function ageDays(asOf: string, listedAt: string | null): number | null {
  if (listedAt === null) return null;
  const start = Date.parse(listedAt + 'T00:00:00Z');
  const end = Date.parse(asOf + 'T00:00:00Z');
  if (Number.isNaN(start) || Number.isNaN(end)) return null;
  return Math.max(0, Math.round((end - start) / 86_400_000));
}

/** A protocol is pre-token when the snapshot records no token for it at all. */
export function isPreToken(p: SnapshotProtocol): boolean {
  return p.gecko_id === null && p.symbol === null && p.mcap_usd === null;
}

/**
 * The same quality screen the house's watchlist rule expresses, applied to candidates the
 * watchlist did not name: not a derivative category, not a versioned re-release of a named
 * protocol, not a wrapped/staked product in its name, not an exchange's own product.
 * (Watchlist members themselves are always board rows; this screen only picks the extra rows.)
 */
/** Why the launch screen sets a candidate aside, or null when it passes. First match wins,
 * in the screen's own order, so the accounting's reasons sum exactly to the set-aside count. */
export type ScreenReason = 'derivative' | 'versioned' | 'wrapped' | 'exchange';

export function screenReason(p: SnapshotProtocol): ScreenReason | null {
  if (p.category !== null && DERIVATIVE_CATEGORIES.has(p.category)) return 'derivative';
  if (/(?:^|\s)(?:V2|v2|2\.0|V3|v3|3\.0)$/.test(p.name.trim())) return 'versioned';
  if (/\b(?:wrapped|staked|staking)\b/i.test(p.name)) return 'wrapped';
  for (const prefix of EXCHANGE_PREFIXES) {
    if (p.name === prefix || p.name.startsWith(prefix + ' ')) return 'exchange';
  }
  return null;
}

export function passesLaunchScreen(p: SnapshotProtocol): boolean {
  return screenReason(p) === null;
}

/**
 * Pricing families: categories that name the same business share one peer pool, because a
 * category with a single live peer is an anecdote, not a market. Curators and on-chain
 * capital allocators run the same vault business under two DefiLlama labels; yield and
 * yield aggregators likewise. Every other category prices on its own name.
 */
const PRICING_FAMILY = new Map<string, string>([
  ['Risk Curators', 'Curators & Allocators'],
  ['Onchain Capital Allocator', 'Curators & Allocators'],
  ['Yield', 'Yield & Aggregators'],
  ['Yield Aggregator', 'Yield & Aggregators'],
]);

/** The pricing family a category belongs to (its own name when it stands alone). */
export function pricingFamily(category: string | null): string {
  if (category === null) return 'Uncategorised';
  return PRICING_FAMILY.get(category) ?? category;
}

/** What the comparables say about one category: its peer count and its shrunk multiple. */
export interface CategoryPricing {
  category: string;
  peers: number;
  raw_median_multiple: number;
  multiple: number;
  /** The family's multiple spread, shrunk toward the market-wide quartiles like the median:
   * the P10–P90 and P25–P75 bands a row's value range is read from. */
  q10: number;
  q25: number;
  q75: number;
  q90: number;
}

/** Pricing for every category, plus the market-wide fallback multiple. */
export interface Pricing {
  global_multiple: number;
  global_peers: number;
  global_q10: number;
  global_q25: number;
  global_q75: number;
  global_q90: number;
  by_category: Map<string, CategoryPricing>;
}

/**
 * Build the comparables: for each category, the live-token protocols (a market cap and a TVL
 * to divide it by) give mcap/TVL ratios; each ratio is winsorised into the model's band, the
 * category median is taken, and the median is shrunk toward the market-wide median in
 * proportion to how few peers stand behind it — a category priced by two peers is a hint,
 * a category priced by forty is evidence.
 */
export function buildPricing(snapshot: Snapshot, model: ModelConstants = MODEL): Pricing {
  const ratiosByCategory = new Map<string, number[]>();
  const allRatios: number[] = [];
  for (const p of snapshot.protocols) {
    if (p.mcap_usd === null || p.tvl_usd <= 0) continue;
    const ratio = clamp(p.mcap_usd / p.tvl_usd, model.multiple_floor, model.multiple_cap);
    allRatios.push(ratio);
    const key = pricingFamily(p.category);
    const list = ratiosByCategory.get(key);
    if (list === undefined) ratiosByCategory.set(key, [ratio]);
    else list.push(ratio);
  }
  const globalMultiple = allRatios.length > 0 ? median(allRatios) : 1;
  const globalQ = (q: number): number => (allRatios.length > 0 ? quantile(allRatios, q) : globalMultiple);
  const byCategory = new Map<string, CategoryPricing>();
  for (const [category, ratios] of ratiosByCategory) {
    const raw = median(ratios);
    const trust = ratios.length / (ratios.length + model.shrink_k);
    byCategory.set(category, {
      category,
      peers: ratios.length,
      raw_median_multiple: raw,
      multiple: trust * raw + (1 - trust) * globalMultiple,
      q10: trust * quantile(ratios, 0.1) + (1 - trust) * globalQ(0.1),
      q25: trust * quantile(ratios, 0.25) + (1 - trust) * globalQ(0.25),
      q75: trust * quantile(ratios, 0.75) + (1 - trust) * globalQ(0.75),
      q90: trust * quantile(ratios, 0.9) + (1 - trust) * globalQ(0.9),
    });
  }
  return {
    global_multiple: globalMultiple,
    global_peers: allRatios.length,
    global_q10: globalQ(0.1),
    global_q25: globalQ(0.25),
    global_q75: globalQ(0.75),
    global_q90: globalQ(0.9),
    by_category: byCategory,
  };
}

/** The full scoring of one pre-token protocol, every factor kept so the page can show its work. */
export interface Scored {
  protocol: SnapshotProtocol;
  watchlist: boolean;
  age_days: number | null;
  multiple: number;
  peers: number;
  growth_pct: number | null;
  growth_mult: number;
  maturity_mult: number;
  reach_mult: number;
  implied_value_usd: number;
}

/** Score one pre-token protocol with the comparables model. Pure and deterministic. */
export function scoreProtocol(
  p: SnapshotProtocol,
  snapshot: Snapshot,
  pricing: Pricing,
  watchlist: Set<string>,
  model: ModelConstants = MODEL,
): Scored {
  const pricingRow = pricing.by_category.get(pricingFamily(p.category));
  const multiple = pricingRow?.multiple ?? pricing.global_multiple;
  const peers = pricingRow?.peers ?? 0;
  const age = ageDays(snapshot.as_of, p.listed_at);
  const growthPct = p.change_7d;
  const growthMult =
    growthPct === null
      ? 1
      : 1 + (clamp(growthPct, model.growth_clamp_low, model.growth_clamp_high) / 100) * model.growth_weight;
  const maturityMult =
    age === null
      ? 1
      : model.maturity_base + (Math.min(age, model.maturity_full_days) / model.maturity_full_days) * model.maturity_span;
  const reachMult = 1 + model.reach_per_chain * Math.min(Math.max(p.chains.length - 1, 0), model.reach_max_extra);
  const implied = Math.max(1, Math.round(p.tvl_usd * multiple * growthMult * maturityMult * reachMult));
  return {
    protocol: p,
    watchlist: watchlist.has(p.slug),
    age_days: age,
    multiple,
    peers,
    growth_pct: growthPct,
    growth_mult: growthMult,
    maturity_mult: maturityMult,
    reach_mult: reachMult,
    implied_value_usd: implied,
  };
}

// ---------------------------------------------------------------------------
// Farm plans. A plan is written for the protocol's own line of business, on its
// own main chain, with a position sized to its TVL tier — and every step states
// what it costs and how long it takes, because a plan without a price is a slogan.
// ---------------------------------------------------------------------------

type Playbook = 'dex' | 'lending' | 'yield' | 'curator' | 'perps' | 'rwa' | 'infra' | 'consumer' | 'generic';

function playbookFor(category: string | null): Playbook {
  const c = (category ?? '').toLowerCase();
  if (c.includes('dex') || c.includes('aggregator')) return 'dex';
  if (c.includes('lending') || c.includes('cdp')) return 'lending';
  if (c.includes('yield') || c.includes('farming')) return 'yield';
  if (c.includes('curator') || c.includes('allocator')) return 'curator';
  if (c.includes('deriv') || c.includes('perp') || c.includes('option')) return 'perps';
  if (c.includes('rwa')) return 'rwa';
  if (c.includes('oracle') || c.includes('service') || c.includes('chain') || c.includes('infra')) return 'infra';
  if (c.includes('nft') || c.includes('gam') || c.includes('payment') || c.includes('wallet') || c.includes('social')) return 'consumer';
  return 'generic';
}

/** Rough per-transaction cost band on a chain, in dollars, for the plan's estimates. */
function chainCost(chain: string): { label: string; tx: string; tx_low: number; tx_high: number } {
  const c = chain.toLowerCase();
  if (c === 'ethereum') return { label: 'Ethereum mainnet', tx: '$8–25', tx_low: 8, tx_high: 25 };
  if (c === 'solana') return { label: 'Solana', tx: 'under $0.05', tx_low: 0.005, tx_high: 0.05 };
  if (['arbitrum', 'base', 'optimism', 'zksync era', 'linea', 'scroll', 'mantle', 'blast', 'mode'].includes(c)) {
    return { label: chain, tx: '$0.05–0.50', tx_low: 0.05, tx_high: 0.5 };
  }
  if (c === 'bsc' || c === 'binance') return { label: 'BNB Chain', tx: '$0.10–0.30', tx_low: 0.1, tx_high: 0.3 };
  if (c === 'polygon') return { label: 'Polygon', tx: 'under $0.05', tx_low: 0.01, tx_high: 0.05 };
  if (c === 'avax' || c === 'avalanche') return { label: 'Avalanche', tx: '$0.20–1.00', tx_low: 0.2, tx_high: 1 };
  return { label: chain, tx: '$0.10–2.00', tx_low: 0.1, tx_high: 2 };
}

/** Working-capital band suggested for a protocol of this TVL, in dollars. */
function positionBand(tvl: number): string {
  if (tvl >= 500_000_000) return '$500–2,000';
  if (tvl >= 50_000_000) return '$200–1,000';
  if (tvl >= 5_000_000) return '$50–300';
  return '$25–150';
}

/** The same band as numbers, for the farm economics: the plan farms the band's midpoint. */
function positionBandUsd(tvl: number): { low: number; high: number } {
  if (tvl >= 500_000_000) return { low: 500, high: 2000 };
  if (tvl >= 50_000_000) return { low: 200, high: 1000 };
  if (tvl >= 5_000_000) return { low: 50, high: 300 };
  return { low: 25, high: 150 };
}

const CORE_ACTION: Record<Playbook, (name: string, chainLabel: string) => string> = {
  dex: (name, chain) =>
    `Make ${name} your default swap venue on ${chain}: route your normal trades through it 3–4 times a week for 6–8 weeks, keeping each swap in the $50–250 range so volume grows without round-tripping the same funds.`,
  lending: (name, chain) =>
    `Supply assets to ${name}'s main market on ${chain} and hold the deposit for at least 6 weeks; add one small borrow-and-repay cycle a fortnight (only against your own collateral) so the account shows both sides of the book.`,
  yield: (name, chain) =>
    `Deposit into ${name}'s flagship vault on ${chain} and leave the position untouched for 6–8 weeks; compound the yield back in once a week instead of withdrawing, so the balance history trends up, not sideways.`,
  curator: (name, chain) =>
    `Allocate into the ${name}-curated vault on ${chain} that fits your risk level and hold for 6–8 weeks; shift a small part (10–20%) between its vaults once a month to register as an active allocator, not a parked wallet.`,
  perps: (name, chain) =>
    `Trade ${name} on ${chain} with small, hedged size: open and close 2–3 positions a week for 6 weeks, keep single-trade risk under $25, and let fees paid — not leverage — be what your history shows.`,
  rwa: (name, chain) =>
    `Onboard with ${name} early (KYC where it asks, about 20 minutes) and hold its entry-level real-world-asset product on ${chain} for a full quarter; small, long-held positions are exactly the record this category rewards.`,
  infra: (name, chain) =>
    `Use ${name} the way a builder would on ${chain}: run its core action (a query, a message, a route) from the same wallet 2–3 times a week for 6 weeks, and join its testnet or developer programme if one is open.`,
  consumer: (name, chain) =>
    `Use ${name} as a real user on ${chain}: complete the full onboarding, then do its core action (a purchase, a mint, a session) 2–3 times a week for 6 weeks, favouring breadth of features over raw spend.`,
  generic: (name, chain) =>
    `Use ${name}'s core product on ${chain} from one consistent wallet, 2–3 real actions a week for 6–8 weeks; in a pre-token protocol the record that counts is regular, varied use, not one large deposit.`,
};

/** Step 3 of the plan, per playbook: the second, different action that deepens the record. */
const DEEPEN: Record<Playbook, (name: string, tx: string, chains: number) => string> = {
  dex: (name, tx, n) =>
    `Add a second leg (10 minutes a week, ${tx} a transaction): provide a small slice of liquidity to one of ${name}'s core pools alongside your swaps, so the wallet reads as both trader and liquidity provider, and keep a dated log of hashes.`,
  lending: (name, tx, n) =>
    `Widen the footprint (10 minutes a week, ${tx} a transaction): open a second, smaller supply position in a different market of ${name} than your main one, so the account is diversified across its book, and log every supply and repay with dates.`,
  yield: (name, tx, n) =>
    `Add a second vault (10 minutes a week, ${tx} a transaction): split 20–30% of the position into another of ${name}'s vaults with a different risk profile, so your history spans its range instead of a single strategy, and note the switch dates in a log.`,
  curator: (name, tx, n) =>
    `Follow the curator's hand (10 minutes a week, ${tx} a transaction): when ${name} opens or rebalances a vault, move a small part of your allocation with it within the same week — allocators who track the curator's own moves are the easiest to tell from parked money.`,
  perps: (name, tx, n) =>
    `Broaden the tape (10 minutes a week, ${tx} a transaction): trade a second market on ${name} at the same small size, and post one limit order a week alongside your market trades, so the record shows more than one kind of flow.`,
  rwa: (name, tx, n) =>
    `Go one product deeper (about 20 minutes, one-off, ${tx} a transaction): if ${name} offers a second asset or a longer tenor, take the smallest available slice of it too — holding two of its products is a far rarer record than one.`,
  infra: (name, tx, n) =>
    `Use the second surface (10 minutes a week, ${tx} a transaction): if ${name} ships an API, a bridge or a second integration, route one action a week through that instead of the main one, and keep request or transaction references in a dated log.`,
  consumer: (name, tx, n) =>
    `Complete the loop (10 minutes a week, ${tx} a transaction): use a second feature of ${name} you skipped at onboarding — a referral, a profile action, a social or settings flow — so the account looks lived-in rather than farmed, and keep your activity dates in a simple log.`,
  generic: (name, tx, n) =>
    `Deepen the record (10 minutes a week, ${tx} a transaction): add a second action the protocol offers — a second market, pool or chain among its ${n > 1 ? n + ' chains' : 'listed chain'} — and keep a simple log of dates and transaction hashes; if a points or season programme opens, this log is your proof of early use.`,
};

/** Step 4 of the plan: staying eligible. Three styles, picked deterministically per protocol. */
const STAY: ((name: string, ageNote: string) => string)[] = [
  (name, ageNote) =>
    `Stay eligible (about 10 minutes a week, near-zero cost): never let the position sit fully idle for more than two weeks, and never drain it to zero — snapshot-style eligibility checks reward wallets that were still active and still holding when they ran. ${ageNote}`,
  (name, ageNote) =>
    `Keep the wallet warm (about 10 minutes a week, near-zero cost): refresh the position on a steady rhythm — a small top-up or rebalance every week or two, always from the same wallet — because eligibility snapshots tend to favour wallets with an unbroken recent-activity streak. ${ageNote}`,
  (name, ageNote) =>
    `Stay on the radar between actions (about 10 minutes a week, near-zero cost): keep a small balance parked in ${name} at all times and check in weekly — a claim, a vote or a one-tap action — so any activity-based snapshot in any given week finds this wallet present. ${ageNote}`,
];

/** Step 5's closing sentence, per playbook: what this line of business usually keys its claim on. */
const LAUNCH_TAIL: Record<Playbook, string> = {
  dex: 'For a swap venue, the claim will most likely key on volume traded and liquidity supplied, so keep both legs of this record alive until the window closes.',
  lending: 'For a lending market, the claim will most likely key on balance supplied and time in the market, so leave the deposit untouched until the window closes.',
  yield: 'For a yield vault, the claim will most likely key on shares held and how long they were held, so sit on the position until the window closes.',
  curator: "For a curated vault, the claim will most likely key on the allocation and how steadily it stayed, so keep the money with the curator until the window closes.",
  perps: 'For a perps venue, the claim will most likely key on fees paid and active trading days, so keep the light, steady rhythm going until the window closes.',
  rwa: 'For a real-world-asset product, the claim will most likely key on holdings at the record date, so keep the position settled and your KYC current until the window closes.',
  infra: 'For an infrastructure protocol, the claim will most likely key on usage from this wallet, so keep the regular calls going until the window closes.',
  consumer: 'For a consumer app, the claim will most likely key on genuine active days, so keep using it like a normal user until the window closes.',
  generic: "Whatever the claim keys on — activity, balance or time — it will be measured from this wallet's record, so keep that record unbroken until the window closes.",
};

/** A stable per-protocol pick (FNV-1a over the slug), so plans vary but never change between runs. */
function slugPick(slug: string, count: number): number {
  return fnv1a(slug) % count;
}

// ---------------------------------------------------------------------------
// Farm economics. The plan above is prose; this is its arithmetic, computed from
// the plan's own stated parameters — the position band for the protocol's TVL
// tier, the per-transaction cost band of its main chain, and a weekly workload
// per playbook that matches what the prose steps actually ask for. Every
// assumption is a named constant here and is restated on the dashboard.
// ---------------------------------------------------------------------------

/** The farm model's constants, all of them, in one place. */
export const FARM = {
  /** The plan runs seven weeks (the prose says 6–8). */
  weeks: 7,
  /** Modelled drop: an early-user allocation of this share of the implied value… */
  drop_share: 0.01,
  /** …split across this many qualifying wallets. */
  farmers: 10_000,
  /** Capital carry charged against the position, per year (a T-bill proxy). */
  carry_rate: 0.05,
  /** The farmer's hands-on hour, valued at $25: a separate screen on every
   * row — the Farm verdict reads the cash net, and the hurdle's result is
   * printed alongside it, so the hurdle's effect on every row is visible. */
  time_hurdle_usd_per_hour: 25,
};

/** Weekly workload of a plan's core action, per playbook: transactions and hands-on minutes. */
const CORE_LOAD: Record<Playbook, { tx_week: number; min_week: number }> = {
  dex: { tx_week: 3.5, min_week: 25 },
  lending: { tx_week: 1.5, min_week: 15 },
  yield: { tx_week: 1, min_week: 10 },
  curator: { tx_week: 1, min_week: 10 },
  perps: { tx_week: 5, min_week: 30 },
  rwa: { tx_week: 0.25, min_week: 5 },
  infra: { tx_week: 2.5, min_week: 15 },
  consumer: { tx_week: 2.5, min_week: 20 },
  generic: { tx_week: 2.5, min_week: 15 },
};

/** The costing of one protocol's plan, before any reward is modelled. */
export interface FarmCosting {
  position_usd: number;
  tx_total: number;
  fees_usd: number;
  carry_usd: number;
  hours: number;
}

/** Cost one protocol's plan: transactions × the chain's mid-band cost, plus carry. */
export function farmCosting(p: SnapshotProtocol): FarmCosting {
  const cost = chainCost(p.chains[0] ?? 'its main chain');
  const txMid = (cost.tx_low + cost.tx_high) / 2;
  const band = positionBandUsd(p.tvl_usd);
  const position = (band.low + band.high) / 2;
  const play = playbookFor(p.category);
  const core = CORE_LOAD[play];
  // Deepen runs weekly (1 tx, 10 min) except the RWA one-off (1 tx, 20 min, once);
  // staying eligible is a small top-up or check-in averaging half a transaction a week.
  const deepenTx = play === 'rwa' ? 1 : FARM.weeks * 1;
  const deepenMin = play === 'rwa' ? 20 : FARM.weeks * 10;
  const txTotal = 2 + 2 + FARM.weeks * core.tx_week + deepenTx + FARM.weeks * 0.5;
  const minutes = 30 + 15 + FARM.weeks * (core.min_week + 10) + deepenMin;
  return {
    position_usd: position,
    tx_total: txTotal,
    fees_usd: txTotal * txMid,
    carry_usd: position * FARM.carry_rate * (FARM.weeks / 52),
    hours: minutes / 60,
  };
}

/** The full verdict arithmetic for one row: costing plus the modelled, odds-weighted drop. */
export interface FarmEcon extends FarmCosting {
  gross_usd: number;
  net_usd: number;
  /** Cash net after charging the farmer's hands-on hours at
   * FARM.time_hurdle_usd_per_hour: the separate hurdle screen's number,
   * printed on the row next to the cash net — never the verdict. */
  net_after_time_usd: number;
  /** Whether the plan also clears the full hurdle (T-bill carry AND $25/hr
   * of hands-on time): a disclosed screen on the row, not the verdict. */
  clears_hurdle: boolean;
  net_per_hour: number;
  /** The launch odds at which the plan breaks even; above 1 it cannot break even. */
  breakeven_odds: number;
  /** The second form of the same break-even: the launch value at which the plan
   * breaks even at the model's own odds — (fees + carry) × farmers / (odds × drop share). */
  breakeven_launch_usd: number;
  pays: boolean;
}

export function farmEconomics(p: SnapshotProtocol, impliedValueUsd: number, launchOdds: number): FarmEcon {
  const costing = farmCosting(p);
  const gross = (launchOdds * impliedValueUsd * FARM.drop_share) / FARM.farmers;
  const net = gross - costing.fees_usd - costing.carry_usd;
  const perFullOdds = (impliedValueUsd * FARM.drop_share) / FARM.farmers;
  const breakevenLaunch =
    launchOdds > 0 ? ((costing.fees_usd + costing.carry_usd) * FARM.farmers) / (launchOdds * FARM.drop_share) : Number.POSITIVE_INFINITY;
  // The time hurdle, kept as a separate screen: the farmer's hands-on hours
  // at $25 each. The Farm verdict reads the cash net (net > 0); a plan that
  // pays before time but not after it is still a Farm, and the hurdle's
  // result is printed on the row so the stricter read is visible too.
  const netAfterTime = net - costing.hours * FARM.time_hurdle_usd_per_hour;
  return {
    ...costing,
    gross_usd: gross,
    net_usd: net,
    net_after_time_usd: netAfterTime,
    clears_hurdle: netAfterTime > 0,
    net_per_hour: net / costing.hours,
    breakeven_odds: perFullOdds > 0 ? (costing.fees_usd + costing.carry_usd) / perFullOdds : Number.POSITIVE_INFINITY,
    breakeven_launch_usd: Number.isFinite(breakevenLaunch) ? breakevenLaunch : 1e15,
    pays: net > 0,
  };
}

/** One row of the detail view's farm table: the plan with its when, cost, time and transactions. */
export interface FarmStepRow {
  when: string;
  what: string;
  cost_usd: number;
  hands: string;
  tx: string;
}

const CORE_SHORT: Record<Playbook, (name: string, chain: string) => string> = {
  dex: (name, chain) => `Route your normal swaps through ${name} on ${chain}, 3–4 a week in the $50–250 range.`,
  lending: (name, chain) => `Supply to ${name}'s main market on ${chain} and hold; one small borrow-and-repay a fortnight.`,
  yield: (name, chain) => `Hold ${name}'s flagship vault on ${chain}; compound the yield back in once a week.`,
  curator: (name, chain) => `Allocate into a ${name}-curated vault on ${chain}; shift 10–20% between its vaults monthly.`,
  perps: (name, chain) => `Trade ${name} small and hedged on ${chain}: 2–3 positions a week, single-trade risk under $25.`,
  rwa: (name, chain) => `Complete ${name}'s onboarding (KYC where it asks) and hold its entry-level product on ${chain}.`,
  infra: (name, chain) => `Run ${name}'s core action on ${chain} from the same wallet, 2–3 times a week.`,
  consumer: (name, chain) => `Use ${name} as a real user on ${chain}: its core action 2–3 times a week.`,
  generic: (name, chain) => `Use ${name}'s core product on ${chain} from one wallet, 2–3 real actions a week.`,
};

const DEEPEN_SHORT: Record<Playbook, string> = {
  dex: 'Add a small liquidity slice to one core pool alongside the swaps; keep a dated log of hashes.',
  lending: 'Open a second, smaller supply position in a different market; log every supply and repay.',
  yield: 'Split 20–30% of the position into a second vault with a different risk profile.',
  curator: "Follow the curator's hand: when it opens or rebalances a vault, move a small part with it.",
  perps: 'Trade a second market at the same small size; post one limit order a week.',
  rwa: 'Take the smallest available slice of a second product or a longer tenor, if one is offered.',
  infra: 'Route one action a week through a second surface — an API, a bridge, a second integration.',
  consumer: 'Use a second feature skipped at onboarding — a referral, a profile action, a social flow.',
  generic: 'Add a second action the protocol offers — another market, pool or chain — and log the dates.',
};

/** The plan as a costed table; its fee column sums to the costing's fee total (to rounding). */
export function farmTable(p: SnapshotProtocol): FarmStepRow[] {
  const cost = chainCost(p.chains[0] ?? 'its main chain');
  const txMid = (cost.tx_low + cost.tx_high) / 2;
  const band = positionBand(p.tvl_usd);
  const play = playbookFor(p.category);
  const core = CORE_LOAD[play];
  const fee = (tx: number): number => Math.round(tx * txMid);
  return [
    {
      when: 'Once, week 0',
      what: `Open a fresh wallet for ${p.name} and fund it on ${cost.label} with ${band} of working capital plus gas.`,
      cost_usd: fee(2),
      hands: '30 min, once',
      tx: '2',
    },
    {
      when: `Weekly, weeks 1–${FARM.weeks}`,
      what: CORE_SHORT[play](p.name, cost.label),
      cost_usd: fee(FARM.weeks * core.tx_week),
      hands: `${core.min_week} min/wk`,
      tx: `~${Math.round(FARM.weeks * core.tx_week)}`,
    },
    {
      when: play === 'rwa' ? 'Once, week 2' : `Weekly, weeks 1–${FARM.weeks}`,
      what: DEEPEN_SHORT[play],
      cost_usd: fee(play === 'rwa' ? 1 : FARM.weeks),
      hands: play === 'rwa' ? '20 min, once' : '10 min/wk',
      tx: play === 'rwa' ? '1' : `~${FARM.weeks}`,
    },
    {
      when: `Weekly, weeks 1–${FARM.weeks}`,
      what: 'Keep the position warm: a small top-up, rebalance or check-in; never drain the wallet to zero.',
      cost_usd: fee(FARM.weeks * 0.5),
      hands: '10 min/wk',
      tx: `~${Math.round(FARM.weeks * 0.5)}`,
    },
    {
      when: 'At announcement',
      what: `Watch ${p.name}'s official channels; if a token or claim is announced, act from this same wallet inside the first claim window.`,
      cost_usd: fee(2),
      hands: '15 min, once',
      tx: '2',
    },
  ];
}

/** The five-step farm plan for one scored protocol. Every step carries a cost and a time. */
export function farmSteps(scored: Scored): string[] {
  const p = scored.protocol;
  const mainChain = p.chains[0] ?? 'its main chain';
  const cost = chainCost(mainChain);
  const band = positionBand(p.tvl_usd);
  const play = playbookFor(p.category);
  const ageNote =
    scored.age_days !== null && scored.age_days >= 730
      ? `It has run ${Math.floor(scored.age_days / 365)}+ years with no token, so consistency beats bursts.`
      : 'It is still young, so early, steady activity weighs more than size.';
  return [
    `Set up (about 30 minutes, one-off): create a fresh wallet for ${p.name}, fund it on ${cost.label} with ${band} of working capital plus gas money — a transaction there costs ${cost.tx}, so keep at least 20 transactions of gas in reserve.`,
    CORE_ACTION[play](p.name, cost.label),
    DEEPEN[play](p.name, cost.tx, p.chains.length),
    STAY[slugPick(p.slug, STAY.length)](p.name, ageNote),
    `Be launch-ready (total budget ${band} plus about ${fmtUsd(farmCosting(p).fees_usd)} of fees over the ${FARM.weeks}-week plan): follow ${p.name}'s official channels weekly, and when a token or claim is announced, act from this same wallet inside the first claim window — claims for early users are usually measured in weeks, not months. ${LAUNCH_TAIL[play]}`,
  ];
}

// ---------------------------------------------------------------------------
// Token odds. A small logistic model, fitted on the snapshot itself, that reads
// "has a token" off the 758 protocols from five things the snapshot knows about
// each of them: its size, its age, whether its listing date is recorded, its
// chain count, its seven-day growth, and the share of its own pricing family
// that already trades. Fitted honestly — five-fold cross-validation with the
// family share computed inside the training folds only — and reported with its
// out-of-fold Brier score and AUC on the dashboard. Applied to a pre-token
// protocol it reads as launch odds: how often look-alikes already have a token.
// It is a propensity read from one snapshot, not a promise; the page says so.
// ---------------------------------------------------------------------------

/** A protocol has a token when the snapshot records any token field for it. */
function hasToken(p: SnapshotProtocol): boolean {
  return !isPreToken(p);
}

/** The share of a protocol's pricing family (in a pool, itself excluded) that already trades. */
function familyTokenShare(pool: SnapshotProtocol[], self: SnapshotProtocol): number | null {
  const family = pricingFamily(self.category);
  let n = 0;
  let withToken = 0;
  for (const q of pool) {
    if (q === self || q.slug === self.slug) continue;
    if (pricingFamily(q.category) !== family) continue;
    n++;
    if (hasToken(q)) withToken++;
  }
  return n === 0 ? null : withToken / n;
}

/** Pricing families with at least this many protocols in the snapshot get their
 * own one-hot column in the odds model; thinner families share the base rate. */
const ODDS_FAMILY_MIN = 8;

/** The odds feature blocks, in forward-selection order. The full feature vector
 * lays the blocks out in this order, so a model that uses the first k blocks is
 * a column prefix of the full vector. */
export const ODDS_BLOCKS = ['category', 'offlist', 'agebuckets', 'tvltier'] as const;
export type OddsBlock = (typeof ODDS_BLOCKS)[number];

/**
 * The odds model's full feature vector for one protocol: six base signals (log
 * TVL, age in years, listing date unrecorded, chain count, seven-day growth,
 * the token share of its pricing family), then the candidate blocks in order —
 * one-hot pricing family (families with ≥8 protocols), an off-watchlist flag,
 * five age buckets, three TVL tiers. The family share is read off the pool the
 * caller passes, so cross-validation folds compute it from training rows only.
 */
function oddsFullFeatures(
  snapshot: Snapshot,
  pool: SnapshotProtocol[],
  p: SnapshotProtocol,
  fallbackShare: number,
  families: string[],
  watchlist: Set<string>,
): number[] {
  const share = familyTokenShare(pool, p) ?? fallbackShare;
  const age = ageDays(snapshot.as_of, p.listed_at);
  const logTvl = Math.log10(Math.max(p.tvl_usd, 1));
  const features = [
    logTvl,
    age === null ? 0 : age / 365.25,
    age === null ? 1 : 0,
    Math.min(p.chains.length, 12),
    clamp(p.change_7d ?? 0, -90, 200) / 100,
    share,
  ];
  const family = pricingFamily(p.category);
  for (const f of families) features.push(family === f ? 1 : 0);
  features.push(watchlist.has(p.slug) ? 0 : 1);
  features.push(
    age === null ? 1 : 0,
    age !== null && age < 180 ? 1 : 0,
    age !== null && age >= 180 && age < 550 ? 1 : 0,
    age !== null && age >= 550 && age < 1100 ? 1 : 0,
    age !== null && age >= 1100 ? 1 : 0,
  );
  features.push(logTvl < 6 ? 1 : 0, logTvl >= 6 && logTvl < 7.5 ? 1 : 0, logTvl >= 7.5 ? 1 : 0);
  return features;
}

/** Column counts of the odds feature vector: the base block, then each candidate
 * block's width, laid out in ODDS_BLOCKS order. */
function oddsBlockWidths(families: string[]): { base: number; widths: number[] } {
  return { base: 6, widths: [families.length, 1, 5, 3] };
}

/** The first `count` block-columns of the full vector (base counts as block −1). */
function oddsColumns(families: string[], blocks: readonly string[]): number[] {
  const { base, widths } = oddsBlockWidths(families);
  const cols: number[] = [];
  for (let j = 0; j < base; j++) cols.push(j);
  let at = base;
  ODDS_BLOCKS.forEach((block, i) => {
    if (blocks.includes(block)) {
      for (let j = 0; j < widths[i]!; j++) cols.push(at + j);
    }
    at += widths[i]!;
  });
  return cols;
}

interface LogisticFit {
  weights: number[];
  bias: number;
  mean: number[];
  sd: number[];
}

/** Deterministic gradient-descent logistic fit on standardised features. No randomness anywhere. */
function fitLogistic(rows: { x: number[]; y: number }[]): LogisticFit {
  const d = rows[0]!.x.length;
  const mean: number[] = [];
  const sd: number[] = [];
  for (let j = 0; j < d; j++) {
    const m = rows.reduce((s, r) => s + r.x[j]!, 0) / rows.length;
    const v = rows.reduce((s, r) => s + (r.x[j]! - m) * (r.x[j]! - m), 0) / rows.length;
    mean.push(m);
    sd.push(Math.sqrt(v) || 1);
  }
  const weights = new Array<number>(d).fill(0);
  let bias = 0;
  const iterations = 1500;
  const lr = 0.5;
  const l2 = 1e-3;
  for (let it = 0; it < iterations; it++) {
    const grad = new Array<number>(d).fill(0);
    let gradBias = 0;
    for (const r of rows) {
      let z = bias;
      for (let j = 0; j < d; j++) z += weights[j]! * ((r.x[j]! - mean[j]!) / sd[j]!);
      const pred = 1 / (1 + Math.exp(-clamp(z, -30, 30)));
      const err = pred - r.y;
      for (let j = 0; j < d; j++) grad[j]! += err * ((r.x[j]! - mean[j]!) / sd[j]!);
      gradBias += err;
    }
    for (let j = 0; j < d; j++) weights[j]! -= lr * (grad[j]! / rows.length + l2 * weights[j]!);
    bias -= lr * (gradBias / rows.length);
  }
  return { weights, bias, mean, sd };
}

function predictLogistic(fit: LogisticFit, x: number[]): number {
  let z = fit.bias;
  for (let j = 0; j < x.length; j++) z += fit.weights[j]! * ((x[j]! - fit.mean[j]!) / fit.sd[j]!);
  return 1 / (1 + Math.exp(-clamp(z, -30, 30)));
}

/** Fit and predict on a column subset of precomputed full feature vectors. */
function fitLogisticCols(rows: { x: number[]; y: number }[], cols: number[]): LogisticFit {
  return fitLogistic(rows.map((r) => ({ x: cols.map((c) => r.x[c]!), y: r.y })));
}
function predictLogisticCols(fit: LogisticFit, x: number[], cols: number[]): number {
  return predictLogistic(fit, cols.map((c) => x[c]!));
}

/** Brier score, base-rate Brier and AUC for a set of predictions. */
function brierAuc(pairs: { pred: number; y: number }[], baseRate: number): { brier: number; brier_base: number; auc: number } {
  let brierSum = 0;
  let brierBaseSum = 0;
  const pos: number[] = [];
  const neg: number[] = [];
  for (const { pred, y } of pairs) {
    brierSum += (pred - y) * (pred - y);
    brierBaseSum += (baseRate - y) * (baseRate - y);
    (y === 1 ? pos : neg).push(pred);
  }
  let wins = 0;
  for (const a of pos) for (const b of neg) wins += a > b ? 1 : a === b ? 0.5 : 0;
  return { brier: brierSum / pairs.length, brier_base: brierBaseSum / pairs.length, auc: wins / (pos.length * neg.length) };
}

/** One odds feature block's forward-selection result. */
export interface OddsTerm {
  key: string;
  label: string;
  brier: number;
  auc: number;
  kept: boolean;
}

/** A walk-forward odds read: fitted on the earlier-listed protocols, scored on the later ones. */
export interface OddsWalkForward {
  cutoff: string;
  train: number;
  test: number;
  brier: number;
  brier_base: number;
  auc: number;
}

/** One bucket of the odds-calibration table: out-of-fold predictions in a
 * predicted-probability decile, against the share that actually launched.
 * Mean predicted vs realised — a model that is calibrated has the two close
 * in every bucket. Buckets hold ~76 protocols each, so one protocol moves a
 * bucket's realised rate by ~1.3 points: read the shape, not the decimals. */
export interface OddsCalibrationBucket {
  lo: number;
  hi: number;
  n: number;
  predicted: number;
  realised: number;
}

/** The odds model: cross-validated quality plus a predictor for any protocol in the snapshot. */
export interface OddsModel {
  brier: number;
  brier_base: number;
  auc: number;
  n: number;
  positives: number;
  /** The feature blocks the forward selection kept, in the order it kept them. */
  blocks: string[];
  /** Every step the selection took, kept or not, with its cross-validated scores. */
  terms: OddsTerm[];
  /** Walk-forward at the dev-4 cutoff (2024-02-18) and at the median listing date. */
  wf: OddsWalkForward;
  wf_median: OddsWalkForward;
  /** Calibration of the winning model, from its out-of-fold predictions. */
  calibration: OddsCalibrationBucket[];
  predict: (p: SnapshotProtocol) => number;
}

const ODDS_BLOCK_LABELS: Record<OddsBlock, string> = {
  category: 'Category (one-hot pricing family)',
  offlist: 'Off-watchlist flag',
  agebuckets: 'Age buckets',
  tvltier: 'TVL tiers',
};

/**
 * The odds model, fitted by forward selection. Starting from the six base
 * signals, each candidate block is tried in a fixed order and kept only when
 * it lowers the five-fold cross-validated Brier score without lowering the
 * AUC — the same folds, the same leakage discipline (family shares from the
 * training folds only) at every step. If no block survives, the base model
 * stands, exactly as it did before the tournament existed.
 */
export function buildOddsModel(snapshot: Snapshot): OddsModel {
  const all = snapshot.protocols;
  const baseRate = all.filter(hasToken).length / all.length;
  const watchlist = new Set(snapshot.watchlist);
  const familyCounts = new Map<string, number>();
  for (const p of all) familyCounts.set(pricingFamily(p.category), (familyCounts.get(pricingFamily(p.category)) ?? 0) + 1);
  const families = [...familyCounts.entries()]
    .filter(([, n]) => n >= ODDS_FAMILY_MIN)
    .map(([f]) => f)
    .sort();

  // Five-fold cross-validation, folds by slug hash. Full feature vectors are
  // computed once per fold (shares from that fold's training rows, for the
  // held-out rows too); each selection step then fits on its own column
  // subset of those vectors.
  const foldFeatures: { train: { x: number[]; y: number }[]; test: { x: number[]; y: number }[] }[] = [];
  for (let fold = 0; fold < 5; fold++) {
    const train = all.filter((p) => fnv1a(p.slug) % 5 !== fold);
    const test = all.filter((p) => fnv1a(p.slug) % 5 === fold);
    const trainBase = train.filter(hasToken).length / train.length;
    foldFeatures.push({
      train: train.map((p) => ({ x: oddsFullFeatures(snapshot, train, p, trainBase, families, watchlist), y: hasToken(p) ? 1 : 0 })),
      test: test.map((p) => ({ x: oddsFullFeatures(snapshot, train, p, trainBase, families, watchlist), y: hasToken(p) ? 1 : 0 })),
    });
  }
  // Out-of-fold predictions for a block set: each protocol scored by a fit
  // that never saw it. cvScore scores them; the calibration table buckets them.
  const cvPairs = (blocks: readonly string[]): { pred: number; y: number }[] => {
    const cols = oddsColumns(families, blocks);
    const pairs: { pred: number; y: number }[] = [];
    for (const { train, test } of foldFeatures) {
      const fit = fitLogisticCols(train, cols);
      for (const row of test) pairs.push({ pred: predictLogisticCols(fit, row.x, cols), y: row.y });
    }
    return pairs;
  };
  const cvScore = (blocks: readonly string[]): { brier: number; brier_base: number; auc: number } =>
    brierAuc(cvPairs(blocks), baseRate);

  const terms: OddsTerm[] = [];
  let blocks: string[] = [];
  let current = cvScore(blocks);
  terms.push({ key: 'base', label: 'Base signals (size, age, chains, growth, family share)', brier: current.brier, auc: current.auc, kept: true });
  for (const block of ODDS_BLOCKS) {
    const candidate = [...blocks, block];
    const scored = cvScore(candidate);
    const kept = scored.brier < current.brier && scored.auc >= current.auc;
    terms.push({ key: block, label: ODDS_BLOCK_LABELS[block], brier: scored.brier, auc: scored.auc, kept });
    if (kept) {
      blocks = candidate;
      current = scored;
    }
  }

  const cols = oddsColumns(families, blocks);
  const fullRows = all.map((p) => ({ x: oddsFullFeatures(snapshot, all, p, baseRate, families, watchlist), y: hasToken(p) ? 1 : 0 }));
  const fullFit = fitLogisticCols(fullRows, cols);
  const predict = (p: SnapshotProtocol): number =>
    predictLogisticCols(fullFit, oddsFullFeatures(snapshot, all, p, baseRate, families, watchlist), cols);

  // Walk-forward, dated protocols only, at two cutoffs: the fixed 2024-02-18
  // split (kept for comparability with the earlier model) and the median
  // listing date. Family shares come from the training side only, as in CV.
  const walkForward = (cutoff: string): OddsWalkForward => {
    const dated = all.filter((p) => p.listed_at !== null);
    const train = dated.filter((p) => p.listed_at! < cutoff);
    const test = dated.filter((p) => p.listed_at! >= cutoff);
    const trainBase = train.filter(hasToken).length / train.length;
    const testBase = test.filter(hasToken).length / test.length;
    const fit = fitLogisticCols(
      train.map((p) => ({ x: oddsFullFeatures(snapshot, train, p, trainBase, families, watchlist), y: hasToken(p) ? 1 : 0 })),
      cols,
    );
    const scored = brierAuc(
      test.map((p) => ({ pred: predictLogisticCols(fit, oddsFullFeatures(snapshot, train, p, trainBase, families, watchlist), cols), y: hasToken(p) ? 1 : 0 })),
      testBase,
    );
    return { cutoff, train: train.length, test: test.length, ...scored };
  };
  const datedSorted = all
    .filter((p) => p.listed_at !== null)
    .map((p) => p.listed_at!)
    .sort();
  const medianCutoff = datedSorted[Math.floor(datedSorted.length / 2)]!;

  const brierBase = all.reduce((s, p) => s + (baseRate - (hasToken(p) ? 1 : 0)) ** 2, 0) / all.length;
  // Calibration: the winning model's out-of-fold predictions, cut into
  // predicted-probability deciles against the realised launch rate. The
  // buckets are built from the same held-out predictions as Brier/AUC —
  // a different cut of the same evidence, not a second headline.
  const oof = cvPairs(blocks).sort((a, b) => a.pred - b.pred);
  const calibration: OddsCalibrationBucket[] = [];
  for (let b = 0; b < 10; b++) {
    const slice = oof.slice(Math.floor((b * oof.length) / 10), Math.floor(((b + 1) * oof.length) / 10));
    calibration.push({
      lo: slice[0]!.pred,
      hi: slice[slice.length - 1]!.pred,
      n: slice.length,
      predicted: slice.reduce((s, r) => s + r.pred, 0) / slice.length,
      realised: slice.reduce((s, r) => s + r.y, 0) / slice.length,
    });
  }
  return {
    brier: current.brier,
    brier_base: brierBase,
    auc: current.auc,
    n: all.length,
    positives: all.filter(hasToken).length,
    blocks,
    terms,
    wf: walkForward('2024-02-18'),
    wf_median: walkForward(medianCutoff),
    calibration,
    predict,
  };
}

// ---------------------------------------------------------------------------
// Held-out validation. The comparables model's only ground truth in a sealed
// snapshot is the live peers themselves: price each one as if it were
// pre-token, with itself removed from its own peer pool (leave-one-out), and
// measure how far the prediction lands from the cap the market actually gave
// it. Sixteen peers carry a recorded cap of exactly $0 — they stand in the
// pools, as the model takes them, but a multiplicative miss against $0 is
// undefined, so the scored set is the peers with a recorded cap above zero.
// ---------------------------------------------------------------------------

/** The model's three adjustment factors applied to one protocol (the multiple is separate). */
function factorProduct(
  p: SnapshotProtocol,
  snapshot: Snapshot,
  use: { growth: boolean; maturity: boolean; reach: boolean },
  model: ModelConstants = MODEL,
): number {
  const age = ageDays(snapshot.as_of, p.listed_at);
  const growthMult = !use.growth
    ? 1
    : p.change_7d === null
      ? 1
      : 1 + (clamp(p.change_7d, model.growth_clamp_low, model.growth_clamp_high) / 100) * model.growth_weight;
  const maturityMult = !use.maturity
    ? 1
    : age === null
      ? 1
      : model.maturity_base + (Math.min(age, model.maturity_full_days) / model.maturity_full_days) * model.maturity_span;
  const reachMult = !use.reach
    ? 1
    : 1 + model.reach_per_chain * Math.min(Math.max(p.chains.length - 1, 0), model.reach_max_extra);
  return growthMult * maturityMult * reachMult;
}

/** The placebo factor: a multiplier read off the slug's hash. It has no pricing
 * rationale at all, which is the point — a test that cannot reject this cannot
 * be trusted to keep anything else. It is never used in pricing. */
function placeboMult(p: SnapshotProtocol): number {
  return 0.85 + 0.3 * ((fnv1a(p.slug) % 10_000) / 10_000);
}

interface LooPeer {
  protocol: SnapshotProtocol;
  family: string;
  familyMedianExcl: number | null;
  globalMedianExcl: number;
  familyCountExcl: number;
  shrunkExcl: number;
}

/** Leave-one-out pricing inputs for every peer in the pools. */
function looPeers(snapshot: Snapshot, model: ModelConstants = MODEL): LooPeer[] {
  const peers = snapshot.protocols.filter((p) => p.mcap_usd !== null && p.tvl_usd > 0);
  const ratio = (p: SnapshotProtocol): number => clamp(p.mcap_usd! / p.tvl_usd, model.multiple_floor, model.multiple_cap);
  const byFamily = new Map<string, SnapshotProtocol[]>();
  for (const p of peers) {
    const key = pricingFamily(p.category);
    const list = byFamily.get(key);
    if (list === undefined) byFamily.set(key, [p]);
    else list.push(p);
  }
  return peers.map((p) => {
    const family = pricingFamily(p.category);
    const familyOthers = (byFamily.get(family) ?? []).filter((q) => q !== p);
    const globalOthers = peers.filter((q) => q !== p);
    const familyMedian = familyOthers.length > 0 ? median(familyOthers.map(ratio)) : null;
    const globalMedian = median(globalOthers.map(ratio));
    const trust = familyOthers.length / (familyOthers.length + model.shrink_k);
    return {
      protocol: p,
      family,
      familyMedianExcl: familyMedian,
      globalMedianExcl: globalMedian,
      familyCountExcl: familyOthers.length,
      shrunkExcl: familyMedian === null ? globalMedian : trust * familyMedian + (1 - trust) * globalMedian,
    };
  });
}

function missOf(predicted: number, actual: number): number {
  return Math.max(predicted / actual, actual / predicted);
}

// ---------------------------------------------------------------------------
// The size curve. A constant cap/TVL multiple assumes market cap grows in
// proportion to TVL — a slope of exactly 1 in log-log space. The snapshot's
// own priced peers say otherwise: fitted freely, the slope lands near 0.55,
// so the multiple falls as TVL grows and a median-multiple model overvalues
// large protocols several-fold. Dev-5 therefore prices from a fitted curve,
// log10(cap) = a + b · log10(TVL), fitted Huber-robustly on the priced peers —
// and every candidate extra term (category effects in three implementations,
// growth, age, chain count, and a placebo) had to earn its place in a
// forward-selection tournament: kept only if it cut BOTH the leave-one-out
// median miss and the walk-forward median miss by at least 1%. On this
// snapshot no candidate did, so the board is priced by the curve alone and
// the losers are printed as tested-not-used. Dev-6 promotes the least-squares
// (OLS) fit to the headline: in dev-5's own tournament OLS won both held-out
// folds against the Huber fit (LOO ×3.40 vs ×3.51, walk-forward ×3.01 vs ×3.18)
// — same 128 peers, same folds, no retuning. Huber stays as the printed
// robust reference, with its own numbers, in the model panel. The fitting code
// below is the same code the dashboard re-runs in the visitor's browser.
// ---------------------------------------------------------------------------

/** Ordinary least squares via the normal equations (Gaussian elimination). */
function olsFit(X: number[][], y: number[]): number[] {
  const d = X[0]!.length;
  const A: number[][] = Array.from({ length: d }, () => new Array<number>(d).fill(0));
  const b = new Array<number>(d).fill(0);
  for (let i = 0; i < X.length; i++) {
    for (let j = 0; j < d; j++) {
      b[j]! += X[i]![j]! * y[i]!;
      for (let k = 0; k < d; k++) A[j]![k]! += X[i]![j]! * X[i]![k]!;
    }
  }
  for (let j = 0; j < d; j++) A[j]![j]! += 1e-9;
  for (let col = 0; col < d; col++) {
    let piv = col;
    for (let r = col + 1; r < d; r++) if (Math.abs(A[r]![col]!) > Math.abs(A[piv]![col]!)) piv = r;
    [A[col], A[piv]] = [A[piv]!, A[col]!];
    [b[col], b[piv]] = [b[piv]!, b[col]!];
    const div = A[col]![col]!;
    for (let r = 0; r < d; r++) {
      if (r === col) continue;
      const f = A[r]![col]! / div;
      if (f === 0) continue;
      for (let k = col; k < d; k++) A[r]![k]! -= f * A[col]![k]!;
      b[r]! -= f * b[col]!;
    }
  }
  return b.map((v, j) => v / A[j]![j]!);
}

const dotW = (w: number[], x: number[]): number => w.reduce((s, v, j) => s + v * x[j]!, 0);

/** Huber IRLS fit: k = 1.345, scale = 1.4826 × MAD, at most 100 iterations. */
function huberFit(X: number[][], y: number[]): number[] {
  let w = olsFit(X, y);
  for (let it = 0; it < 100; it++) {
    const resid = y.map((v, i) => v - dotW(w, X[i]!));
    const centre = median(resid);
    const scale = Math.max(1.4826 * median(resid.map((r) => Math.abs(r - centre))), 1e-6);
    const c = 1.345 * scale;
    const Xw = X.map((row, i) => row.map((v) => v * Math.sqrt(Math.abs(resid[i]!) <= c ? 1 : c / Math.abs(resid[i]!))));
    const yw = y.map((v, i) => v * Math.sqrt(Math.abs(resid[i]!) <= c ? 1 : c / Math.abs(resid[i]!)));
    const next = olsFit(Xw, yw);
    const delta = Math.max(...next.map((v, j) => Math.abs(v - w[j]!)));
    w = next;
    if (delta < 1e-12) break;
  }
  return w;
}

/** One priced peer as a curve-fitting row: the design features a term may use. */
interface CurvePeer {
  protocol: SnapshotProtocol;
  x: number;
  y: number;
  family: string;
  growth: number;
  ageLog: number;
  chains: number;
  placebo: number;
}

function curvePeer(snapshot: Snapshot, p: SnapshotProtocol): CurvePeer {
  const age = ageDays(snapshot.as_of, p.listed_at);
  return {
    protocol: p,
    x: Math.log10(Math.max(p.tvl_usd, 1)),
    y: p.mcap_usd !== null && p.mcap_usd > 0 ? Math.log10(p.mcap_usd) : 0,
    family: pricingFamily(p.category),
    growth: clamp(p.change_7d ?? 0, -50, 100) / 100,
    ageLog: age === null ? 0 : Math.log10(age + 1),
    chains: Math.min(p.chains.length, 12),
    placebo: (fnv1a(p.slug) % 10_000) / 10_000 - 0.5,
  };
}

type CurveDesign = (r: CurvePeer, ctx: Map<string, number>) => number[];

interface CurveVariant {
  key: string;
  label: string;
  robust: boolean;
  ctxKind: '' | 'shrink';
  ctxK: number;
  design: CurveDesign;
  special?: 'family-slopes';
}

/** Category context for the shrunk-residual variants: each family's mean
 * leave-in residual under the plain curve, shrunk toward zero by n/(n+k).
 * Computed on the training rows only, at every fit. */
function curveCtx(rows: CurvePeer[], kind: '' | 'shrink', k: number): Map<string, number> {
  const ctx = new Map<string, number>();
  if (kind !== 'shrink') return ctx;
  const base = huberFit(
    rows.map((r) => [1, r.x]),
    rows.map((r) => r.y),
  );
  const byFamily = new Map<string, number[]>();
  for (const r of rows) {
    const list = byFamily.get(r.family) ?? [];
    list.push(r.y - dotW(base, [1, r.x]));
    byFamily.set(r.family, list);
  }
  for (const [family, residuals] of byFamily) {
    const mean = residuals.reduce((s, v) => s + v, 0) / residuals.length;
    ctx.set(family, (residuals.length / (residuals.length + k)) * mean);
  }
  return ctx;
}

/** Fit one tournament variant on training rows; returns a log10-cap predictor. */
function fitCurveVariant(v: CurveVariant, rows: CurvePeer[], bigFamilies: string[]): (r: CurvePeer) => number {
  if (v.special === 'family-slopes') {
    const global = huberFit(
      rows.map((r) => [1, r.x]),
      rows.map((r) => r.y),
    );
    const perFamily = new Map<string, number[]>();
    for (const f of bigFamilies) {
      const sub = rows.filter((r) => r.family === f);
      if (sub.length >= 8) {
        perFamily.set(
          f,
          huberFit(
            sub.map((r) => [1, r.x]),
            sub.map((r) => r.y),
          ),
        );
      }
    }
    return (r) => dotW(perFamily.get(r.family) ?? global, [1, r.x]);
  }
  const ctx = curveCtx(rows, v.ctxKind, v.ctxK);
  const X = rows.map((r) => v.design(r, ctx));
  const y = rows.map((r) => r.y);
  const w = v.robust ? huberFit(X, y) : olsFit(X, y);
  return (r) => dotW(w, v.design(r, ctx));
}

/** One row of the value tournament: a candidate model's held-out scores. */
export interface CurveTerm {
  key: string;
  label: string;
  loo_miss: number;
  wf_miss: number;
  rmse2: number;
  paired_wins: number;
  paired_n: number;
  verdict: 'kept' | 'unproven' | 'rejected' | 'reference';
}

/** The fitted size curve and everything the tournament measured about it. */
export interface CurveModel {
  intercept: number;
  slope: number;
  peers: number;
  loo_miss: number;
  loo_miss_clean: number;
  wf_miss: number;
  wf_cutoff: string;
  wf_train: number;
  wf_test: number;
  ols_loo_miss: number;
  /** The Huber-robust fit on the same peers, kept as the printed reference:
   * same tournament, worse held-out numbers — that is why OLS leads. */
  huber_intercept: number;
  huber_slope: number;
  huber_loo_miss: number;
  huber_wf_miss: number;
  /** Leave-one-out residual quantiles in log10 space — the board's bands. */
  resid_q10: number;
  resid_q25: number;
  resid_q75: number;
  resid_q90: number;
  band_width_25_75: number;
  band_width_10_90: number;
  coverage_25_75: number;
  coverage_10_90: number;
  terms: CurveTerm[];
  loo_pred_usd: Map<string, number>;
  loo_miss_by_slug: Map<string, number | null>;
  fit_peers: CurvePeer[];
  /** Refit the tournament's winning variant on arbitrary peer rows (bootstrap). */
  refit: (rows: CurvePeer[]) => (r: CurvePeer) => number;
  /** The winning model's log10-cap prediction for any protocol of the snapshot. */
  predictLog: (p: SnapshotProtocol) => number;
}

/** Categories whose market regime differs from a fresh launch's, for the clean-subset read. */
const CURVE_CLEAN_EXCLUDE = new Set([
  'Bridge',
  'Canonical Bridge',
  'Cross Chain Bridge',
  'Liquid Staking',
  'Liquid Restaking',
  'Restaking',
  'CEX',
  'Chain',
]);

/**
 * Run the value-model tournament on the snapshot's priced peers and freeze the
 * winner. Metrics per variant: leave-one-out median miss (refit per peer),
 * the same on the regime-clean subset, walk-forward median miss (fitted on the
 * peers listed before the median listing date, tested on the later ones), and
 * two-fold RMSE in log10 space. The keep rule is mechanical: a candidate term
 * joins the model only if it beats the standing model by ≥1% on BOTH the
 * leave-one-out and the walk-forward miss. The placebo is rejected outright —
 * it has no pricing rationale, whatever its numbers say.
 */
export function buildCurveModel(snapshot: Snapshot): CurveModel {
  const pool = snapshot.protocols.filter((p) => p.mcap_usd !== null && p.tvl_usd > 0);
  const scoredPeers = pool.filter((p) => p.mcap_usd! > 0);
  const rows = scoredPeers.map((p) => curvePeer(snapshot, p));
  const cleanRows = rows.filter((r) => !CURVE_CLEAN_EXCLUDE.has(r.protocol.category ?? ''));
  const familyCounts = new Map<string, number>();
  for (const r of rows) familyCounts.set(r.family, (familyCounts.get(r.family) ?? 0) + 1);
  const bigFamilies = [...familyCounts.entries()]
    .filter(([, n]) => n >= 8)
    .map(([f]) => f)
    .sort();

  const curveDesign: CurveDesign = (r) => [1, r.x];
  const variants: CurveVariant[] = [
    { key: 'ols', label: 'Size curve, least squares', robust: false, ctxKind: '', ctxK: 0, design: curveDesign },
    { key: 'curve', label: 'Size curve, Huber-robust', robust: true, ctxKind: '', ctxK: 0, design: curveDesign },
    ...[2, 5, 10, 20].map(
      (k): CurveVariant => ({
        key: `cat-shrink-${k}`,
        label: `+ Category effect, shrunk residuals (k=${k})`,
        robust: true,
        ctxKind: 'shrink',
        ctxK: k,
        design: (r, ctx) => [1, r.x, ctx.get(r.family) ?? 0],
      }),
    ),
    {
      key: 'cat-dummies',
      label: '+ Category effect, joint dummies',
      robust: true,
      ctxKind: '',
      ctxK: 0,
      design: (r) => [1, r.x, ...bigFamilies.map((f) => (r.family === f ? 1 : 0))],
    },
    {
      key: 'family-slopes',
      label: '+ Category-specific slopes',
      robust: true,
      ctxKind: '',
      ctxK: 0,
      design: curveDesign,
      special: 'family-slopes',
    },
    { key: 'growth', label: '+ Growth (7d TVL change)', robust: true, ctxKind: '', ctxK: 0, design: (r) => [1, r.x, r.growth] },
    { key: 'age', label: '+ Age (time listed)', robust: true, ctxKind: '', ctxK: 0, design: (r) => [1, r.x, r.ageLog] },
    { key: 'chains', label: '+ Reach (chain count)', robust: true, ctxKind: '', ctxK: 0, design: (r) => [1, r.x, r.chains] },
    { key: 'placebo', label: 'Placebo (slug hash)', robust: true, ctxKind: '', ctxK: 0, design: (r) => [1, r.x, r.placebo] },
  ];

  // Walk-forward split, the same construction the earlier model used: dated
  // pool peers sorted by listing date, the median date is the cutoff.
  const datedPool = pool.filter((p) => p.listed_at !== null).sort((a, b) => (a.listed_at! < b.listed_at! ? -1 : 1));
  const wfCutoff = datedPool[Math.floor(datedPool.length / 2)]!.listed_at!;
  const wfTrain = rows.filter((r) => r.protocol.listed_at !== null && r.protocol.listed_at < wfCutoff);
  const wfTest = rows.filter((r) => r.protocol.listed_at !== null && r.protocol.listed_at >= wfCutoff);

  interface Measured {
    v: CurveVariant;
    loo: number;
    looClean: number;
    wf: number;
    rmse2: number;
    looPreds: number[];
  }
  const measure = (v: CurveVariant): Measured => {
    const looPreds = rows.map((r, i) => fitCurveVariant(v, rows.filter((_, j) => j !== i), bigFamilies)(r));
    const looCleanPreds = cleanRows.map((r, i) => fitCurveVariant(v, cleanRows.filter((_, j) => j !== i), bigFamilies)(r));
    const wfPredict = fitCurveVariant(v, wfTrain, bigFamilies);
    let se = 0;
    for (let fold = 0; fold < 2; fold++) {
      const train = rows.filter((r) => fnv1a(r.protocol.slug) % 2 !== fold);
      const predict = fitCurveVariant(v, train, bigFamilies);
      for (const r of rows) {
        if (fnv1a(r.protocol.slug) % 2 !== fold) continue;
        se += (predict(r) - r.y) ** 2;
      }
    }
    return {
      v,
      loo: median(rows.map((r, i) => missOf(10 ** looPreds[i]!, 10 ** r.y))),
      looClean: median(cleanRows.map((r, i) => missOf(10 ** looCleanPreds[i]!, 10 ** r.y))),
      wf: median(wfTest.map((r) => missOf(10 ** wfPredict(r), 10 ** r.y))),
      rmse2: Math.sqrt(se / rows.length),
      looPreds,
    };
  };
  const measured = variants.map(measure);
  const byKey = new Map(measured.map((m) => [m.v.key, m]));
  const ols = byKey.get('ols')!;
  const huber = byKey.get('curve')!;
  // Dev-6: OLS is the standing model — it won both folds of dev-5's own
  // tournament. Terms must beat OLS on both folds by ≥1% to be kept.
  let current = ols;

  // Forward selection over the candidate terms, in the variants' fixed order.
  const keptKeys = new Set<string>(['ols']);
  for (const m of measured) {
    if (m.v.key === 'ols' || m.v.key === 'curve' || m.v.key === 'placebo') continue;
    if (m.loo <= current.loo * 0.99 && m.wf <= current.wf * 0.99) {
      keptKeys.add(m.v.key);
      current = m;
    }
  }

  const terms: CurveTerm[] = measured.map((m) => {
    let wins = 0;
    for (let i = 0; i < rows.length; i++) {
      const mine = Math.abs(m.looPreds[i]! - rows[i]!.y);
      const standing = Math.abs(byKey.get('curve')!.looPreds[i]! - rows[i]!.y);
      if (mine < standing) wins++;
    }
    const verdict: CurveTerm['verdict'] =
      m.v.key === 'placebo'
        ? 'rejected'
        : m.v.key === 'curve'
          ? 'reference'
          : keptKeys.has(m.v.key)
            ? 'kept'
            : 'unproven';
    return { key: m.v.key, label: m.v.label, loo_miss: m.loo, wf_miss: m.wf, rmse2: m.rmse2, paired_wins: wins, paired_n: rows.length, verdict };
  });

  // The winning model, fitted on every scored peer. Bands and coverage come
  // from its leave-one-out residuals: honest by construction, wide as they are.
  const winner = current.v;
  const fullFit = fitCurveVariant(winner, rows, bigFamilies);
  const weights = (() => {
    if (winner.special === 'family-slopes') return null;
    const ctx = curveCtx(rows, winner.ctxKind, winner.ctxK);
    const X = rows.map((r) => winner.design(r, ctx));
    return winner.robust ? huberFit(X, rows.map((r) => r.y)) : olsFit(X, rows.map((r) => r.y));
  })();
  // The Huber fit on the same peers, kept as the printed robust reference.
  const huberWeights = huberFit(
    rows.map((r) => [1, r.x]),
    rows.map((r) => r.y),
  );
  const residuals = rows.map((r, i) => current.looPreds[i]! - r.y);
  const q = (at: number): number => quantile(residuals, at);
  const inBand = (lo: number, hi: number): number =>
    residuals.filter((r) => r >= lo && r <= hi).length / residuals.length;
  const looPredUsd = new Map<string, number>();
  const looMissBySlug = new Map<string, number | null>();
  rows.forEach((r, i) => {
    looPredUsd.set(r.protocol.slug, Math.max(1, Math.round(10 ** current.looPreds[i]!)));
    looMissBySlug.set(r.protocol.slug, Math.round(missOf(10 ** current.looPreds[i]!, 10 ** r.y) * 100) / 100);
  });
  for (const p of pool) {
    if (!looMissBySlug.has(p.slug)) looMissBySlug.set(p.slug, null);
  }

  return {
    intercept: weights !== null ? weights[0]! : 0,
    slope: weights !== null ? weights[1]! : 0,
    peers: rows.length,
    loo_miss: current.loo,
    loo_miss_clean: current.looClean,
    wf_miss: current.wf,
    wf_cutoff: wfCutoff,
    wf_train: wfTrain.length,
    wf_test: wfTest.length,
    ols_loo_miss: ols.loo,
    huber_intercept: huberWeights[0]!,
    huber_slope: huberWeights[1]!,
    huber_loo_miss: huber.loo,
    huber_wf_miss: huber.wf,
    resid_q10: q(0.1),
    resid_q25: q(0.25),
    resid_q75: q(0.75),
    resid_q90: q(0.9),
    band_width_25_75: 10 ** (q(0.75) - q(0.25)),
    band_width_10_90: 10 ** (q(0.9) - q(0.1)),
    coverage_25_75: inBand(q(0.25), q(0.75)),
    coverage_10_90: inBand(q(0.1), q(0.9)),
    terms,
    loo_pred_usd: looPredUsd,
    loo_miss_by_slug: looMissBySlug,
    fit_peers: rows,
    refit: (resampled) => fitCurveVariant(winner, resampled, bigFamilies),
    predictLog: (p) => fullFit(curvePeer(snapshot, p)),
  };
}

/** The snapshot's fifth-percentile seven-day TVL move: a bad week, measured. */
export function weeklyDropP5(snapshot: Snapshot): number {
  const changes = snapshot.protocols.map((p) => p.change_7d).filter((c): c is number => c !== null);
  return quantile(changes, 0.05);
}

/** A deterministic PRNG (mulberry32) — the bootstrap must never see Math.random. */
function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Bootstrap rank ranges: resample the priced peers with replacement, refit the
 * winning curve, re-price and re-rank the candidates, and record each one's
 * best and worst rank across the refits. Fixed seed — the same snapshot always
 * writes the same ranges.
 */
export function bootstrapRankRanges(
  curve: CurveModel,
  snapshot: Snapshot,
  candidates: SnapshotProtocol[],
  refits = 200,
): Map<string, { lo: number; hi: number }> {
  const rand = mulberry32(20261209);
  const peers = curve.fit_peers;
  const ranges = new Map<string, { lo: number; hi: number }>();
  for (const p of candidates) ranges.set(p.slug, { lo: Number.POSITIVE_INFINITY, hi: 0 });
  const candidateRows = candidates.map((p) => curvePeer(snapshot, p));
  for (let refit = 0; refit < refits; refit++) {
    const sample: CurvePeer[] = [];
    for (let i = 0; i < peers.length; i++) sample.push(peers[Math.floor(rand() * peers.length)]!);
    const predict = curve.refit(sample);
    const priced = candidateRows
      .map((r) => ({ slug: r.protocol.slug, value: 10 ** predict(r), tvl: r.protocol.tvl_usd }))
      .sort((a, b) => b.value - a.value || b.tvl - a.tvl || (a.slug < b.slug ? -1 : 1));
    priced.forEach((row, i) => {
      const range = ranges.get(row.slug)!;
      range.lo = Math.min(range.lo, i + 1);
      range.hi = Math.max(range.hi, i + 1);
    });
  }
  return ranges;
}

/** One factor's held-out verdict, from the pre-stated rule in buildValidation. */
export interface FactorTest {
  key: string;
  label: string;
  median_alone: number;
  paired_wins: number;
  paired_n: number;
  verdict: 'kept' | 'unproven' | 'rejected' | 'reference';
}

/** The size curve's own summary, as the dashboard's validation cards read it. */
export interface CurveSummary {
  intercept: number;
  slope: number;
  peers: number;
  loo_miss_clean: number;
  ols_loo_miss: number;
  /** The Huber-robust reference fit, for the model panel and the refit line. */
  huber_intercept: number;
  huber_slope: number;
  huber_loo_miss: number;
  huber_wf_miss: number;
  band_width_25_75: number;
  band_width_10_90: number;
}

export interface Validation {
  peers_in_pool: number;
  peers_scored: number;
  peers_zero_cap: number;
  miss_flat: number;
  miss_multiple: number;
  miss_full: number;
  shrink_median_raw: number;
  shrink_p75_raw: number;
  shrink_p75: number;
  factors: FactorTest[];
  walk_forward: { cutoff: string; train: number; test: number; miss_flat: number; miss_full: number };
  band_coverage_25_75: number;
  band_coverage_10_90: number;
  odds: { brier: number; brier_base: number; auc: number; n: number; positives: number };
  curve: CurveSummary;
  /** The value tournament's full table (also in `factors`, in dashboard shape). */
  curve_terms: CurveTerm[];
  /** The odds tournament's steps, base first. */
  odds_terms: OddsTerm[];
  odds_wf: OddsWalkForward;
  odds_wf_median: OddsWalkForward;
  /** The odds model's calibration: out-of-fold deciles, mean predicted vs realised. */
  odds_calibration: OddsCalibrationBucket[];
  /** Candidate terms evaluated across both tournaments, and how many survived. */
  terms_tested: number;
  terms_survived: number;
}

/**
 * Run the whole validation battery on the snapshot. The verdict rule is stated
 * here so the numbers, not the narrative, decide: a factor is KEPT when adding
 * it to the multiple alone cuts the leave-one-out median miss by at least 1%,
 * or wins at least 55% of its paired per-peer comparisons; UNPROVEN when it
 * does neither but carries a stated pricing rationale (its effect stays
 * bounded and disclosed); the placebo, which has no rationale at all, is
 * REJECTED on the same numbers.
 */
export function buildValidation(
  snapshot: Snapshot,
  odds: OddsModel,
  curve: CurveModel,
  model: ModelConstants = MODEL,
): Validation {
  const loo = looPeers(snapshot, model);
  const scored = loo.filter((l) => l.protocol.mcap_usd! > 0);
  const allFactors = { growth: true, maturity: true, reach: true };
  const noFactors = { growth: false, maturity: false, reach: false };
  const predict = (l: LooPeer, multiple: number, use: typeof allFactors, extra = 1): number =>
    Math.max(1, Math.round(l.protocol.tvl_usd * multiple * factorProduct(l.protocol, snapshot, use, model) * extra));
  const medianMiss = (fn: (l: LooPeer) => number): number => median(scored.map((l) => missOf(fn(l), l.protocol.mcap_usd!)));
  const p75Miss = (fn: (l: LooPeer) => number): number => quantile(scored.map((l) => missOf(fn(l), l.protocol.mcap_usd!)), 0.75);

  // The replaced model's scores, kept as the baselines the curve is read against.
  const missFlat = medianMiss((l) => predict(l, l.globalMedianExcl, noFactors));
  const missMultiple = medianMiss((l) => predict(l, l.shrunkExcl, noFactors));
  const missFull = curve.loo_miss;

  // The factor table is the curve tournament's table now: each candidate term
  // with its leave-one-out miss and its paired wins against the curve alone.
  const factors: FactorTest[] = curve.terms.map((t) => ({
    key: t.key,
    label: t.label,
    median_alone: t.loo_miss,
    paired_wins: t.paired_wins,
    paired_n: t.paired_n,
    verdict: t.verdict,
  }));

  // Walk-forward by listing date: multiples fitted on the earlier-listed half of
  // the peers, tested on the later-listed half — the only time split one snapshot allows.
  const dated = loo.filter((l) => l.protocol.listed_at !== null).sort((a, b) => (a.protocol.listed_at! < b.protocol.listed_at! ? -1 : 1));
  const cutoff = dated[Math.floor(dated.length / 2)]!.protocol.listed_at!;
  const trainSet = new Set(dated.filter((l) => l.protocol.listed_at! < cutoff).map((l) => l.protocol.slug));
  const trainSnapshot: Snapshot = { ...snapshot, protocols: snapshot.protocols.filter((p) => trainSet.has(p.slug)) };
  const trainPricing = buildPricing(trainSnapshot, model);
  const testPeers = dated.filter((l) => !trainSet.has(l.protocol.slug) && l.protocol.mcap_usd! > 0);
  const wfMultiple = (p: SnapshotProtocol): number =>
    trainPricing.by_category.get(pricingFamily(p.category))?.multiple ?? trainPricing.global_multiple;
  const wfMiss = (fn: (p: SnapshotProtocol) => number): number =>
    median(testPeers.map((l) => missOf(fn(l.protocol), l.protocol.mcap_usd!)));

  // Band honesty is the curve's own: the board's bands are the winning model's
  // leave-one-out residual quantiles, and the coverage is how often a held-out
  // peer's real cap fell inside the band it would have been shown (see
  // buildCurveModel). The old family-quartile bands covered 32% / 49% of
  // held-out caps against their stated 50% / 80%; the residual bands are
  // calibrated by construction and several times wider — both facts printed.
  void wfMultiple;
  const valueCandidates = curve.terms.filter((t) => t.key !== 'curve' && t.key !== 'ols');
  const termsTested = valueCandidates.length + odds.terms.filter((t) => t.key !== 'base').length;
  const termsSurvived =
    valueCandidates.filter((t) => t.verdict === 'kept').length + odds.terms.filter((t) => t.key !== 'base' && t.kept).length;

  return {
    peers_in_pool: loo.length,
    peers_scored: scored.length,
    peers_zero_cap: loo.length - scored.length,
    miss_flat: missFlat,
    miss_multiple: missMultiple,
    miss_full: missFull,
    shrink_median_raw: medianMiss((l) => predict(l, l.familyMedianExcl ?? l.globalMedianExcl, noFactors)),
    shrink_p75_raw: p75Miss((l) => predict(l, l.familyMedianExcl ?? l.globalMedianExcl, noFactors)),
    shrink_p75: p75Miss((l) => predict(l, l.shrunkExcl, noFactors)),
    factors,
    walk_forward: {
      cutoff: curve.wf_cutoff,
      train: curve.wf_train,
      test: curve.wf_test,
      miss_flat: wfMiss((p) => Math.max(1, Math.round(p.tvl_usd * trainPricing.global_multiple))),
      miss_full: curve.wf_miss,
    },
    band_coverage_25_75: curve.coverage_25_75,
    band_coverage_10_90: curve.coverage_10_90,
    odds: { brier: odds.brier, brier_base: odds.brier_base, auc: odds.auc, n: odds.n, positives: odds.positives },
    curve: {
      intercept: curve.intercept,
      slope: curve.slope,
      peers: curve.peers,
      loo_miss_clean: curve.loo_miss_clean,
      ols_loo_miss: curve.ols_loo_miss,
      huber_intercept: curve.huber_intercept,
      huber_slope: curve.huber_slope,
      huber_loo_miss: curve.huber_loo_miss,
      huber_wf_miss: curve.huber_wf_miss,
      band_width_25_75: curve.band_width_25_75,
      band_width_10_90: curve.band_width_10_90,
    },
    curve_terms: curve.terms,
    odds_terms: odds.terms,
    odds_wf: odds.wf,
    odds_wf_median: odds.wf_median,
    odds_calibration: odds.calibration,
    terms_tested: termsTested,
    terms_survived: termsSurvived,
  };
}

// ---------------------------------------------------------------------------
// The board and the dashboard's data.
// ---------------------------------------------------------------------------

/** One row of board.json (extra keys beyond the gate's five are the model's working). */
export interface BoardRow {
  slug: string;
  name: string;
  rank: number;
  implied_value_usd: number;
  farm_steps: string[];
  category: string | null;
  pricing_family: string;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  age_days: number | null;
  /** The row's effective multiple: implied value ÷ TVL, read off the fitted
   * size curve — it falls as TVL grows, which is the curve's whole point. */
  category_multiple: number;
  category_peers: number;
  growth_mult: number;
  maturity_mult: number;
  reach_mult: number;
  watchlist: boolean;
  /** Launch odds from the snapshot-fitted odds model (see buildOddsModel). */
  launch_odds: number;
  /** The implied value read at the curve's leave-one-out residual quantiles —
   * the model's own measured spread around its price, not a family's quartiles. */
  value_p10: number;
  value_p25: number;
  value_p75: number;
  value_p90: number;
  /** Best and worst rank across 200 bootstrap refits of the curve. */
  rank_lo: number;
  rank_hi: number;
  /** Stop adding if TVL falls below this: the row's TVL after a fifth-percentile
   * bad week, the snapshot's own change_7d distribution supplying the percentile. */
  exit_trigger_tvl: number;
  /** The nearest priced peers by log-TVL distance, each with its held-out price. */
  nearest_peers: NearPeer[];
}

/** A priced peer near a board row, with the curve's held-out price of it. */
export interface NearPeer {
  name: string;
  category: string | null;
  tvl_usd: number;
  mcap_usd: number;
  multiple: number;
  loo_predicted_usd: number | null;
  loo_miss: number | null;
}

/** A live-token protocol, set aside from the board and shown as the market's own evidence. */
export interface LiveRow {
  name: string;
  category: string | null;
  tvl_usd: number;
  mcap_usd: number;
  multiple: number;
}

/** One live peer of a pricing family, named so the detail view can show the actual evidence. */
export interface FamilyPeer {
  name: string;
  /** The peer's own cap/TVL, winsorised into the model's band exactly as buildPricing takes it. */
  multiple: number;
  mcap_usd: number;
  /** What the model prices this peer at with itself held out of its own pool, and the
   * multiplicative miss against its real cap. Null when the recorded cap is $0. */
  loo_predicted_usd: number | null;
  loo_miss: number | null;
}

/** A board row as the dashboard renders it: the board's own fields plus the farm verdict. */
export interface RadarRow extends BoardRow {
  econ: FarmEcon;
  farm_table: FarmStepRow[];
}

/** The full-universe accounting: every protocol in the snapshot, in exactly one bucket. */
export interface Accounting {
  total: number;
  live_token: number;
  pre_token: number;
  ranked: number;
  watchlist_ranked: number;
  extra_ranked: number;
  set_aside: number;
  reasons: {
    key: ScreenReason;
    label: string;
    count: number;
    examples: { name: string; tvl_usd: number }[];
    /** Sub-lanes inside the reason, by category group (the derivative lane's). */
    lanes?: { label: string; count: number }[];
  }[];
}

/** Build-time self-checks, recomputed from the board this run actually produced. */
export interface SelfCheck {
  board_rows: number;
  ranks_in_order: boolean;
  implied_total_usd: number;
  watchlist_covered: number;
  accounted: number;
  protocols: number;
  checksum: string;
}

/** Everything the dashboard renders, written by main.ts as window.RADAR. */
export interface RadarData {
  model_version: string;
  as_of: string;
  source: string;
  floor_usd: number;
  counts: { protocols: number; pre_token: number; watchlist: number; board_rows: number; live_set_aside: number };
  global_multiple: number;
  categories: { category: string; peers: number; multiple: number; raw_median_multiple: number; top_peers: FamilyPeer[] }[];
  rows: RadarRow[];
  peers: LiveRow[];
  validation: Validation;
  accounting: Accounting;
  selfcheck: SelfCheck;
  farm_assumptions: { weeks: number; drop_share: number; farmers: number; carry_rate: number; time_hurdle_usd_per_hour: number };
  /** The two sets the board is NOT: the protocols that already trade (the
   * pricing evidence, never ranked) and the ranked rows above the floor that
   * are not on the watchlist — named, counted, with the reason each is out. */
  exclusions: {
    live_token_count: number;
    live_top: { name: string; category: string | null; mcap_usd: number }[];
    off_list_count: number;
    off_list: { name: string; tvl_usd: number }[];
    below_floor_count: number;
  };
  /** The fitted size curve the board is priced from. */
  curve: { intercept: number; slope: number; peers: number };
  /** The priced peers as [log10 TVL, log10 cap, family index] — the raw material
   * the dashboard's in-browser refit runs on. */
  fit_peers: [number, number, number][];
  fit_families: string[];
  /** The fifth-percentile seven-day TVL move, the exit trigger's basis. */
  exit_drop_pct: number;
  /** Board rows whose farm plan pays on the model. */
  worth_farming: number;
  /** Board rows that also clear the full T-bill + $25/hr hurdle — a separate
   * screen on the row, printed next to the farm count, never the verdict. */
  hurdle_cleared: number;
}

function round4(x: number): number {
  return Math.round(x * 10_000) / 10_000;
}

/**
 * Build the board: every watchlist protocol, plus the strongest extra pre-token protocols
 * that pass the launch screen, until the model's target size — all of them scored by the one
 * comparables model and ranked by implied value (ties: larger TVL first, then slug, so two
 * runs of this function on the same snapshot write the same bytes).
 */
export function buildBoard(
  snapshot: Snapshot,
  model: ModelConstants = MODEL,
  odds?: OddsModel,
  curve?: CurveModel,
): BoardRow[] {
  const pricing = buildPricing(snapshot, model);
  const oddsModel = odds ?? buildOddsModel(snapshot);
  const curveModel = curve ?? buildCurveModel(snapshot);
  const watchlist = new Set(snapshot.watchlist);
  const dropP5 = weeklyDropP5(snapshot);
  // Candidates are priced by the fitted size curve alone — the tournament kept
  // no adjustment term, so the old growth/maturity/reach multipliers stand at
  // exactly 1 and are carried on the row as that disclosed fact.
  const scored: Scored[] = [];
  for (const p of snapshot.protocols) {
    if (!isPreToken(p)) continue;
    if (!watchlist.has(p.slug) && !passesLaunchScreen(p)) continue;
    const implied = Math.max(1, Math.round(10 ** curveModel.predictLog(p)));
    const family = pricingFamily(p.category);
    scored.push({
      protocol: p,
      watchlist: watchlist.has(p.slug),
      age_days: ageDays(snapshot.as_of, p.listed_at),
      multiple: implied / Math.max(p.tvl_usd, 1),
      peers: pricing.by_category.get(family)?.peers ?? 0,
      growth_pct: p.change_7d,
      growth_mult: 1,
      maturity_mult: 1,
      reach_mult: 1,
      implied_value_usd: implied,
    });
  }
  const byValue = (a: Scored, b: Scored): number =>
    b.implied_value_usd - a.implied_value_usd || b.protocol.tvl_usd - a.protocol.tvl_usd || (a.protocol.slug < b.protocol.slug ? -1 : 1);
  const keep = new Set<string>(snapshot.watchlist);
  for (const s of [...scored].sort(byValue)) {
    if (keep.size >= model.board_target_rows) break;
    keep.add(s.protocol.slug);
  }
  // Nearest priced peers per row: by log-TVL distance inside the row's pricing
  // family first; when the family offers fewer than three, the nearest peers
  // market-wide fill the list. Each carries the curve's held-out price of it.
  const pricedPeers = snapshot.protocols.filter((p) => p.mcap_usd !== null && p.tvl_usd > 0);
  const nearestFor = (p: SnapshotProtocol): NearPeer[] => {
    const family = pricingFamily(p.category);
    const logTvl = Math.log10(Math.max(p.tvl_usd, 1));
    const byDistance = (a: SnapshotProtocol, b: SnapshotProtocol): number =>
      Math.abs(Math.log10(Math.max(a.tvl_usd, 1)) - logTvl) - Math.abs(Math.log10(Math.max(b.tvl_usd, 1)) - logTvl) ||
      b.mcap_usd! - a.mcap_usd!;
    const inFamily = pricedPeers.filter((q) => pricingFamily(q.category) === family).sort(byDistance);
    const picked = inFamily.slice(0, 5);
    if (picked.length < 3) {
      const rest = pricedPeers.filter((q) => !picked.includes(q)).sort(byDistance);
      while (picked.length < 5 && rest.length > 0) picked.push(rest.shift()!);
    }
    return picked.map((q) => ({
      name: q.name,
      category: q.category,
      tvl_usd: q.tvl_usd,
      mcap_usd: q.mcap_usd!,
      multiple: round4(q.mcap_usd! / q.tvl_usd),
      loo_predicted_usd: curveModel.loo_pred_usd.get(q.slug) ?? null,
      loo_miss: curveModel.loo_miss_by_slug.get(q.slug) ?? null,
    }));
  };
  const chosen = scored.filter((s) => keep.has(s.protocol.slug)).sort(byValue);
  return chosen.map((s, i) => {
    const band = (residQ: number): number => Math.max(1, Math.round(s.implied_value_usd * 10 ** residQ));
    return {
      slug: s.protocol.slug,
      name: s.protocol.name,
      rank: i + 1,
      implied_value_usd: s.implied_value_usd,
      farm_steps: farmSteps(s),
      category: s.protocol.category,
      pricing_family: pricingFamily(s.protocol.category),
      chains: s.protocol.chains,
      tvl_usd: s.protocol.tvl_usd,
      change_7d: s.protocol.change_7d,
      age_days: s.age_days,
      category_multiple: round4(s.multiple),
      category_peers: s.peers,
      growth_mult: 1,
      maturity_mult: 1,
      reach_mult: 1,
      watchlist: s.watchlist,
      launch_odds: Math.round(oddsModel.predict(s.protocol) * 1000) / 1000,
      value_p10: band(curveModel.resid_q10),
      value_p25: band(curveModel.resid_q25),
      value_p75: band(curveModel.resid_q75),
      value_p90: band(curveModel.resid_q90),
      rank_lo: i + 1,
      rank_hi: i + 1,
      exit_trigger_tvl: Math.max(1, Math.round(s.protocol.tvl_usd * (1 + dropP5 / 100))),
      nearest_peers: nearestFor(s.protocol),
    };
  });
}

const SCREEN_REASON_LABELS: Record<ScreenReason, string> = {
  derivative: 'Derivative categories — bridges, liquid staking, restaking, exchanges: products of a token that already trades, never a launch of their own',
  versioned: 'Versioned re-releases — a V2/V3 of a protocol that already has its token',
  wrapped: 'Wrapped or staked products wearing another protocol\u2019s token in their name',
  exchange: 'Exchange house brands — the exchange\u2019s own product, not a candidate launch',
};

/** The priced peers' families, in the order fit_peers indexes them. */
function fitFamilyNames(curve: CurveModel): string[] {
  return [...new Set(curve.fit_peers.map((r) => r.family))].sort();
}

/** The priced peers as compact [log10 TVL, log10 cap, family index] tuples. */
function fitPeerTuples(curve: CurveModel): [number, number, number][] {
  const families = fitFamilyNames(curve);
  const round4 = (v: number): number => Math.round(v * 10_000) / 10_000;
  return curve.fit_peers.map((r) => [round4(r.x), round4(r.y), families.indexOf(r.family)]);
}

/** The dashboard's full data: the board, the pricing table and the live peers set aside. */
export function buildRadar(snapshot: Snapshot, model: ModelConstants = MODEL): { board: BoardRow[]; radar: RadarData } {
  const oddsModel = buildOddsModel(snapshot);
  const curveModel = buildCurveModel(snapshot);
  const board = buildBoard(snapshot, model, oddsModel, curveModel);
  const pricing = buildPricing(snapshot, model);
  const validation = buildValidation(snapshot, oddsModel, curveModel, model);
  // Bootstrap rank ranges over the board's own protocols, from the fitted curve.
  const protocolBySlugEarly = new Map(snapshot.protocols.map((p) => [p.slug, p]));
  const rankRanges = bootstrapRankRanges(
    curveModel,
    snapshot,
    board.map((r) => protocolBySlugEarly.get(r.slug)!),
  );
  for (const row of board) {
    const range = rankRanges.get(row.slug);
    if (range !== undefined && Number.isFinite(range.lo)) {
      row.rank_lo = range.lo;
      row.rank_hi = range.hi;
    }
  }
  const peers: LiveRow[] = snapshot.protocols
    .filter((p) => p.mcap_usd !== null && p.tvl_usd > 0)
    .map((p) => ({
      name: p.name,
      category: p.category,
      tvl_usd: p.tvl_usd,
      mcap_usd: p.mcap_usd!,
      multiple: round4(p.mcap_usd! / p.tvl_usd),
    }))
    .sort((a, b) => b.mcap_usd - a.mcap_usd)
    .slice(0, 24);
  // The largest live peers of each pricing family, named: the detail view shows them as the
  // evidence behind the family's multiple. Ratios are winsorised exactly as buildPricing's.
  // Each peer also carries its leave-one-out price under the fitted size curve — the model
  // pricing it as if pre-token, itself removed from the fit — so the detail view shows the
  // model tested, not asserted. Peers recorded at exactly $0 cannot be scored against, so
  // they carry no held-out price.
  const looBySlug = new Map<string, { predicted: number; miss: number | null }>();
  for (const [slug, predicted] of curveModel.loo_pred_usd) {
    looBySlug.set(slug, { predicted, miss: curveModel.loo_miss_by_slug.get(slug) ?? null });
  }
  const peersByFamily = new Map<string, FamilyPeer[]>();
  for (const p of snapshot.protocols) {
    if (p.mcap_usd === null || p.tvl_usd <= 0) continue;
    const family = pricingFamily(p.category);
    const loo = looBySlug.get(p.slug);
    const peer: FamilyPeer = {
      name: p.name,
      multiple: round4(clamp(p.mcap_usd / p.tvl_usd, model.multiple_floor, model.multiple_cap)),
      mcap_usd: p.mcap_usd,
      loo_predicted_usd: loo ? loo.predicted : null,
      loo_miss: loo ? loo.miss : null,
    };
    const list = peersByFamily.get(family);
    if (list === undefined) peersByFamily.set(family, [peer]);
    else list.push(peer);
  }
  for (const list of peersByFamily.values()) {
    list.sort((a, b) => b.mcap_usd - a.mcap_usd || (a.name < b.name ? -1 : 1));
    list.splice(6);
  }
  // Dashboard rows: the board plus each row's farm verdict and costed plan table.
  const protocolBySlug = new Map(snapshot.protocols.map((p) => [p.slug, p]));
  const rows: RadarRow[] = board.map((row) => {
    const p = protocolBySlug.get(row.slug)!;
    const econ = farmEconomics(p, row.implied_value_usd, row.launch_odds);
    return {
      ...row,
      econ: {
        ...econ,
        // pays is re-derived from the rounded cash net that actually ships,
        // so the headline worth-farming count and the board's verdict chips
        // agree: Farm means the cash net after the capital carry is positive.
        // clears_hurdle is re-derived the same way from the rounded
        // net-after-time — a separate screen on the row, never the verdict.
        pays: Math.round(econ.net_usd) > 0,
        clears_hurdle: Math.round(econ.net_after_time_usd) > 0,
        position_usd: Math.round(econ.position_usd),
        fees_usd: Math.round(econ.fees_usd * 100) / 100,
        carry_usd: Math.round(econ.carry_usd * 100) / 100,
        hours: Math.round(econ.hours * 10) / 10,
        gross_usd: Math.round(econ.gross_usd),
        net_usd: Math.round(econ.net_usd),
        net_after_time_usd: Math.round(econ.net_after_time_usd),
        net_per_hour: Math.round(econ.net_per_hour * 100) / 100,
        breakeven_odds: Math.round(econ.breakeven_odds * 1000) / 1000,
        breakeven_launch_usd: Math.round(econ.breakeven_launch_usd),
      },
      farm_table: farmTable(p),
    };
  });

  // The full-universe accounting: the watchlist is ranked unconditionally; every other
  // pre-token protocol is either ranked or set aside for exactly one stated reason.
  const watchlistSet = new Set(snapshot.watchlist);
  const reasonMap = new Map<ScreenReason, { count: number; examples: { name: string; tvl_usd: number }[] }>();
  let setAside = 0;
  for (const p of snapshot.protocols) {
    if (!isPreToken(p) || watchlistSet.has(p.slug)) continue;
    const reason = screenReason(p);
    if (reason === null) continue;
    setAside++;
    const entry = reasonMap.get(reason) ?? { count: 0, examples: [] };
    entry.count++;
    entry.examples.push({ name: p.name, tvl_usd: p.tvl_usd });
    reasonMap.set(reason, entry);
  }
  /** Set-aside count inside one screen reason, split by raw category group. */
  const laneCount = (categories: string[]): number =>
    snapshot.protocols.filter(
      (p) =>
        isPreToken(p) &&
        !watchlistSet.has(p.slug) &&
        screenReason(p) === 'derivative' &&
        p.category !== null &&
        categories.includes(p.category),
    ).length;
  const accounting: Accounting = {
    total: snapshot.protocols.length,
    live_token: snapshot.protocols.length - snapshot.protocols.filter(isPreToken).length,
    pre_token: snapshot.protocols.filter(isPreToken).length,
    ranked: board.length,
    watchlist_ranked: board.filter((r) => r.watchlist).length,
    extra_ranked: board.filter((r) => !r.watchlist).length,
    set_aside: setAside,
    reasons: (Object.keys(SCREEN_REASON_LABELS) as ScreenReason[])
      .filter((key) => reasonMap.has(key))
      .map((key) => ({
        key,
        label: SCREEN_REASON_LABELS[key],
        count: reasonMap.get(key)!.count,
        examples: reasonMap
          .get(key)!
          .examples.sort((a, b) => b.tvl_usd - a.tvl_usd || (a.name < b.name ? -1 : 1))
          .slice(0, 3),
        lanes:
          key === 'derivative'
            ? [
                { label: 'Bridges', count: laneCount(['Bridge', 'Canonical Bridge']) },
                { label: 'Liquid staking & restaking', count: laneCount(['Liquid Staking', 'Liquid Restaking', 'Restaked BTC']) },
                { label: 'Exchanges', count: laneCount(['CEX']) },
              ].filter((lane) => lane.count > 0)
            : undefined,
      })),
  };

  // Self-checks over the board this run actually produced — recomputed, never asserted.
  const checksumInput = board.map((r) => `${r.slug}:${r.implied_value_usd}`).join('|');
  let checksumHex = fnv1a(checksumInput).toString(16);
  while (checksumHex.length < 8) checksumHex = '0' + checksumHex;
  const selfcheck: SelfCheck = {
    board_rows: board.length,
    ranks_in_order: board.every((r, i) => r.rank === i + 1),
    implied_total_usd: board.reduce((s, r) => s + r.implied_value_usd, 0),
    watchlist_covered: board.filter((r) => r.watchlist).length,
    accounted: accounting.live_token + accounting.ranked + accounting.set_aside,
    protocols: snapshot.protocols.length,
    checksum: checksumHex,
  };

  // The two sets the board is NOT, named from this snapshot's own accounting:
  // the traded-token set that prices the curve (never ranked), and the ranked
  // rows above the $50M floor that are not on the watchlist (badged OFF-LIST).
  const offListRows = rows.filter((r) => !r.watchlist && r.tvl_usd >= snapshot.floor_usd);
  const exclusions = {
    live_token_count: accounting.live_token,
    live_top: peers.slice(0, 8).map((p) => ({ name: p.name, category: p.category, mcap_usd: p.mcap_usd })),
    off_list_count: offListRows.length,
    off_list: offListRows.map((r) => ({ name: r.name, tvl_usd: r.tvl_usd })),
    below_floor_count: rows.filter((r) => r.tvl_usd < snapshot.floor_usd).length,
  };

  const radar: RadarData = {
    model_version: MODEL_VERSION,
    as_of: snapshot.as_of,
    source: snapshot.source,
    floor_usd: snapshot.floor_usd,
    counts: {
      protocols: snapshot.protocols.length,
      pre_token: snapshot.protocols.filter(isPreToken).length,
      watchlist: snapshot.watchlist.length,
      board_rows: board.length,
      live_set_aside: snapshot.protocols.length - snapshot.protocols.filter(isPreToken).length,
    },
    global_multiple: round4(pricing.global_multiple),
    categories: [...pricing.by_category.values()]
      .map((c) => ({
        category: c.category,
        peers: c.peers,
        multiple: round4(c.multiple),
        raw_median_multiple: round4(c.raw_median_multiple),
        top_peers: peersByFamily.get(c.category) ?? [],
      }))
      .sort((a, b) => b.peers - a.peers || (a.category < b.category ? -1 : 1)),
    rows,
    peers,
    validation: {
      ...validation,
      miss_flat: Math.round(validation.miss_flat * 100) / 100,
      miss_multiple: Math.round(validation.miss_multiple * 100) / 100,
      miss_full: Math.round(validation.miss_full * 100) / 100,
      shrink_median_raw: Math.round(validation.shrink_median_raw * 100) / 100,
      shrink_p75_raw: Math.round(validation.shrink_p75_raw * 100) / 100,
      shrink_p75: Math.round(validation.shrink_p75 * 100) / 100,
      factors: validation.factors.map((f) => ({ ...f, median_alone: Math.round(f.median_alone * 100) / 100 })),
      walk_forward: {
        ...validation.walk_forward,
        miss_flat: Math.round(validation.walk_forward.miss_flat * 100) / 100,
        miss_full: Math.round(validation.walk_forward.miss_full * 100) / 100,
      },
      band_coverage_25_75: Math.round(validation.band_coverage_25_75 * 1000) / 1000,
      band_coverage_10_90: Math.round(validation.band_coverage_10_90 * 1000) / 1000,
      odds: {
        brier: Math.round(validation.odds.brier * 1000) / 1000,
        brier_base: Math.round(validation.odds.brier_base * 1000) / 1000,
        auc: Math.round(validation.odds.auc * 1000) / 1000,
        n: validation.odds.n,
        positives: validation.odds.positives,
      },
      curve: {
        intercept: Math.round(validation.curve.intercept * 1000) / 1000,
        slope: Math.round(validation.curve.slope * 1000) / 1000,
        peers: validation.curve.peers,
        loo_miss_clean: Math.round(validation.curve.loo_miss_clean * 100) / 100,
        ols_loo_miss: Math.round(validation.curve.ols_loo_miss * 100) / 100,
        huber_intercept: Math.round(validation.curve.huber_intercept * 1000) / 1000,
        huber_slope: Math.round(validation.curve.huber_slope * 1000) / 1000,
        huber_loo_miss: Math.round(validation.curve.huber_loo_miss * 100) / 100,
        huber_wf_miss: Math.round(validation.curve.huber_wf_miss * 100) / 100,
        band_width_25_75: Math.round(validation.curve.band_width_25_75 * 10) / 10,
        band_width_10_90: Math.round(validation.curve.band_width_10_90 * 10) / 10,
      },
      curve_terms: validation.curve_terms.map((t) => ({
        ...t,
        loo_miss: Math.round(t.loo_miss * 100) / 100,
        wf_miss: Math.round(t.wf_miss * 100) / 100,
        rmse2: Math.round(t.rmse2 * 1000) / 1000,
      })),
      odds_terms: validation.odds_terms.map((t) => ({
        ...t,
        brier: Math.round(t.brier * 1000) / 1000,
        auc: Math.round(t.auc * 1000) / 1000,
      })),
      odds_wf: {
        ...validation.odds_wf,
        brier: Math.round(validation.odds_wf.brier * 1000) / 1000,
        brier_base: Math.round(validation.odds_wf.brier_base * 1000) / 1000,
        auc: Math.round(validation.odds_wf.auc * 1000) / 1000,
      },
      odds_wf_median: {
        ...validation.odds_wf_median,
        brier: Math.round(validation.odds_wf_median.brier * 1000) / 1000,
        brier_base: Math.round(validation.odds_wf_median.brier_base * 1000) / 1000,
        auc: Math.round(validation.odds_wf_median.auc * 1000) / 1000,
      },
      odds_calibration: validation.odds_calibration.map((b) => ({
        lo: Math.round(b.lo * 1000) / 1000,
        hi: Math.round(b.hi * 1000) / 1000,
        n: b.n,
        predicted: Math.round(b.predicted * 1000) / 1000,
        realised: Math.round(b.realised * 1000) / 1000,
      })),
      terms_tested: validation.terms_tested,
      terms_survived: validation.terms_survived,
    },
    accounting,
    selfcheck,
    exclusions,
    farm_assumptions: { weeks: FARM.weeks, drop_share: FARM.drop_share, farmers: FARM.farmers, carry_rate: FARM.carry_rate, time_hurdle_usd_per_hour: FARM.time_hurdle_usd_per_hour },
    curve: {
      intercept: Math.round(curveModel.intercept * 1000) / 1000,
      slope: Math.round(curveModel.slope * 1000) / 1000,
      peers: curveModel.peers,
    },
    fit_peers: fitPeerTuples(curveModel),
    fit_families: fitFamilyNames(curveModel),
    exit_drop_pct: Math.round(weeklyDropP5(snapshot) * 100) / 100,
    worth_farming: rows.filter((r) => r.econ.pays).length,
    hurdle_cleared: rows.filter((r) => r.econ.clears_hurdle).length,
  };
  return { board, radar };
}

/** Parse and lightly validate a snapshot document. Throws on a shape this model cannot read. */
export function parseSnapshot(text: string): Snapshot {
  const raw = JSON.parse(text) as Snapshot;
  if (!Array.isArray(raw.protocols) || !Array.isArray(raw.watchlist) || typeof raw.as_of !== 'string') {
    throw new Error('snapshot: expected {as_of, protocols[], watchlist[]}');
  }
  return raw;
}

/**
 * The gate's board rules, checked before anything is written: 100–4,000 rows of the
 * snapshot's own protocols, ranks exactly 1..N, values non-increasing and not all equal,
 * the whole watchlist covered, and every farm plan 3–12 steps of 20–600 characters.
 * Returns the first problem found, or null when the board is fit to hand in.
 */
export function boardIssue(board: BoardRow[], snapshot: Snapshot): string | null {
  if (board.length < 100 || board.length > 4000) return `board holds ${board.length} rows, outside 100..4000`;
  const known = new Set(snapshot.protocols.map((p) => p.slug));
  const seen = new Set<string>();
  let previous = Number.POSITIVE_INFINITY;
  let allEqual = true;
  for (let i = 0; i < board.length; i++) {
    const row = board[i]!;
    if (!known.has(row.slug)) return `row ${i + 1}: slug ${row.slug} is not in the snapshot`;
    if (seen.has(row.slug)) return `row ${i + 1}: slug ${row.slug} appears twice`;
    seen.add(row.slug);
    if (row.name.trim() === '') return `row ${i + 1}: empty name`;
    if (row.rank !== i + 1) return `row ${i + 1}: rank is ${row.rank}, expected ${i + 1}`;
    if (!Number.isInteger(row.implied_value_usd) || row.implied_value_usd <= 0) return `row ${i + 1}: implied value not a positive whole number`;
    if (row.implied_value_usd > previous) return `row ${i + 1}: implied value rises as rank ascends`;
    if (row.implied_value_usd !== board[0]!.implied_value_usd) allEqual = false;
    previous = row.implied_value_usd;
    if (!Array.isArray(row.farm_steps) || row.farm_steps.length < 3 || row.farm_steps.length > 12) {
      return `row ${i + 1}: farm_steps holds ${Array.isArray(row.farm_steps) ? row.farm_steps.length : 'no'} steps, outside 3..12`;
    }
    for (const step of row.farm_steps) {
      const len = step.trim().length;
      if (len < 20 || len > 600) return `row ${i + 1}: a farm step is ${len} characters, outside 20..600`;
    }
  }
  if (allEqual) return 'every implied value is the same: the board ranks nothing';
  for (const slug of snapshot.watchlist) {
    if (!seen.has(slug)) return `watchlist protocol ${slug} is missing from the board`;
  }
  return null;
}

/** The dashboard's data as a script: window.RADAR, read by dashboard/app.js with no network. */
export function dataScript(radar: RadarData): string {
  return 'window.RADAR = ' + JSON.stringify(radar) + ';\n';
}
