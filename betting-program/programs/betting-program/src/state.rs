use anchor_lang::prelude::*;
use crate::constants::*;

/// Status of a betting game
#[derive(AnchorSerialize, AnchorDeserialize, Clone, Copy, PartialEq, Eq, Default)]
pub enum GameStatus {
    #[default]
    BettingOpen,    // Accepting bets
    BettingLocked,  // Game started, no more bets
    Resolved,       // Game ended, winner determined
    Cancelled,      // Game cancelled, refunds available
}

/// Main game account that tracks a single Smash Bros match
#[account]
#[derive(Default)]
pub struct Game {
    /// Authority that can resolve/cancel the game (your backend)
    pub authority: Pubkey,
    
    /// Unique game identifier (UUID as 16 bytes)
    pub game_id: [u8; 16],
    
    /// Current game status
    pub status: GameStatus,
    
    /// Total SOL bet on player 1
    pub player1_pool: u64,
    
    /// Total SOL bet on player 2
    pub player2_pool: u64,

    /// Total SOL bet on player 3
    pub player3_pool: u64,

    /// Total SOL bet on player 4
    pub player4_pool: u64,
    
    /// Number of bets on player 1
    pub player1_bet_count: u32,
    
    /// Number of bets on player 2
    pub player2_bet_count: u32,
    
    /// Number of bets on player 3
    pub player3_bet_count: u32,
    
    /// Number of bets on player 4
    pub player4_bet_count: u32,

    /// Odds for each player (in basis points, e.g. 15000 = 1.5x, 990000 = 99x)
    pub player1_odds: u32, 
    pub player2_odds: u32, 
    pub player3_odds: u32, 
    pub player4_odds: u32, 
    
    /// Winning player (1 or 2), 0 if not resolved
    pub winner: u8,
    
    /// Timestamp when game was created
    pub created_at: i64,
    
    /// Timestamp when betting was locked
    pub locked_at: i64,
    
    /// Timestamp when game was resolved
    pub resolved_at: i64,
    
    /// Total number of bets placed (used as bet index counter)
    pub total_bets: u32,

    /// Total pool amount across all players
    pub total_pool: u64,
    
    /// Platform fee collected when betting was locked
    pub fee_collected: u64,
    
    /// Bump seed for PDA
    pub bump: u8,
    
    /// Vault bump seed
    pub vault_bump: u8,
}

impl Game {
    pub const LEN: usize = 8 +  // discriminator
        32 +                    // authority
        16 +                    // game_id
        1 +                     // status (enum)
        8 * 4 +                 // player pools (4 x u64)
        4 * 4 +                 // player bet counts (4 x u32)
        4 * 4 +                 // player odds (4 x u32)
        1 +                     // winner
        8 +                     // created_at
        8 +                     // locked_at
        8 +                     // resolved_at
        4 +                     // total_bets
        8 +                     // total_pool
        8 +                     // fee_collected
        1 +                     // bump
        1;                      // vault_bump

    /// Total pool across all 4 players
    pub fn total_pool(&self) -> u64 {
        self.player1_pool
            .saturating_add(self.player2_pool)
            .saturating_add(self.player3_pool)
            .saturating_add(self.player4_pool)
    }

    /// Get pool for a specific player (1-4)
    pub fn get_player_pool(&self, player: u8) -> u64 {
        match player {
            1 => self.player1_pool,
            2 => self.player2_pool,
            3 => self.player3_pool,
            4 => self.player4_pool,
            _ => 0,
        }
    }

    /// Update odds for all players after a bet is placed
    /// Odds represent PROFIT multiplier (not total payout)
    /// e.g., 3.0x means bet 1 SOL, profit 3 SOL (receive 4 SOL total)
    pub fn update_all_odds(&mut self) {
        let total = self.total_pool();
        
        if total == 0 {
            // No bets yet, use default odds (3.0x profit)
            self.player1_odds = DEFAULT_ODDS_BPS;
            self.player2_odds = DEFAULT_ODDS_BPS;
            self.player3_odds = DEFAULT_ODDS_BPS;
            self.player4_odds = DEFAULT_ODDS_BPS;
            return;
        }

        // Calculate profit odds for each player
        self.player1_odds = self.calculate_profit_odds(self.player1_pool, total);
        self.player2_odds = self.calculate_profit_odds(self.player2_pool, total);
        self.player3_odds = self.calculate_profit_odds(self.player3_pool, total);
        self.player4_odds = self.calculate_profit_odds(self.player4_pool, total);
    }

    /// Calculate profit odds for a player
    /// Formula: (total_pool - player_pool) / player_pool
    /// Returns odds in basis points (10000 = 1.0x, 990000 = 99x)
    fn calculate_profit_odds(&self, player_pool: u64, total_pool: u64) -> u32 {
        if player_pool == 0 {
            // No bets on this player yet - show default odds
            // This indicates "if you bet now, you'd get roughly this"
            // We use DEFAULT_ODDS_BPS (3.0x) as a placeholder
            return DEFAULT_ODDS_BPS as u32;
        }
        
        // Calculate profit: (total - player_pool) is what winners split
        // Profit odds = (total - player_pool) / player_pool
        let other_pools = total_pool.saturating_sub(player_pool);
        
        // profit_odds = other_pools / player_pool (in basis points)
        // Calculate as u128 first to avoid overflow
        let odds_raw = (other_pools as u128)
            .checked_mul(10000)
            .unwrap_or(0)
            .checked_div(player_pool as u128)
            .unwrap_or(0);
        
        // Clamp to reasonable range
        // Minimum profit of 0.01x (100 bps) to ensure there's always some profit
        // Maximum of 99x (990000 bps) to cap display
        odds_raw.clamp(100, 990000) as u32
    }
}

/// Individual bet placed by a user
#[account]
#[derive(Default)]
pub struct Bet {
    /// The bettor's wallet
    pub bettor: Pubkey,
    
    /// The game this bet is for
    pub game: Pubkey,
    
    /// Player they bet on (1-4)
    pub player: u8,
    
    /// Amount bet in lamports
    pub amount: u64,
    
    /// Whether winnings have been claimed
    pub claimed: bool,
    
    /// Timestamp of bet placement
    pub placed_at: i64,
    
    /// Bet index for this bettor on this game (allows multiple bets)
    pub bet_index: u32,
    
    /// Bump seed for PDA
    pub bump: u8,
}

impl Bet {
    pub const LEN: usize = 8 +  // discriminator
        32 +                    // bettor
        32 +                    // game
        1 +                     // player
        8 +                     // amount
        1 +                     // claimed
        8 +                     // placed_at
        4 +                     // bet_index
        1;                      // bump
}

/// Global fee vault that accumulates bet fees
/// Only the program authority can withdraw from this
#[account]
#[derive(Default)]
pub struct FeeVault {
    /// Authority that can withdraw fees (program deployer/owner)
    pub authority: Pubkey,
    
    /// Total fees collected (for tracking purposes)
    pub total_collected: u64,
    
    /// Total fees withdrawn
    pub total_withdrawn: u64,
    
    /// Bump seed for PDA
    pub bump: u8,
}

impl FeeVault {
    pub const LEN: usize = 8 +  // discriminator
        32 +                    // authority
        8 +                     // total_collected
        8 +                     // total_withdrawn
        1;                      // bump
}
