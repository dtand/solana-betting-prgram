use anchor_lang::prelude::*;

#[error_code]
pub enum BettingError {
    #[msg("Game is not in betting phase")]
    BettingNotOpen,

    #[msg("Betting is already closed for this game")]
    BettingClosed,

    #[msg("Game has already been resolved")]
    GameAlreadyResolved,

    #[msg("Invalid player selection (must be 1, 2, 3, or 4)")]
    InvalidPlayer,

    #[msg("Bet amount is below minimum")]
    BetTooSmall,

    #[msg("Bet amount exceeds maximum")]
    BetTooLarge,

    #[msg("Insufficient funds for bet")]
    InsufficientFunds,

    #[msg("Only the game authority can perform this action")]
    UnauthorizedAuthority,

    #[msg("Game is still in progress")]
    GameInProgress,

    #[msg("No bets placed on this game")]
    NoBetsPlaced,

    #[msg("Winnings already claimed")]
    AlreadyClaimed,

    #[msg("No winnings to claim (bet lost)")]
    NoWinnings,

    #[msg("Arithmetic overflow")]
    Overflow,

    #[msg("Invalid amount specified")]
    InvalidAmount,

    #[msg("Invalid bet index")]
    InvalidBetIndex,

    #[msg("Winner has no bets - all bets will be refunded")]
    WinnerHasNoBets,

    #[msg("Must claim winnings or refund before closing bet account")]
    MustClaimFirst,
}
