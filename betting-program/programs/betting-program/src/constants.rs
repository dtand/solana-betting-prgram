use anchor_lang::prelude::*;

#[constant]
pub const GAME_SEED: &[u8] = b"game";

#[constant]
pub const BET_SEED: &[u8] = b"bet";

#[constant]
pub const VAULT_SEED: &[u8] = b"vault";

#[constant]
pub const FEE_VAULT_SEED: &[u8] = b"fee_vault";

/// Minimum bet amount in lamports (0.01 SOL)
pub const MIN_BET_AMOUNT: u64 = 10_000_000;

/// Maximum bet amount in lamports (10 SOL)
pub const MAX_BET_AMOUNT: u64 = 10_000_000_000;

/// Platform fee on pot in basis points (2.5% = 250 bps)
/// This fee is taken from the total pot when betting is locked
pub const PLATFORM_FEE_BPS: u16 = 250;

/// Default odds in basis points (3:1 = 30000 bps = 3.0x profit)
/// Odds are expressed as profit multiplier * 10000
/// e.g., 30000 = 3.0x profit, 990000 = 99x profit
pub const DEFAULT_ODDS_BPS: u32 = 30000;

/// Minimum odds (0.01x = 100 bps profit)
pub const MIN_ODDS_BPS: u32 = 100;

/// Maximum odds (99x = 990000 bps profit)
pub const MAX_ODDS_BPS: u32 = 990000;

/// Maximum number of players
pub const MAX_PLAYERS: u8 = 4;
