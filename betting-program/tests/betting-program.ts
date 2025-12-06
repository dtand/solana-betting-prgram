import * as anchor from "@coral-xyz/anchor";
import { Program } from "@coral-xyz/anchor";
import { PublicKey, Keypair, LAMPORTS_PER_SOL, SystemProgram } from "@solana/web3.js";
import { BettingProgram } from "../target/types/betting_program";
import { expect } from "chai";
import { v4 as uuidv4, parse as uuidParse } from "uuid";

describe("betting-program", () => {
  // Configure the client to use the local cluster.
  const provider = anchor.AnchorProvider.env();
  anchor.setProvider(provider);

  const program = anchor.workspace.bettingProgram as Program<BettingProgram>;

  // Test accounts
  const authority = provider.wallet;
  const bettor1 = Keypair.generate();
  const bettor2 = Keypair.generate();

  // Game ID for testing - UUID as 16-byte array
  const gameIdString = uuidv4();
  const gameId = Array.from(uuidParse(gameIdString));

  // Seeds
  const GAME_SEED = Buffer.from("game");
  const BET_SEED = Buffer.from("bet");
  const VAULT_SEED = Buffer.from("vault");
  const FEE_VAULT_SEED = Buffer.from("fee_vault");

  // Helper to get PDAs
  function getGamePDA(gid: number[]): PublicKey {
    const [pda] = PublicKey.findProgramAddressSync(
      [GAME_SEED, Buffer.from(gid)],
      program.programId
    );
    return pda;
  }

  function getBetPDA(gamePDA: PublicKey, bettor: PublicKey): PublicKey {
    const [pda] = PublicKey.findProgramAddressSync(
      [BET_SEED, gamePDA.toBuffer(), bettor.toBuffer()],
      program.programId
    );
    return pda;
  }

  function getVaultPDA(gamePDA: PublicKey): PublicKey {
    const [pda] = PublicKey.findProgramAddressSync(
      [VAULT_SEED, gamePDA.toBuffer()],
      program.programId
    );
    return pda;
  }

  function getFeeVaultAccountPDA(): PublicKey {
    const [pda] = PublicKey.findProgramAddressSync(
      [FEE_VAULT_SEED],
      program.programId
    );
    return pda;
  }

  function getFeeVaultFundsPDA(): PublicKey {
    const [pda] = PublicKey.findProgramAddressSync(
      [FEE_VAULT_SEED, Buffer.from("funds")],
      program.programId
    );
    return pda;
  }

  // Setup: Airdrop SOL to test accounts
  before(async () => {
    // Airdrop to bettors
    const airdrop1 = await provider.connection.requestAirdrop(
      bettor1.publicKey,
      2 * LAMPORTS_PER_SOL
    );
    await provider.connection.confirmTransaction(airdrop1);

    const airdrop2 = await provider.connection.requestAirdrop(
      bettor2.publicKey,
      2 * LAMPORTS_PER_SOL
    );
    await provider.connection.confirmTransaction(airdrop2);
  });

  it("Creates a new game", async () => {
    const gamePDA = getGamePDA(gameId);
    const vaultPDA = getVaultPDA(gamePDA);

    const tx = await program.methods
      .createGame(gameId)
      .accountsStrict({
        authority: authority.publicKey,
        game: gamePDA,
        vault: vaultPDA,
        systemProgram: SystemProgram.programId,
      })
      .rpc();

    console.log("Create game tx:", tx);
    console.log("Game ID (UUID):", gameIdString);

    // Fetch and verify game state
    const game = await program.account.game.fetch(gamePDA);
    expect(game.gameId).to.deep.equal(gameId);
    expect(game.authority.toString()).to.equal(authority.publicKey.toString());
    expect(game.player1Pool.toNumber()).to.equal(0);
    expect(game.player2Pool.toNumber()).to.equal(0);
    expect(game.status).to.deep.equal({ bettingOpen: {} });
  });

  it("Bettor 1 places a bet on player 1", async () => {
    const gamePDA = getGamePDA(gameId);
    const betPDA = getBetPDA(gamePDA, bettor1.publicKey);
    const vaultPDA = getVaultPDA(gamePDA);
    const feeVaultAccountPDA = getFeeVaultAccountPDA();
    const feeVaultFundsPDA = getFeeVaultFundsPDA();

    const betAmount = new anchor.BN(0.1 * LAMPORTS_PER_SOL); // 0.1 SOL

    const tx = await program.methods
      .placeBet(1, betAmount)
      .accountsStrict({
        bettor: bettor1.publicKey,
        game: gamePDA,
        bet: betPDA,
        vault: vaultPDA,
        feeVaultAccount: feeVaultAccountPDA,
        feeVaultPda: feeVaultFundsPDA,
        systemProgram: SystemProgram.programId,
      })
      .signers([bettor1])
      .rpc();

    console.log("Place bet tx:", tx);

    // Verify bet (amount stored is net after fee)
    const bet = await program.account.bet.fetch(betPDA);
    expect(bet.player).to.equal(1);
    expect(bet.claimed).to.equal(false);

    // Verify game pools updated (pool contains net amount after 2.5% fee)
    const game = await program.account.game.fetch(gamePDA);
    // Net amount = 0.1 SOL * 0.975 = 0.0975 SOL
    const expectedNetAmount = Math.floor(0.1 * LAMPORTS_PER_SOL * 0.975);
    expect(game.player1Pool.toNumber()).to.be.closeTo(expectedNetAmount, 1);
    expect(game.player2Pool.toNumber()).to.equal(0);
  });

  it("Bettor 2 places a bet on player 2", async () => {
    const gamePDA = getGamePDA(gameId);
    const betPDA = getBetPDA(gamePDA, bettor2.publicKey);
    const vaultPDA = getVaultPDA(gamePDA);
    const feeVaultAccountPDA = getFeeVaultAccountPDA();
    const feeVaultFundsPDA = getFeeVaultFundsPDA();

    const betAmount = new anchor.BN(0.2 * LAMPORTS_PER_SOL); // 0.2 SOL

    const tx = await program.methods
      .placeBet(2, betAmount)
      .accountsStrict({
        bettor: bettor2.publicKey,
        game: gamePDA,
        bet: betPDA,
        vault: vaultPDA,
        feeVaultAccount: feeVaultAccountPDA,
        feeVaultPda: feeVaultFundsPDA,
        systemProgram: SystemProgram.programId,
      })
      .signers([bettor2])
      .rpc();

    console.log("Place bet tx:", tx);

    // Verify game pools updated (amounts are net after 2.5% fee)
    const game = await program.account.game.fetch(gamePDA);
    const expectedNet1 = Math.floor(0.1 * LAMPORTS_PER_SOL * 0.975);
    const expectedNet2 = Math.floor(0.2 * LAMPORTS_PER_SOL * 0.975);
    expect(game.player1Pool.toNumber()).to.be.closeTo(expectedNet1, 1);
    expect(game.player2Pool.toNumber()).to.be.closeTo(expectedNet2, 1);
  });

  it("Authority locks betting", async () => {
    const gamePDA = getGamePDA(gameId);

    const tx = await program.methods
      .lockBetting()
      .accountsStrict({
        authority: authority.publicKey,
        game: gamePDA,
      })
      .rpc();

    console.log("Lock betting tx:", tx);

    const game = await program.account.game.fetch(gamePDA);
    expect(game.status).to.deep.equal({ bettingLocked: {} });
  });

  it("Authority resolves game - Player 1 wins", async () => {
    const gamePDA = getGamePDA(gameId);

    const tx = await program.methods
      .resolveGame(1) // Player 1 wins
      .accountsStrict({
        authority: authority.publicKey,
        game: gamePDA,
      })
      .rpc();

    console.log("Resolve game tx:", tx);

    const game = await program.account.game.fetch(gamePDA);
    expect(game.status).to.deep.equal({ resolved: {} });
    expect(game.winner).to.equal(1);
  });

  it("Winner (Bettor 1) claims winnings", async () => {
    const gamePDA = getGamePDA(gameId);
    const betPDA = getBetPDA(gamePDA, bettor1.publicKey);
    const vaultPDA = getVaultPDA(gamePDA);

    const balanceBefore = await provider.connection.getBalance(bettor1.publicKey);

    const tx = await program.methods
      .claimWinnings()
      .accountsStrict({
        bettor: bettor1.publicKey,
        game: gamePDA,
        bet: betPDA,
        vault: vaultPDA,
        systemProgram: SystemProgram.programId,
      })
      .signers([bettor1])
      .rpc();

    console.log("Claim winnings tx:", tx);

    const balanceAfter = await provider.connection.getBalance(bettor1.publicKey);
    console.log(
      "Balance change:",
      (balanceAfter - balanceBefore) / LAMPORTS_PER_SOL,
      "SOL"
    );

    // Verify bet marked as claimed
    const bet = await program.account.bet.fetch(betPDA);
    expect(bet.claimed).to.equal(true);

    // Winner should receive more than they bet (0.1 SOL bet, total pool is 0.3 SOL)
    // Expected: 0.3 SOL * (1 - 0.02 fee) = ~0.294 SOL payout
    expect(balanceAfter).to.be.greaterThan(balanceBefore);
  });

  it("Loser (Bettor 2) cannot claim winnings", async () => {
    const gamePDA = getGamePDA(gameId);
    const betPDA = getBetPDA(gamePDA, bettor2.publicKey);
    const vaultPDA = getVaultPDA(gamePDA);

    try {
      await program.methods
        .claimWinnings()
        .accountsStrict({
          bettor: bettor2.publicKey,
          game: gamePDA,
          bet: betPDA,
          vault: vaultPDA,
          systemProgram: SystemProgram.programId,
        })
        .signers([bettor2])
        .rpc();

      expect.fail("Should have thrown error");
    } catch (err: any) {
      expect(err.message).to.include("NoWinnings");
    }
  });
});
