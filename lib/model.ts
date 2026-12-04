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

export const MODEL_VERSION = 'falcon-comps-1';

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
export function passesLaunchScreen(p: SnapshotProtocol): boolean {
  if (p.category !== null && DERIVATIVE_CATEGORIES.has(p.category)) return false;
  if (/(?:^|\s)(?:V2|v2|2\.0|V3|v3|3\.0)$/.test(p.name.trim())) return false;
  if (/\b(?:wrapped|staked|staking)\b/i.test(p.name)) return false;
  for (const prefix of EXCHANGE_PREFIXES) {
    if (p.name === prefix || p.name.startsWith(prefix + ' ')) return false;
  }
  return true;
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
}

/** Pricing for every category, plus the market-wide fallback multiple. */
export interface Pricing {
  global_multiple: number;
  global_peers: number;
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
  const byCategory = new Map<string, CategoryPricing>();
  for (const [category, ratios] of ratiosByCategory) {
    const raw = median(ratios);
    const trust = ratios.length / (ratios.length + model.shrink_k);
    byCategory.set(category, {
      category,
      peers: ratios.length,
      raw_median_multiple: raw,
      multiple: trust * raw + (1 - trust) * globalMultiple,
    });
  }
  return { global_multiple: globalMultiple, global_peers: allRatios.length, by_category: byCategory };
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
function chainCost(chain: string): { label: string; tx: string } {
  const c = chain.toLowerCase();
  if (c === 'ethereum') return { label: 'Ethereum mainnet', tx: '$8–25' };
  if (c === 'solana') return { label: 'Solana', tx: 'under $0.05' };
  if (['arbitrum', 'base', 'optimism', 'zksync era', 'linea', 'scroll', 'mantle', 'blast', 'mode'].includes(c)) {
    return { label: chain, tx: '$0.05–0.50' };
  }
  if (c === 'bsc' || c === 'binance') return { label: 'BNB Chain', tx: '$0.10–0.30' };
  if (c === 'polygon') return { label: 'Polygon', tx: 'under $0.05' };
  if (c === 'avax' || c === 'avalanche') return { label: 'Avalanche', tx: '$0.20–1.00' };
  return { label: chain, tx: '$0.10–2.00' };
}

/** Working-capital band suggested for a protocol of this TVL, in dollars. */
function positionBand(tvl: number): string {
  if (tvl >= 500_000_000) return '$500–2,000';
  if (tvl >= 50_000_000) return '$200–1,000';
  if (tvl >= 5_000_000) return '$50–300';
  return '$25–150';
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
  let h = 2166136261;
  for (let i = 0; i < slug.length; i++) {
    h ^= slug.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0) % count;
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
    `Be launch-ready (total budget ${band} plus roughly $10–60 of fees over 6–8 weeks): follow ${p.name}'s official channels weekly, and when a token or claim is announced, act from this same wallet inside the first claim window — claims for early users are usually measured in weeks, not months. ${LAUNCH_TAIL[play]}`,
  ];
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
  category_multiple: number;
  category_peers: number;
  growth_mult: number;
  maturity_mult: number;
  reach_mult: number;
  watchlist: boolean;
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
  rows: BoardRow[];
  peers: LiveRow[];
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
export function buildBoard(snapshot: Snapshot, model: ModelConstants = MODEL): BoardRow[] {
  const pricing = buildPricing(snapshot, model);
  const watchlist = new Set(snapshot.watchlist);
  const scored: Scored[] = [];
  for (const p of snapshot.protocols) {
    if (!isPreToken(p)) continue;
    if (!watchlist.has(p.slug) && !passesLaunchScreen(p)) continue;
    scored.push(scoreProtocol(p, snapshot, pricing, watchlist, model));
  }
  const byValue = (a: Scored, b: Scored): number =>
    b.implied_value_usd - a.implied_value_usd || b.protocol.tvl_usd - a.protocol.tvl_usd || (a.protocol.slug < b.protocol.slug ? -1 : 1);
  const keep = new Set<string>(snapshot.watchlist);
  for (const s of [...scored].sort(byValue)) {
    if (keep.size >= model.board_target_rows) break;
    keep.add(s.protocol.slug);
  }
  const chosen = scored.filter((s) => keep.has(s.protocol.slug)).sort(byValue);
  return chosen.map((s, i) => ({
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
    growth_mult: round4(s.growth_mult),
    maturity_mult: round4(s.maturity_mult),
    reach_mult: round4(s.reach_mult),
    watchlist: s.watchlist,
  }));
}

/** The dashboard's full data: the board, the pricing table and the live peers set aside. */
export function buildRadar(snapshot: Snapshot, model: ModelConstants = MODEL): { board: BoardRow[]; radar: RadarData } {
  const board = buildBoard(snapshot, model);
  const pricing = buildPricing(snapshot, model);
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
  const peersByFamily = new Map<string, FamilyPeer[]>();
  for (const p of snapshot.protocols) {
    if (p.mcap_usd === null || p.tvl_usd <= 0) continue;
    const family = pricingFamily(p.category);
    const peer: FamilyPeer = {
      name: p.name,
      multiple: round4(clamp(p.mcap_usd / p.tvl_usd, model.multiple_floor, model.multiple_cap)),
      mcap_usd: p.mcap_usd,
    };
    const list = peersByFamily.get(family);
    if (list === undefined) peersByFamily.set(family, [peer]);
    else list.push(peer);
  }
  for (const list of peersByFamily.values()) {
    list.sort((a, b) => b.mcap_usd - a.mcap_usd || (a.name < b.name ? -1 : 1));
    list.splice(6);
  }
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
    rows: board,
    peers,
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
