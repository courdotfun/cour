// Public COUR roadmap (/roadmap). Source: COUR_Roadmap_2027_v2 (13 Dec 2026), public wording only.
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
  updated: "13 Dec 2026",
  title: "COUR Roadmap 2027",
  lead: "Community and airdrops first, DeFi features next, more chains at the end of the year. Four quarters, one airdrop season each.",
  quarters: [
    {
      q: "Q1 2027", months: "Jan – Mar", focus: "Community, staking, Oink Collection & COUR v2", airdrop: 1,
      goal: "An active community, with 30-day retention measured.",
      gate: "Leaderboards & Airdrop S1 running",
      items: [
        { month: 1, title: "Community + Airdrop Season 1", airdrop: 1, status: "planned",
          text: "Leaderboards for trading, creators and token launches, with rewards paid in $COUR (vested). Airdrop Season 1 starts; points earned this season set your pack allocation in the Oink Collection." },
        { month: 2, title: "Staking $COUR", status: "planned",
          text: "Stake $COUR to earn from the platform: 20% of platform revenue goes to staking rewards and $KNTQ buybacks. Audited before launch." },
        { month: 3, title: "COUR v2: curve as a Uniswap v4 hook", status: "planned",
          text: "COUR v2: bonding curve as a Uniswap v4 hook, so tokens are tradable on any v4 app from the first block." },
        { month: 3, title: "Oink Collection", status: "planned",
          text: "Oink becomes NFTs and packs. Season 1 airdrops are claimed as packs in the Oink Collection, and NFTs trade on the Oink marketplace on cour.fun." },
      ],
    },
    {
      q: "Q2 2027", months: "Apr – Jun", focus: "Borrow/Lend, more pairs, Airdrop S2", airdrop: 2,
      goal: "Zero incidents and at least one new pair type live.",
      gate: "Borrow/Lend integration stable",
      items: [
        { month: 4, title: "Borrow/Lend (third-party)", status: "planned",
          text: "Borrow and lend through existing, audited lending protocols. COUR is only the interface: it uses no capital of its own and never holds user funds." },
        { month: 5, title: "Wider token pairing", status: "planned",
          text: "Pairs between COUR tokens and other liquid COUR tokens, and with crypto from other networks bridged to Elysium." },
        { month: 6, title: "Airdrop Season 2", airdrop: 2, status: "planned",
          text: "Season 2 snapshot and distribution, as packs in the Oink Collection." },
      ],
    },
    {
      q: "Q3 2027", months: "Jul – Sep", focus: "Auto-compound, DCA, Airdrop S3", airdrop: 3,
      goal: "Both features in active use, with zero incidents.",
      gate: "Auto-compound & DCA with zero incidents",
      items: [
        { month: 7, title: "Auto-compound", status: "planned",
          text: "Staking rewards and creator/holder fees reinvested automatically. Non-custodial: funds stay in your wallet or your own contract." },
        { month: 8, title: "DCA", status: "planned",
          text: "Automatic recurring buys of COUR tokens, stock tokens and crypto, without the team handling your funds." },
        { month: 9, title: "Airdrop Season 3", airdrop: 3, status: "planned",
          text: "Season 3 snapshot and distribution." },
      ],
    },
    {
      q: "Q4 2027", months: "Oct – Dec", focus: "Multi-chain, external audit, annual report", airdrop: 4,
      goal: "COUR on more chains and an external audit report published.",
      items: [
        { month: 10, title: "EVM expansion: Base, Arbitrum, BNB", status: "planned",
          text: "The same EVM contracts redeployed, with pair assets and an indexer per chain and one multi-chain view on cour.fun. The order follows pair-asset liquidity and cost." },
        { month: 11, title: "Solana + external audit", status: "planned",
          text: "A separate Solana program (Rust/Anchor, not a redeploy), audited before it goes live. In parallel: an external security audit of the core EVM contracts and a bug bounty." },
        { month: 12, title: "Airdrop Season 4 + annual report", airdrop: 4, status: "planned",
          text: "Season 4 distribution and the 2027 annual report, built from the weekly and monthly reports, with the plan for 2028." },
      ],
    },
  ],
  chains: [
    { name: "Elysium", status: "Live", tone: "live", note: "COUR runs on Elysium today." },
    // Robinhood Chain stays hidden from the public until its relaunch date is announced (owner, 13 Dec).
    { name: "Base · Arbitrum · BNB", status: "Q4 2027", tone: "planned", note: "The same EVM contracts, with pair assets and an indexer per chain." },
    { name: "Solana", status: "Q4 2027, after audit", tone: "planned", note: "A separate program, live only after its audit." },
  ],
  reports: [
    { period: "Weekly", when: "Every Monday", where: "Summary on X",
      text: "Transactions, volume, unique traders, new tokens, graduations, creator and protocol fees, treasury balance, incidents, uptime and on-chain owner/admin actions for the previous Monday–Sunday." },
    { period: "Monthly", when: "1st–5th of each month", where: "Public report",
      text: "Everything in the weekly summary, plus retention, top tokens, revenue vs costs, roadmap progress per feature and a security review of code changes." },
    { period: "Yearly", when: "December", where: "Annual report + external audit",
      text: "The twelve monthly reports compiled, the external audit results and the plan for the next year." },
  ],
  reportsNote: "Every report lists the status of every feature, live or not, with the date and reason of each change. Numbers come from on-chain data and the public indexer, so anyone can reproduce them.",
  disclaimer: "Roadmap is a plan, not a promise. Dates and features may change. Features that hold user funds go live only after an audit.",
};
