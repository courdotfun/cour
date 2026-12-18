// Public COUR roadmap (/roadmap). Source: the COUR 2027 roadmap (13 Dec 2026), public wording only.
// Owner rule (19 Dec 2026): everything here is worded as a PLAN, not a promise — no committed percentages or dates
// for rewards, staking shares or buybacks.
// To update a status, change `status` on the item here and redeploy: the page, the quarter cards and
// the badges all read from this one file. Never add internal numbers, legal notes or draft labels.

export type RoadmapStatus = "live" | "progress" | "planned";

export const ROADMAP_STATUS_LABEL: Record<RoadmapStatus, string> = { live: "Live", progress: "In progress", planned: "Planned" };

export interface RoadmapItem { month: number; title: string; text: string; status: RoadmapStatus; airdrop?: number }
export interface RoadmapQuarter { q: string; months: string; focus: string; goal: string; airdrop: number; gate?: string; items: RoadmapItem[] }
export interface RoadmapChain { name: string; status: string; tone: "live" | "progress" | "planned"; note: string }
export interface RoadmapReport { period: string; when: string; where: string; text: string }

export interface Roadmap {
  updated: string;
  title: string;
  lead: string;
  quarters: RoadmapQuarter[];
  chains: RoadmapChain[];
  reports: RoadmapReport[];
  reportsNote: string;
  disclaimer: string;
}

export const ROADMAP: Roadmap = {
  updated: "19 Dec 2026",
  title: "COUR Roadmap 2027",
  lead: "What we plan for 2027: community and airdrops first, DeFi features next, more chains at the end of the year. Plans, not promises — they can change.",
  quarters: [
    {
      q: "Q1 2027", months: "Jan – Mar", focus: "Community, staking & Oink Collection", airdrop: 1,
      goal: "An active community, with 30-day retention measured.",
      gate: "Leaderboards & Airdrop S1 running",
      items: [
        { month: 1, title: "Community + Airdrop Season 1", airdrop: 1, status: "planned",
          text: "Planned: leaderboards for trading, creators and token launches, and Airdrop Season 1. Points earned this season are planned to set your pack allocation in the Oink Collection. Reward details will be published before the season starts." },
        { month: 2, title: "Staking $COUR", status: "planned",
          text: "Planned: stake $COUR to earn a share of platform revenue. The share and the rules will be published before launch, and staking would go live only after an audit." },
        // status → "live" at go-live, when public launches open (docs/v2/STAGE2C.md go-live checklist)
        { month: 3, title: "Curve as a Uniswap v4 hook", status: "progress",
          text: "The bonding curve is a position held by the COUR hook in each token's own Uniswap v4 pool, so tokens are tradable on any v4 app from the first block, and graduated liquidity is locked forever in the COUR hook. Contracts deployed on Elysium; public launches open soon." },
        { month: 3, title: "Oink Collection", status: "planned",
          text: "Planned: Oink as NFTs and packs, with Season 1 airdrops claimed as packs and an Oink marketplace on cour.fun." },
      ],
    },
    {
      q: "Q2 2027", months: "Apr – Jun", focus: "Borrow/Lend, more pairs, Airdrop S2", airdrop: 2,
      goal: "Zero incidents and at least one new pair type live.",
      gate: "Borrow/Lend integration stable",
      items: [
        { month: 4, title: "Borrow/Lend (third-party)", status: "planned",
          text: "Planned: borrow and lend through existing, audited lending protocols. COUR would only be the interface: no capital of its own, never holding user funds." },
        { month: 5, title: "Wider token pairing", status: "planned",
          text: "Planned: pairs between COUR tokens, and with crypto from other networks bridged to Elysium." },
        { month: 6, title: "Airdrop Season 2", airdrop: 2, status: "planned",
          text: "Planned: Season 2 snapshot and distribution, as packs in the Oink Collection." },
      ],
    },
    {
      q: "Q3 2027", months: "Jul – Sep", focus: "Auto-compound, DCA, Airdrop S3", airdrop: 3,
      goal: "Both features in active use, with zero incidents.",
      gate: "Auto-compound & DCA with zero incidents",
      items: [
        { month: 7, title: "Auto-compound", status: "planned",
          text: "Planned: staking rewards and creator/holder fees reinvested for you, non-custodial — funds would stay in your wallet or your own contract." },
        { month: 8, title: "DCA", status: "planned",
          text: "Planned: recurring buys of COUR tokens, stock tokens and crypto, without the team handling your funds." },
        { month: 9, title: "Airdrop Season 3", airdrop: 3, status: "planned",
          text: "Planned: Season 3 snapshot and distribution." },
      ],
    },
    {
      q: "Q4 2027", months: "Oct – Dec", focus: "Multi-chain, external audit, annual report", airdrop: 4,
      goal: "COUR on more chains and an external audit report published.",
      items: [
        { month: 10, title: "EVM expansion: Base, Arbitrum, BNB", status: "planned",
          text: "Planned: the same EVM contracts on more chains, with pair assets and an indexer per chain and one multi-chain view on cour.fun. The order would follow pair-asset liquidity and cost." },
        { month: 11, title: "Solana + external audit", status: "planned",
          text: "Planned: a separate Solana program (Rust/Anchor), live only after its audit; in parallel, an external security audit of the core EVM contracts and a bug bounty." },
        { month: 12, title: "Airdrop Season 4 + annual report", airdrop: 4, status: "planned",
          text: "Planned: Season 4 distribution and a 2027 annual report with the plan for 2028." },
      ],
    },
  ],
  chains: [
    { name: "Elysium", status: "Live", tone: "live", note: "COUR runs on Elysium today." },
    { name: "Base · Arbitrum · BNB", status: "Planned · Q4 2027", tone: "planned", note: "Planned: the same EVM contracts, with pair assets and an indexer per chain." },
    { name: "Solana", status: "Planned · Q4 2027, after audit", tone: "planned", note: "Planned: a separate program, live only after its audit." },
  ],
  reports: [
    { period: "Weekly", when: "Planned: Mondays", where: "Summary on X",
      text: "Planned: transactions, volume, unique traders, new tokens, graduations, creator and protocol fees, treasury balance, incidents, uptime and on-chain owner/admin actions for the previous week." },
    { period: "Monthly", when: "Planned: early each month", where: "Public report",
      text: "Planned: the weekly figures plus retention, top tokens, revenue vs costs, roadmap progress per feature and a security review of code changes." },
    { period: "Yearly", when: "Planned: December", where: "Annual report",
      text: "Planned: the monthly reports compiled, external audit results when available, and the plan for the next year." },
  ],
  reportsNote: "Planned reporting. Numbers would come from on-chain data and the public indexer, so anyone can reproduce them.",
  disclaimer: "Roadmap is a plan, not a promise. Dates and features may change. Features that hold user funds go live only after an audit.",
};
