pub mod constants;
pub mod error;
pub mod state;

use anchor_lang::prelude::*;
use anchor_lang::system_program::{self, Transfer};

pub use constants::*;
pub use error::*;
pub use state::*;

declare_id!("68NshzXWGC1X4Qa4eKzUHgqkHMXueAgo6RwsA1tu8G73");

#[program]
pub mod betting_program {
    use super::*;

    /// Initialize the global fee vault (one-time setup by program owner)
    pub fn initialize_fee_vault(ctx: Context<InitializeFeeVault>) -> Result<()> {
        let fee_vault = &mut ctx.accounts.fee_vault;
        fee_vault.authority = ctx.accounts.authority.key();
        fee_vault.total_collected = 0;
        fee_vault.total_withdrawn = 0;
        fee_vault.bump = ctx.bumps.fee_vault;

        msg!("Fee vault initialized for authority {}", ctx.accounts.authority.key());
        
        emit!(FeeVaultInitialized {
            fee_vault: fee_vault.key(),
            authority: ctx.accounts.authority.key(),
        });

        Ok(())
    }

    /// Create a new game for betting
    pub fn create_game(ctx: Context<CreateGame>, game_id: [u8; 16]) -> Result<()> {
        let game = &mut ctx.accounts.game;
        let clock = Clock::get()?;

        game.authority = ctx.accounts.authority.key();
        game.game_id = game_id;
        game.status = GameStatus::BettingOpen;
        
        // Initialize all player pools to 0
        game.player1_pool = 0;
        game.player2_pool = 0;
        game.player3_pool = 0;
        game.player4_pool = 0;
        
        // Initialize bet counts
        game.player1_bet_count = 0;
        game.player2_bet_count = 0;
        game.player3_bet_count = 0;
        game.player4_bet_count = 0;
        
        // Initialize odds to 3:1 (30000 basis points = 3.0x)
        game.player1_odds = DEFAULT_ODDS_BPS;
        game.player2_odds = DEFAULT_ODDS_BPS;
        game.player3_odds = DEFAULT_ODDS_BPS;
        game.player4_odds = DEFAULT_ODDS_BPS;
        
        game.winner = 0;
        game.created_at = clock.unix_timestamp;
        game.locked_at = 0;
        game.resolved_at = 0;
        game.total_bets = 0;
        game.fee_collected = 0;
        game.bump = ctx.bumps.game;
        game.vault_bump = ctx.bumps.vault;

        // Capture values before emit
        let game_key = game.key();
        let authority_key = ctx.accounts.authority.key();
        let created_at = clock.unix_timestamp;
        let player1_odds = game.player1_odds;
        let player2_odds = game.player2_odds;
        let player3_odds = game.player3_odds;
        let player4_odds = game.player4_odds;

        msg!("Game {:?} created, betting is now open!", game_id);

        emit!(GameCreated {
            game: game_key,
            game_id,
            authority: authority_key,
            created_at,
            player1_odds,
            player2_odds,
            player3_odds,
            player4_odds,
        });

        Ok(())
    }

    /// Place a bet on a player
    pub fn place_bet(ctx: Context<PlaceBet>, player: u8, amount: u64, bet_index: u32) -> Result<()> {
        let game = &mut ctx.accounts.game;
        let bet = &mut ctx.accounts.bet;
        let clock = Clock::get()?;

        // Validate game status
        require!(
            game.status == GameStatus::BettingOpen,
            BettingError::BettingNotOpen
        );

        // Validate bet_index matches expected next bet
        require!(bet_index == game.total_bets, BettingError::InvalidBetIndex);

        // Validate player selection (1-4)
        require!(player >= 1 && player <= MAX_PLAYERS, BettingError::InvalidPlayer);

        // Validate bet amount
        require!(amount >= MIN_BET_AMOUNT, BettingError::BetTooSmall);
        require!(amount <= MAX_BET_AMOUNT, BettingError::BetTooLarge);

        // Transfer full bet amount from bettor to game vault (no fee on placement)
        system_program::transfer(
            CpiContext::new(
                ctx.accounts.system_program.to_account_info(),
                Transfer {
                    from: ctx.accounts.bettor.to_account_info(),
                    to: ctx.accounts.vault.to_account_info(),
                },
            ),
            amount,
        )?;

        // Update game pools based on player selection
        match player {
            1 => {
                game.player1_pool = game.player1_pool.checked_add(amount)
                    .ok_or(BettingError::Overflow)?;
                game.player1_bet_count = game.player1_bet_count.checked_add(1)
                    .ok_or(BettingError::Overflow)?;
            },
            2 => {
                game.player2_pool = game.player2_pool.checked_add(amount)
                    .ok_or(BettingError::Overflow)?;
                game.player2_bet_count = game.player2_bet_count.checked_add(1)
                    .ok_or(BettingError::Overflow)?;
            },
            3 => {
                game.player3_pool = game.player3_pool.checked_add(amount)
                    .ok_or(BettingError::Overflow)?;
                game.player3_bet_count = game.player3_bet_count.checked_add(1)
                    .ok_or(BettingError::Overflow)?;
            },
            4 => {
                game.player4_pool = game.player4_pool.checked_add(amount)
                    .ok_or(BettingError::Overflow)?;
                game.player4_bet_count = game.player4_bet_count.checked_add(1)
                    .ok_or(BettingError::Overflow)?;
            },
            _ => return Err(BettingError::InvalidPlayer.into()),
        }

        // Recalculate odds for all players after the bet
        game.update_all_odds();

        // Capture values before mutable borrow ends
        let game_key = game.key();
        let game_id = game.game_id;
        let player1_pool = game.player1_pool;
        let player2_pool = game.player2_pool;
        let player3_pool = game.player3_pool;
        let player4_pool = game.player4_pool;
        let player1_odds = game.player1_odds;
        let player2_odds = game.player2_odds;
        let player3_odds = game.player3_odds;
        let player4_odds = game.player4_odds;

        // Initialize bet account
        bet.bettor = ctx.accounts.bettor.key();
        bet.game = game_key;
        bet.player = player;
        bet.amount = amount;
        bet.claimed = false;
        bet.placed_at = clock.unix_timestamp;
        bet.bet_index = bet_index;
        bet.bump = ctx.bumps.bet;

        // Increment total bets counter
        game.total_bets = game.total_bets.checked_add(1).ok_or(BettingError::Overflow)?;
        game.total_pool = game.total_pool.checked_add(amount).ok_or(BettingError::Overflow)?;

        msg!(
            "Bet placed: {} lamports on player {} for game {:?} (index: {})",
            amount,
            player,
            game_id,
            bet_index
        );

        emit!(BetPlaced {
            game: game_key,
            game_id,
            bettor: ctx.accounts.bettor.key(),
            player,
            amount,
            bet_index,
            player1_pool,
            player2_pool,
            player3_pool,
            player4_pool,
            player1_odds,
            player2_odds,
            player3_odds,
            player4_odds,
            total_bets: game.total_bets,
            total_pool: game.total_pool(),
            placed_at: clock.unix_timestamp,
        });

        Ok(())
    }

    /// Lock betting when game starts (authority only)
    /// If any player has no bets, or pot is empty, game is cancelled for refunds
    pub fn lock_betting(ctx: Context<LockBetting>) -> Result<()> {
        let game = &mut ctx.accounts.game;
        let clock = Clock::get()?;

        // Validate current status
        require!(
            game.status == GameStatus::BettingOpen,
            BettingError::BettingClosed
        );

        let total_pool = game.total_pool();

        // Case 1: Pot is empty - close the game
        if total_pool == 0 {
            game.status = GameStatus::Cancelled;
            
            let game_key = game.key();
            let game_id = game.game_id;

            msg!("Game {:?} cancelled - no bets placed.", game_id);

            emit!(GameCancelled {
                game: game_key,
                game_id,
                player1_pool: 0,
                player2_pool: 0,
                player3_pool: 0,
                player4_pool: 0,
                cancelled_at: clock.unix_timestamp,
            });

            return Ok(());
        }

        // Case 2: Check if at least 2 different players have bets
        // This allows 1v1, 1v1v1, 1v1v1v1, etc.
        let players_with_bets = [
            game.player1_pool > 0,
            game.player2_pool > 0,
            game.player3_pool > 0,
            game.player4_pool > 0,
        ].iter().filter(|&&x| x).count();

        if players_with_bets < 2 {
            game.status = GameStatus::Cancelled;
            
            let game_key = game.key();
            let game_id = game.game_id;
            let player1_pool = game.player1_pool;
            let player2_pool = game.player2_pool;
            let player3_pool = game.player3_pool;
            let player4_pool = game.player4_pool;

            msg!(
                "Game {:?} cancelled - need bets on at least 2 players. Refunds available.",
                game_id
            );

            emit!(GameCancelled {
                game: game_key,
                game_id,
                player1_pool,
                player2_pool,
                player3_pool,
                player4_pool,
                cancelled_at: clock.unix_timestamp,
            });

            return Ok(());
        }

        // All validations passed - lock betting (fee will be collected at resolution)
        game.status = GameStatus::BettingLocked;
        game.locked_at = clock.unix_timestamp;

        let game_key = game.key();
        let game_id = game.game_id;
        let player1_pool = game.player1_pool;
        let player2_pool = game.player2_pool;
        let player3_pool = game.player3_pool;
        let player4_pool = game.player4_pool;
        let player1_odds = game.player1_odds;
        let player2_odds = game.player2_odds;
        let player3_odds = game.player3_odds;
        let player4_odds = game.player4_odds;
        let locked_at = game.locked_at;

        msg!("Betting locked for game {:?}", game_id);

        emit!(BettingLocked {
            game: game_key,
            game_id,
            player1_pool,
            player2_pool,
            player3_pool,
            player4_pool,
            player1_odds,
            player2_odds,
            player3_odds,
            player4_odds,
            locked_at,
        });

        Ok(())
    }

    /// Resolve the game with a winner (authority only)
    /// Collects 2.5% platform fee from the pot only on successful resolution
    /// If the winner has no bets placed on them, the game is automatically cancelled
    /// and all bettors can claim refunds instead (no fee taken)
    pub fn resolve_game(ctx: Context<ResolveGame>, winner: u8) -> Result<()> {
        let game = &mut ctx.accounts.game;
        let fee_vault_account = &mut ctx.accounts.fee_vault_account;
        let clock = Clock::get()?;

        // Validate current status
        require!(
            game.status == GameStatus::BettingLocked,
            BettingError::GameInProgress
        );

        // Validate winner (1-4)
        require!(winner >= 1 && winner <= MAX_PLAYERS, BettingError::InvalidPlayer);

        // Check if winner has any bets - if not, cancel the game for refunds (no fee)
        let winning_pool = game.get_player_pool(winner);
        
        if winning_pool == 0 {
            // No one bet on the winner - cancel game so everyone gets refunded
            game.status = GameStatus::Cancelled;
            game.winner = winner; // Still record who won for reference
            game.resolved_at = clock.unix_timestamp;

            let game_key = game.key();
            let game_id = game.game_id;
            let player1_pool = game.player1_pool;
            let player2_pool = game.player2_pool;
            let player3_pool = game.player3_pool;
            let player4_pool = game.player4_pool;

            msg!(
                "Game {:?} - Player {} won but has no bets. Game cancelled for refunds.",
                game_id,
                winner
            );

            emit!(GameCancelled {
                game: game_key,
                game_id,
                player1_pool,
                player2_pool,
                player3_pool,
                player4_pool,
                cancelled_at: clock.unix_timestamp,
            });

            return Ok(());
        }

        // Valid resolution - collect 2.5% platform fee from total pot
        let total_pool = game.total_pool();
        let fee_amount = total_pool
            .checked_mul(PLATFORM_FEE_BPS as u64)
            .ok_or(BettingError::Overflow)?
            .checked_div(10000)
            .ok_or(BettingError::Overflow)?;

        // Transfer fee from game vault to fee vault PDA
        let game_key = game.key();
        let vault_bump = game.vault_bump;
        let vault_seeds: &[&[u8]] = &[
            VAULT_SEED,
            game_key.as_ref(),
            &[vault_bump],
        ];

        anchor_lang::solana_program::program::invoke_signed(
            &anchor_lang::solana_program::system_instruction::transfer(
                &ctx.accounts.vault.key(),
                &ctx.accounts.fee_vault_pda.key(),
                fee_amount,
            ),
            &[
                ctx.accounts.vault.to_account_info(),
                ctx.accounts.fee_vault_pda.to_account_info(),
                ctx.accounts.system_program.to_account_info(),
            ],
            &[vault_seeds],
        )?;

        // Update fee vault tracking
        fee_vault_account.total_collected = fee_vault_account.total_collected
            .checked_add(fee_amount)
            .ok_or(BettingError::Overflow)?;

        // Store fee amount in game for reference
        game.fee_collected = fee_amount;
        game.status = GameStatus::Resolved;
        game.winner = winner;
        game.resolved_at = clock.unix_timestamp;

        let game_id = game.game_id;
        let player1_pool = game.player1_pool;
        let player2_pool = game.player2_pool;
        let player3_pool = game.player3_pool;
        let player4_pool = game.player4_pool;
        let player1_odds = game.player1_odds;
        let player2_odds = game.player2_odds;
        let player3_odds = game.player3_odds;
        let player4_odds = game.player4_odds;
        let resolved_at = game.resolved_at;

        msg!(
            "Game {:?} resolved! Player {} wins. Fee collected: {} lamports",
            game_id,
            winner,
            fee_amount
        );

        emit!(GameResolved {
            game: game_key,
            game_id,
            winner,
            player1_pool,
            player2_pool,
            player3_pool,
            player4_pool,
            player1_odds,
            player2_odds,
            player3_odds,
            player4_odds,
            fee_collected: fee_amount,
            resolved_at,
        });

        Ok(())
    }

    /// Claim winnings after game is resolved
    /// Fee has already been deducted from the pot at resolution time
    pub fn claim_winnings(ctx: Context<ClaimWinnings>, bet_index: u32) -> Result<()> {
        let game = &ctx.accounts.game;
        let bet = &mut ctx.accounts.bet;

        // Validate bet_index matches the bet account
        require!(bet.bet_index == bet_index, BettingError::InvalidBetIndex);

        // Validate game is resolved
        require!(
            game.status == GameStatus::Resolved,
            BettingError::GameInProgress
        );

        // Check if already claimed
        require!(!bet.claimed, BettingError::AlreadyClaimed);

        // Check if bet won
        require!(bet.player == game.winner, BettingError::NoWinnings);

        // Calculate winnings from the remaining pot (after fee was deducted at lock)
        // Vault balance = total_pool - fee_collected
        let vault_balance = ctx.accounts.vault.lamports();
        let winning_pool = game.get_player_pool(game.winner);

        // Prevent division by zero
        require!(winning_pool > 0, BettingError::WinnerHasNoBets);

        // Calculate payout: bet_amount * vault_balance / winning_pool
        // This gives proportional share of remaining pot
        let payout = (bet.amount as u128)
            .checked_mul(vault_balance as u128)
            .ok_or(BettingError::Overflow)?
            .checked_div(winning_pool as u128)
            .ok_or(BettingError::Overflow)? as u64;

        // Verify vault has sufficient balance
        require!(vault_balance >= payout, BettingError::InsufficientFunds);

        // Transfer lamports from vault to bettor using PDA signer seeds
        let game_key = game.key();
        let vault_bump = game.vault_bump;
        let vault_seeds: &[&[u8]] = &[
            VAULT_SEED,
            game_key.as_ref(),
            &[vault_bump],
        ];

        anchor_lang::solana_program::program::invoke_signed(
            &anchor_lang::solana_program::system_instruction::transfer(
                &ctx.accounts.vault.key(),
                &ctx.accounts.bettor.key(),
                payout,
            ),
            &[
                ctx.accounts.vault.to_account_info(),
                ctx.accounts.bettor.to_account_info(),
                ctx.accounts.system_program.to_account_info(),
            ],
            &[vault_seeds],
        )?;

        // Mark as claimed
        bet.claimed = true;

        msg!(
            "Winnings claimed: {} lamports for bet_index {}",
            payout,
            bet_index
        );

        emit!(WinningsClaimed {
            game: game.key(),
            game_id: game.game_id,
            bettor: ctx.accounts.bettor.key(),
            bet_amount: bet.amount,
            payout,
        });

        Ok(())
    }

    /// Cancel a game (authority only)
    pub fn cancel_game(ctx: Context<CancelGame>) -> Result<()> {
        let game = &mut ctx.accounts.game;
        let clock = Clock::get()?;

        // Can cancel from BettingOpen or BettingLocked, not after resolved
        require!(
            game.status != GameStatus::Resolved && game.status != GameStatus::Cancelled,
            BettingError::GameAlreadyResolved
        );

        game.status = GameStatus::Cancelled;

        let game_key = game.key();
        let game_id = game.game_id;
        let player1_pool = game.player1_pool;
        let player2_pool = game.player2_pool;
        let player3_pool = game.player3_pool;
        let player4_pool = game.player4_pool;
        let cancelled_at = clock.unix_timestamp;

        msg!("Game {:?} cancelled. Refunds available.", game_id);

        emit!(GameCancelled {
            game: game_key,
            game_id,
            player1_pool,
            player2_pool,
            player3_pool,
            player4_pool,
            cancelled_at,
        });

        Ok(())
    }

    /// Claim refund for cancelled game
    pub fn claim_refund(ctx: Context<ClaimRefund>, bet_index: u32) -> Result<()> {
        let game = &ctx.accounts.game;
        let bet = &mut ctx.accounts.bet;

        // Validate bet_index matches the bet account
        require!(bet.bet_index == bet_index, BettingError::InvalidBetIndex);

        // Validate game is cancelled
        require!(
            game.status == GameStatus::Cancelled,
            BettingError::GameInProgress
        );

        // Check if already claimed
        require!(!bet.claimed, BettingError::AlreadyClaimed);

        let refund_amount = bet.amount;

        // Verify vault has sufficient balance
        let vault_balance = ctx.accounts.vault.lamports();
        require!(vault_balance >= refund_amount, BettingError::InsufficientFunds);

        // Transfer lamports from vault to bettor using PDA signer seeds
        let game_key = game.key();
        let vault_bump = game.vault_bump;
        let vault_seeds: &[&[u8]] = &[
            VAULT_SEED,
            game_key.as_ref(),
            &[vault_bump],
        ];

        // Use invoke_signed to transfer from PDA
        anchor_lang::solana_program::program::invoke_signed(
            &anchor_lang::solana_program::system_instruction::transfer(
                &ctx.accounts.vault.key(),
                &ctx.accounts.bettor.key(),
                refund_amount,
            ),
            &[
                ctx.accounts.vault.to_account_info(),
                ctx.accounts.bettor.to_account_info(),
                ctx.accounts.system_program.to_account_info(),
            ],
            &[vault_seeds],
        )?;

        bet.claimed = true;

        msg!("Refund claimed: {} lamports", refund_amount);

        emit!(RefundClaimed {
            game: game.key(),
            game_id: game.game_id,
            bettor: ctx.accounts.bettor.key(),
            amount: refund_amount,
        });

        Ok(())
    }

    /// Close a bet account and reclaim rent
    /// Can only be called after game is resolved or cancelled
    /// For resolved games: losers can close, winners must claim first
    /// For cancelled games: must claim refund first
    pub fn close_bet(ctx: Context<CloseBet>, bet_index: u32) -> Result<()> {
        let game = &ctx.accounts.game;
        let bet = &ctx.accounts.bet;

        // Validate bet_index matches
        require!(bet.bet_index == bet_index, BettingError::InvalidBetIndex);

        // Game must be resolved or cancelled
        require!(
            game.status == GameStatus::Resolved || game.status == GameStatus::Cancelled,
            BettingError::GameInProgress
        );

        // For resolved games
        if game.status == GameStatus::Resolved {
            // If this bet won, it must be claimed first
            if bet.player == game.winner {
                require!(bet.claimed, BettingError::MustClaimFirst);
            }
            // Losers can close without claiming (nothing to claim)
        }

        // For cancelled games, refund must be claimed first
        if game.status == GameStatus::Cancelled {
            require!(bet.claimed, BettingError::MustClaimFirst);
        }

        // Account will be closed automatically by Anchor's close constraint
        msg!("Bet account closed for bet_index {}", bet_index);

        emit!(BetClosed {
            game: game.key(),
            game_id: game.game_id,
            bettor: ctx.accounts.bettor.key(),
            bet_index,
        });

        Ok(())
    }

    /// Withdraw accumulated fees (authority/owner only)
    pub fn withdraw_fees(ctx: Context<WithdrawFees>, amount: u64) -> Result<()> {
        let fee_vault_account = &mut ctx.accounts.fee_vault_account;
        
        // Calculate available balance (what's in the PDA minus rent-exempt minimum)
        let fee_vault_pda_balance = ctx.accounts.fee_vault_pda.lamports();
        let rent = Rent::get()?;
        let min_balance = rent.minimum_balance(0); // PDA with no data needs minimum rent
        
        let available_balance = fee_vault_pda_balance
            .checked_sub(min_balance)
            .unwrap_or(0);

        // Validate withdrawal amount
        require!(amount > 0, BettingError::InvalidAmount);
        require!(amount <= available_balance, BettingError::InsufficientFunds);

        // Get the bump for fee vault funds PDA
        let fee_vault_funds_bump = ctx.bumps.fee_vault_pda;
        let fee_vault_seeds: &[&[u8]] = &[
            FEE_VAULT_SEED,
            b"funds",
            &[fee_vault_funds_bump],
        ];

        // Use invoke_signed to transfer from fee vault PDA
        anchor_lang::solana_program::program::invoke_signed(
            &anchor_lang::solana_program::system_instruction::transfer(
                &ctx.accounts.fee_vault_pda.key(),
                &ctx.accounts.authority.key(),
                amount,
            ),
            &[
                ctx.accounts.fee_vault_pda.to_account_info(),
                ctx.accounts.authority.to_account_info(),
                ctx.accounts.system_program.to_account_info(),
            ],
            &[fee_vault_seeds],
        )?;

        // Update tracking
        fee_vault_account.total_withdrawn = fee_vault_account.total_withdrawn
            .checked_add(amount)
            .ok_or(BettingError::Overflow)?;

        msg!(
            "Fees withdrawn: {} lamports. Total collected: {}, Total withdrawn: {}",
            amount,
            fee_vault_account.total_collected,
            fee_vault_account.total_withdrawn
        );

        emit!(FeesWithdrawn {
            fee_vault: fee_vault_account.key(),
            authority: ctx.accounts.authority.key(),
            amount,
            total_collected: fee_vault_account.total_collected,
            total_withdrawn: fee_vault_account.total_withdrawn,
        });

        Ok(())
    }
}

// ============================================================================
// Account Structs
// ============================================================================

#[derive(Accounts)]
pub struct InitializeFeeVault<'info> {
    #[account(mut)]
    pub authority: Signer<'info>,

    #[account(
        init,
        payer = authority,
        space = FeeVault::LEN,
        seeds = [FEE_VAULT_SEED],
        bump
    )]
    pub fee_vault: Account<'info, FeeVault>,

    pub system_program: Program<'info, System>,
}

#[derive(Accounts)]
#[instruction(game_id: [u8; 16])]
pub struct CreateGame<'info> {
    #[account(mut)]
    pub authority: Signer<'info>,

    #[account(
        init,
        payer = authority,
        space = Game::LEN,
        seeds = [GAME_SEED, game_id.as_ref()],
        bump
    )]
    pub game: Account<'info, Game>,

    /// CHECK: This is a PDA that will hold the bet funds
    #[account(
        seeds = [VAULT_SEED, game.key().as_ref()],
        bump
    )]
    pub vault: AccountInfo<'info>,

    pub system_program: Program<'info, System>,
}

#[derive(Accounts)]
#[instruction(player: u8, amount: u64, bet_index: u32)]
pub struct PlaceBet<'info> {
    #[account(mut)]
    pub bettor: Signer<'info>,

    #[account(
        mut,
        seeds = [GAME_SEED, game.game_id.as_ref()],
        bump = game.bump
    )]
    pub game: Account<'info, Game>,

    #[account(
        init,
        payer = bettor,
        space = Bet::LEN,
        seeds = [BET_SEED, game.key().as_ref(), &bet_index.to_le_bytes()],
        bump
    )]
    pub bet: Account<'info, Bet>,

    /// CHECK: PDA vault that holds the game funds
    #[account(
        mut,
        seeds = [VAULT_SEED, game.key().as_ref()],
        bump = game.vault_bump
    )]
    pub vault: AccountInfo<'info>,

    pub system_program: Program<'info, System>,
}

#[derive(Accounts)]
pub struct LockBetting<'info> {
    #[account(mut)]
    pub authority: Signer<'info>,

    #[account(
        mut,
        seeds = [GAME_SEED, game.game_id.as_ref()],
        bump = game.bump,
        has_one = authority @ BettingError::UnauthorizedAuthority
    )]
    pub game: Account<'info, Game>,
}

#[derive(Accounts)]
pub struct ResolveGame<'info> {
    #[account(mut)]
    pub authority: Signer<'info>,

    #[account(
        mut,
        seeds = [GAME_SEED, game.game_id.as_ref()],
        bump = game.bump,
        has_one = authority @ BettingError::UnauthorizedAuthority
    )]
    pub game: Account<'info, Game>,

    /// CHECK: PDA vault that holds the game funds
    #[account(
        mut,
        seeds = [VAULT_SEED, game.key().as_ref()],
        bump = game.vault_bump
    )]
    pub vault: AccountInfo<'info>,

    /// Fee vault account (tracks total fees)
    #[account(
        mut,
        seeds = [FEE_VAULT_SEED],
        bump = fee_vault_account.bump
    )]
    pub fee_vault_account: Account<'info, FeeVault>,

    /// CHECK: PDA that holds the actual fee lamports
    #[account(
        mut,
        seeds = [FEE_VAULT_SEED, b"funds"],
        bump
    )]
    pub fee_vault_pda: AccountInfo<'info>,

    pub system_program: Program<'info, System>,
}

#[derive(Accounts)]
#[instruction(bet_index: u32)]
pub struct ClaimWinnings<'info> {
    #[account(mut)]
    pub bettor: Signer<'info>,

    #[account(
        seeds = [GAME_SEED, game.game_id.as_ref()],
        bump = game.bump
    )]
    pub game: Account<'info, Game>,

    #[account(
        mut,
        seeds = [BET_SEED, game.key().as_ref(), &bet_index.to_le_bytes()],
        bump = bet.bump,
        has_one = bettor,
        has_one = game
    )]
    pub bet: Account<'info, Bet>,

    /// CHECK: PDA vault that holds the funds
    #[account(
        mut,
        seeds = [VAULT_SEED, game.key().as_ref()],
        bump = game.vault_bump
    )]
    pub vault: AccountInfo<'info>,

    pub system_program: Program<'info, System>,
}

#[derive(Accounts)]
pub struct CancelGame<'info> {
    #[account(mut)]
    pub authority: Signer<'info>,

    #[account(
        mut,
        seeds = [GAME_SEED, game.game_id.as_ref()],
        bump = game.bump,
        has_one = authority @ BettingError::UnauthorizedAuthority
    )]
    pub game: Account<'info, Game>,
}

#[derive(Accounts)]
#[instruction(bet_index: u32)]
pub struct ClaimRefund<'info> {
    #[account(mut)]
    pub bettor: Signer<'info>,

    #[account(
        seeds = [GAME_SEED, game.game_id.as_ref()],
        bump = game.bump
    )]
    pub game: Account<'info, Game>,

    #[account(
        mut,
        seeds = [BET_SEED, game.key().as_ref(), &bet_index.to_le_bytes()],
        bump = bet.bump,
        has_one = bettor,
        has_one = game
    )]
    pub bet: Account<'info, Bet>,

    /// CHECK: PDA vault
    #[account(
        mut,
        seeds = [VAULT_SEED, game.key().as_ref()],
        bump = game.vault_bump
    )]
    pub vault: AccountInfo<'info>,

    pub system_program: Program<'info, System>,
}

#[derive(Accounts)]
#[instruction(bet_index: u32)]
pub struct CloseBet<'info> {
    #[account(mut)]
    pub bettor: Signer<'info>,

    #[account(
        seeds = [GAME_SEED, game.game_id.as_ref()],
        bump = game.bump
    )]
    pub game: Account<'info, Game>,

    #[account(
        mut,
        close = bettor,
        seeds = [BET_SEED, game.key().as_ref(), &bet_index.to_le_bytes()],
        bump = bet.bump,
        has_one = bettor,
        has_one = game
    )]
    pub bet: Account<'info, Bet>,
}

#[derive(Accounts)]
pub struct WithdrawFees<'info> {
    #[account(mut)]
    pub authority: Signer<'info>,

    #[account(
        mut,
        seeds = [FEE_VAULT_SEED],
        bump = fee_vault_account.bump,
        has_one = authority @ BettingError::UnauthorizedAuthority
    )]
    pub fee_vault_account: Account<'info, FeeVault>,

    /// CHECK: PDA that holds the actual fee lamports
    #[account(
        mut,
        seeds = [FEE_VAULT_SEED, b"funds"],
        bump
    )]
    pub fee_vault_pda: AccountInfo<'info>,

    pub system_program: Program<'info, System>,
}

// ============================================================================
// Events
// ============================================================================

#[event]
pub struct FeeVaultInitialized {
    pub fee_vault: Pubkey,
    pub authority: Pubkey,
}

#[event]
pub struct GameCreated {
    pub game: Pubkey,
    pub game_id: [u8; 16],
    pub authority: Pubkey,
    pub created_at: i64,
    pub player1_odds: u32,
    pub player2_odds: u32,
    pub player3_odds: u32,
    pub player4_odds: u32,
}

#[event]
pub struct BetPlaced {
    pub game: Pubkey,
    pub game_id: [u8; 16],
    pub bettor: Pubkey,
    pub player: u8,
    pub amount: u64,
    pub bet_index: u32,
    pub player1_pool: u64,
    pub player2_pool: u64,
    pub player3_pool: u64,
    pub player4_pool: u64,
    pub player1_odds: u32,
    pub player2_odds: u32,
    pub player3_odds: u32,
    pub player4_odds: u32,
    pub total_bets: u32,
    pub total_pool: u64,
    pub placed_at: i64,
}

#[event]
pub struct BettingLocked {
    pub game: Pubkey,
    pub game_id: [u8; 16],
    pub player1_pool: u64,
    pub player2_pool: u64,
    pub player3_pool: u64,
    pub player4_pool: u64,
    pub player1_odds: u32,
    pub player2_odds: u32,
    pub player3_odds: u32,
    pub player4_odds: u32,
    pub locked_at: i64,
}

#[event]
pub struct GameResolved {
    pub game: Pubkey,
    pub game_id: [u8; 16],
    pub winner: u8,
    pub player1_pool: u64,
    pub player2_pool: u64,
    pub player3_pool: u64,
    pub player4_pool: u64,
    pub player1_odds: u32,
    pub player2_odds: u32,
    pub player3_odds: u32,
    pub player4_odds: u32,
    pub fee_collected: u64,
    pub resolved_at: i64,
}

#[event]
pub struct WinningsClaimed {
    pub game: Pubkey,
    pub game_id: [u8; 16],
    pub bettor: Pubkey,
    pub bet_amount: u64,
    pub payout: u64,
}

#[event]
pub struct GameCancelled {
    pub game: Pubkey,
    pub game_id: [u8; 16],
    pub player1_pool: u64,
    pub player2_pool: u64,
    pub player3_pool: u64,
    pub player4_pool: u64,
    pub cancelled_at: i64,
}

#[event]
pub struct RefundClaimed {
    pub game: Pubkey,
    pub game_id: [u8; 16],
    pub bettor: Pubkey,
    pub amount: u64,
}

#[event]
pub struct BetClosed {
    pub game: Pubkey,
    pub game_id: [u8; 16],
    pub bettor: Pubkey,
    pub bet_index: u32,
}

#[event]
pub struct FeesWithdrawn {
    pub fee_vault: Pubkey,
    pub authority: Pubkey,
    pub amount: u64,
    pub total_collected: u64,
    pub total_withdrawn: u64,
}
