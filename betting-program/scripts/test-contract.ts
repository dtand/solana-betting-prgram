import {
  Connection,
  Keypair,
  PublicKey,
  SystemProgram,
  Transaction,
  TransactionInstruction,
  LAMPORTS_PER_SOL,
} from "@solana/web3.js";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import { v4 as uuidv4 } from "uuid";
import { parse as uuidParse } from "uuid";

// Your deployed program ID
const PROGRAM_ID = new PublicKey("68NshzXWGC1X4Qa4eKzUHgqkHMXueAgo6RwsA1tu8G73");

// Instruction discriminators from IDL (target/idl/betting_program.json)
const DISCRIMINATORS = {
  createGame: Buffer.from([124, 69, 75, 66, 184, 220, 72, 206]),
  placeBet: Buffer.from([222, 62, 67, 220, 63, 166, 126, 33]),
  lockBetting: Buffer.from([9, 125, 7, 62, 99, 72, 131, 204]),
  resolveGame: Buffer.from([25, 119, 183, 229, 196, 69, 169, 79]),
  cancelGame: Buffer.from([121, 194, 154, 118, 103, 235, 149, 52]),
  claimWinnings: Buffer.from([161, 215, 24, 59, 14, 236, 242, 221]),
  claimRefund: Buffer.from([15, 16, 30, 161, 255, 228, 97, 60]),
  closeBet: Buffer.from([185, 206, 13, 184, 176, 108, 140, 107]),
  initializeFeeVault: Buffer.from([185, 140, 228, 234, 79, 203, 252, 50]),
  withdrawFees: Buffer.from([198, 212, 171, 109, 144, 215, 174, 89]),
};

// Helper to convert UUID string to bytes
function uuidToBytes(uuid: string): Uint8Array {
  return Uint8Array.from(uuidParse(uuid));
}

// Helper to derive PDAs
function getGamePDA(gameId: Uint8Array): [PublicKey, number] {
  return PublicKey.findProgramAddressSync(
    [Buffer.from("game"), Buffer.from(gameId)],
    PROGRAM_ID
  );
}

function getVaultPDA(gamePDA: PublicKey): [PublicKey, number] {
  return PublicKey.findProgramAddressSync(
    [Buffer.from("vault"), gamePDA.toBuffer()],
    PROGRAM_ID
  );
}

// Updated: Bet PDA now uses bet_index instead of bettor pubkey
function getBetPDA(gamePDA: PublicKey, betIndex: number): [PublicKey, number] {
  const betIndexBuffer = Buffer.alloc(4);
  betIndexBuffer.writeUInt32LE(betIndex);
  return PublicKey.findProgramAddressSync(
    [Buffer.from("bet"), gamePDA.toBuffer(), betIndexBuffer],
    PROGRAM_ID
  );
}

function getFeeVaultAccountPDA(): [PublicKey, number] {
  return PublicKey.findProgramAddressSync(
    [Buffer.from("fee_vault")],
    PROGRAM_ID
  );
}

function getFeeVaultFundsPDA(): [PublicKey, number] {
  return PublicKey.findProgramAddressSync(
    [Buffer.from("fee_vault"), Buffer.from("funds")],
    PROGRAM_ID
  );
}

async function main() {
  const RPC_URL = "https://api.devnet.solana.com";
  const WALLET_PATH = path.join(os.homedir(), ".config", "solana", "id.json");

  // Load authority wallet
  const authority = Keypair.fromSecretKey(
    Uint8Array.from(JSON.parse(fs.readFileSync(WALLET_PATH, "utf-8")))
  );

  const connection = new Connection(RPC_URL, "confirmed");

  console.log("=".repeat(60));
  console.log("SOLANA BETTING CONTRACT TEST");
  console.log("=".repeat(60));
  console.log("Program ID:", PROGRAM_ID.toString());
  console.log("Authority:", authority.publicKey.toString());

  const balance = await connection.getBalance(authority.publicKey);
  console.log("Authority Balance:", balance / LAMPORTS_PER_SOL, "SOL");
  console.log("=".repeat(60));

  // Generate a test game ID
  const gameId = uuidv4();
  const gameIdBytes = uuidToBytes(gameId);
  console.log("\n📋 Test Game ID:", gameId);

  // Derive PDAs
  const [gamePDA] = getGamePDA(gameIdBytes);
  const [vaultPDA] = getVaultPDA(gamePDA);
  const [feeVaultAccountPDA] = getFeeVaultAccountPDA();
  const [feeVaultFundsPDA] = getFeeVaultFundsPDA();

  console.log("Game PDA:", gamePDA.toString());
  console.log("Vault PDA:", vaultPDA.toString());
  console.log("Fee Vault Account PDA:", feeVaultAccountPDA.toString());
  console.log("Fee Vault Funds PDA:", feeVaultFundsPDA.toString());

  // ============================================
  // TEST 1: Create Game
  // ============================================
  console.log("\n" + "=".repeat(60));
  console.log("TEST 1: Create Game");
  console.log("=".repeat(60));

  try {
    // Build create_game instruction data
    // discriminator (8) + game_id (16) = 24 bytes
    const createGameData = Buffer.alloc(24);
    DISCRIMINATORS.createGame.copy(createGameData, 0);
    Buffer.from(gameIdBytes).copy(createGameData, 8);

    const createGameIx = new TransactionInstruction({
      programId: PROGRAM_ID,
      keys: [
        { pubkey: authority.publicKey, isSigner: true, isWritable: true },
        { pubkey: gamePDA, isSigner: false, isWritable: true },
        { pubkey: vaultPDA, isSigner: false, isWritable: true },
        { pubkey: SystemProgram.programId, isSigner: false, isWritable: false },
      ],
      data: createGameData,
    });

    const tx1 = new Transaction().add(createGameIx);
    tx1.feePayer = authority.publicKey;
    tx1.recentBlockhash = (await connection.getLatestBlockhash()).blockhash;
    tx1.sign(authority);

    const sig1 = await connection.sendRawTransaction(tx1.serialize());
    await connection.confirmTransaction(sig1, "confirmed");

    console.log("✅ Game created successfully!");
    console.log("   Transaction:", sig1);
    console.log("   Explorer: https://explorer.solana.com/tx/" + sig1 + "?cluster=devnet");

    // Fetch and display game account
    const gameAccount = await connection.getAccountInfo(gamePDA);
    console.log("   Game account size:", gameAccount?.data.length, "bytes");
  } catch (error: any) {
    console.log("❌ Create game failed:", error.message);
    if (error.logs) {
      console.log("   Logs:", error.logs);
    }
  }

  // ============================================
  // TEST 2: Place Bet on Player 1
  // ============================================
  console.log("\n" + "=".repeat(60));
  console.log("TEST 2a: Place Bet (0.1 SOL on Player 1)");
  console.log("=".repeat(60));

  const betIndex1 = 0; // First bet for this game

  try {
    const betAmount = 0.1 * LAMPORTS_PER_SOL; // 0.1 SOL
    const playerNumber = 1;

    const [betPDA1] = getBetPDA(gamePDA, betIndex1);
    console.log("Bet PDA:", betPDA1.toString());
    console.log("Bet Index:", betIndex1);

    // Build place_bet instruction data
    // discriminator (8) + player_number (1) + amount (8) + bet_index (4) = 21 bytes
    const placeBetData = Buffer.alloc(21);
    DISCRIMINATORS.placeBet.copy(placeBetData, 0);
    placeBetData.writeUInt8(playerNumber, 8);
    placeBetData.writeBigUInt64LE(BigInt(betAmount), 9);
    placeBetData.writeUInt32LE(betIndex1, 17);

    const placeBetIx = new TransactionInstruction({
      programId: PROGRAM_ID,
      keys: [
        { pubkey: authority.publicKey, isSigner: true, isWritable: true },   // bettor
        { pubkey: gamePDA, isSigner: false, isWritable: true },               // game
        { pubkey: betPDA1, isSigner: false, isWritable: true },               // bet
        { pubkey: vaultPDA, isSigner: false, isWritable: true },              // vault
        { pubkey: SystemProgram.programId, isSigner: false, isWritable: false }, // system_program
      ],
      data: placeBetData,
    });

    const tx2a = new Transaction().add(placeBetIx);
    tx2a.feePayer = authority.publicKey;
    tx2a.recentBlockhash = (await connection.getLatestBlockhash()).blockhash;
    tx2a.sign(authority);

    const sig2a = await connection.sendRawTransaction(tx2a.serialize());
    await connection.confirmTransaction(sig2a, "confirmed");

    console.log("✅ Bet placed successfully!");
    console.log("   Amount:", betAmount / LAMPORTS_PER_SOL, "SOL");
    console.log("   Player:", playerNumber);
    console.log("   Transaction:", sig2a);
    console.log("   Explorer: https://explorer.solana.com/tx/" + sig2a + "?cluster=devnet");
  } catch (error: any) {
    console.log("❌ Place bet failed:", error.message);
    if (error.logs) {
      console.log("   Logs:", error.logs);
    }
  }

  // ============================================
  // TEST 2b: Place Bet on Player 2
  // ============================================
  console.log("\n" + "=".repeat(60));
  console.log("TEST 2b: Place Bet (0.1 SOL on Player 2)");
  console.log("=".repeat(60));

  const betIndex2 = 1; // Second bet for this game

  try {
    const betAmount = 0.1 * LAMPORTS_PER_SOL; // 0.1 SOL
    const playerNumber = 2;

    const [betPDA2] = getBetPDA(gamePDA, betIndex2);
    console.log("Bet PDA:", betPDA2.toString());
    console.log("Bet Index:", betIndex2);

    // Build place_bet instruction data
    const placeBetData = Buffer.alloc(21);
    DISCRIMINATORS.placeBet.copy(placeBetData, 0);
    placeBetData.writeUInt8(playerNumber, 8);
    placeBetData.writeBigUInt64LE(BigInt(betAmount), 9);
    placeBetData.writeUInt32LE(betIndex2, 17);

    const placeBetIx = new TransactionInstruction({
      programId: PROGRAM_ID,
      keys: [
        { pubkey: authority.publicKey, isSigner: true, isWritable: true },   // bettor
        { pubkey: gamePDA, isSigner: false, isWritable: true },               // game
        { pubkey: betPDA2, isSigner: false, isWritable: true },               // bet
        { pubkey: vaultPDA, isSigner: false, isWritable: true },              // vault
        { pubkey: SystemProgram.programId, isSigner: false, isWritable: false }, // system_program
      ],
      data: placeBetData,
    });

    const tx2b = new Transaction().add(placeBetIx);
    tx2b.feePayer = authority.publicKey;
    tx2b.recentBlockhash = (await connection.getLatestBlockhash()).blockhash;
    tx2b.sign(authority);

    const sig2b = await connection.sendRawTransaction(tx2b.serialize());
    await connection.confirmTransaction(sig2b, "confirmed");

    console.log("✅ Bet placed successfully!");
    console.log("   Amount:", betAmount / LAMPORTS_PER_SOL, "SOL");
    console.log("   Player:", playerNumber);
    console.log("   Transaction:", sig2b);
    console.log("   Explorer: https://explorer.solana.com/tx/" + sig2b + "?cluster=devnet");
  } catch (error: any) {
    console.log("❌ Place bet failed:", error.message);
    if (error.logs) {
      console.log("   Logs:", error.logs);
    }
  }

  // Show vault balance after bets
  const vaultBalanceAfterBets = await connection.getBalance(vaultPDA);
  console.log("\n💰 Vault balance after bets:", vaultBalanceAfterBets / LAMPORTS_PER_SOL, "SOL");

  // ============================================
  // TEST 3: Lock Betting
  // ============================================
  console.log("\n" + "=".repeat(60));
  console.log("TEST 3: Lock Betting");
  console.log("=".repeat(60));

  try {
    const lockBettingIx = new TransactionInstruction({
      programId: PROGRAM_ID,
      keys: [
        { pubkey: authority.publicKey, isSigner: true, isWritable: false },
        { pubkey: gamePDA, isSigner: false, isWritable: true },
      ],
      data: DISCRIMINATORS.lockBetting,
    });

    const tx3 = new Transaction().add(lockBettingIx);
    tx3.feePayer = authority.publicKey;
    tx3.recentBlockhash = (await connection.getLatestBlockhash()).blockhash;
    tx3.sign(authority);

    const sig3 = await connection.sendRawTransaction(tx3.serialize());
    await connection.confirmTransaction(sig3, "confirmed");

    console.log("✅ Betting locked successfully!");
    console.log("   Transaction:", sig3);
    console.log("   Explorer: https://explorer.solana.com/tx/" + sig3 + "?cluster=devnet");
  } catch (error: any) {
    console.log("❌ Lock betting failed:", error.message);
    if (error.logs) {
      console.log("   Logs:", error.logs);
    }
  }

  // ============================================
  // TEST 4: Resolve Game (Player 1 wins)
  // ============================================
  console.log("\n" + "=".repeat(60));
  console.log("TEST 4: Resolve Game (Player 1 wins)");
  console.log("=".repeat(60));

  try {
    // Build resolve_game instruction data
    // discriminator (8) + winning_player (1) = 9 bytes
    const resolveGameData = Buffer.alloc(9);
    DISCRIMINATORS.resolveGame.copy(resolveGameData, 0);
    resolveGameData.writeUInt8(1, 8); // Player 1 wins

    const resolveGameIx = new TransactionInstruction({
      programId: PROGRAM_ID,
      keys: [
        { pubkey: authority.publicKey, isSigner: true, isWritable: false },  // authority
        { pubkey: gamePDA, isSigner: false, isWritable: true },               // game
        { pubkey: vaultPDA, isSigner: false, isWritable: true },              // vault
        { pubkey: feeVaultAccountPDA, isSigner: false, isWritable: true },    // fee_vault_account
        { pubkey: feeVaultFundsPDA, isSigner: false, isWritable: true },      // fee_vault_pda
        { pubkey: SystemProgram.programId, isSigner: false, isWritable: false }, // system_program
      ],
      data: resolveGameData,
    });

    const tx4 = new Transaction().add(resolveGameIx);
    tx4.feePayer = authority.publicKey;
    tx4.recentBlockhash = (await connection.getLatestBlockhash()).blockhash;
    tx4.sign(authority);

    const sig4 = await connection.sendRawTransaction(tx4.serialize());
    await connection.confirmTransaction(sig4, "confirmed");

    console.log("✅ Game resolved successfully!");
    console.log("   Winner: Player 1");
    console.log("   Transaction:", sig4);
    console.log("   Explorer: https://explorer.solana.com/tx/" + sig4 + "?cluster=devnet");
  } catch (error: any) {
    console.log("❌ Resolve game failed:", error.message);
    if (error.logs) {
      console.log("   Logs:", error.logs);
    }
  }

  // ============================================
  // TEST 5: Claim Winnings (for Player 1 bet - the winner)
  // ============================================
  console.log("\n" + "=".repeat(60));
  console.log("TEST 5: Claim Winnings (bet on Player 1 - winner)");
  console.log("=".repeat(60));

  try {
    const [betPDA] = getBetPDA(gamePDA, betIndex1);

    // Build claim_winnings instruction data
    // discriminator (8) + bet_index (4) = 12 bytes
    const claimWinningsData = Buffer.alloc(12);
    DISCRIMINATORS.claimWinnings.copy(claimWinningsData, 0);
    claimWinningsData.writeUInt32LE(betIndex1, 8);

    const claimWinningsIx = new TransactionInstruction({
      programId: PROGRAM_ID,
      keys: [
        { pubkey: authority.publicKey, isSigner: true, isWritable: true },   // bettor
        { pubkey: gamePDA, isSigner: false, isWritable: false },              // game
        { pubkey: betPDA, isSigner: false, isWritable: true },                // bet
        { pubkey: vaultPDA, isSigner: false, isWritable: true },              // vault
        { pubkey: SystemProgram.programId, isSigner: false, isWritable: false }, // system_program
      ],
      data: claimWinningsData,
    });

    const tx5 = new Transaction().add(claimWinningsIx);
    tx5.feePayer = authority.publicKey;
    tx5.recentBlockhash = (await connection.getLatestBlockhash()).blockhash;
    tx5.sign(authority);

    const sig5 = await connection.sendRawTransaction(tx5.serialize());
    await connection.confirmTransaction(sig5, "confirmed");

    console.log("✅ Winnings claimed successfully!");
    console.log("   Transaction:", sig5);
    console.log("   Explorer: https://explorer.solana.com/tx/" + sig5 + "?cluster=devnet");
  } catch (error: any) {
    console.log("❌ Claim winnings failed:", error.message);
    if (error.logs) {
      console.log("   Logs:", error.logs);
    }
  }

  // Show balances after claim
  const balanceAfterClaim = await connection.getBalance(authority.publicKey);
  const vaultAfterClaim = await connection.getBalance(vaultPDA);
  const feeVaultAfterClaim = await connection.getBalance(feeVaultFundsPDA);
  console.log("\n💰 Balance after claim:", balanceAfterClaim / LAMPORTS_PER_SOL, "SOL");
  console.log("💰 Vault after claim:", vaultAfterClaim / LAMPORTS_PER_SOL, "SOL");
  console.log("💰 Fee vault after claim:", feeVaultAfterClaim / LAMPORTS_PER_SOL, "SOL");

  // ============================================
  // TEST 6: Close Winning Bet Account
  // ============================================
  console.log("\n" + "=".repeat(60));
  console.log("TEST 6: Close Winning Bet Account (reclaim rent)");
  console.log("=".repeat(60));

  try {
    const [betPDA1] = getBetPDA(gamePDA, betIndex1);

    const closeBetData = Buffer.alloc(12);
    DISCRIMINATORS.closeBet.copy(closeBetData, 0);
    closeBetData.writeUInt32LE(betIndex1, 8);

    const closeBetIx = new TransactionInstruction({
      programId: PROGRAM_ID,
      keys: [
        { pubkey: authority.publicKey, isSigner: true, isWritable: true },
        { pubkey: gamePDA, isSigner: false, isWritable: false },
        { pubkey: betPDA1, isSigner: false, isWritable: true },
      ],
      data: closeBetData,
    });

    const tx6 = new Transaction().add(closeBetIx);
    tx6.feePayer = authority.publicKey;
    tx6.recentBlockhash = (await connection.getLatestBlockhash()).blockhash;
    tx6.sign(authority);

    const sig6 = await connection.sendRawTransaction(tx6.serialize());
    await connection.confirmTransaction(sig6, "confirmed");

    console.log("✅ Winning bet account closed!");
    console.log("   Transaction:", sig6);
  } catch (error: any) {
    console.log("❌ Close bet failed:", error.message);
    if (error.logs) {
      console.log("   Logs:", error.logs);
    }
  }

  // ============================================
  // TEST 7: Close Losing Bet Account
  // ============================================
  console.log("\n" + "=".repeat(60));
  console.log("TEST 7: Close Losing Bet Account (reclaim rent)");
  console.log("=".repeat(60));

  try {
    const [betPDA2] = getBetPDA(gamePDA, betIndex2);

    const closeBetData = Buffer.alloc(12);
    DISCRIMINATORS.closeBet.copy(closeBetData, 0);
    closeBetData.writeUInt32LE(betIndex2, 8);

    const closeBetIx = new TransactionInstruction({
      programId: PROGRAM_ID,
      keys: [
        { pubkey: authority.publicKey, isSigner: true, isWritable: true },
        { pubkey: gamePDA, isSigner: false, isWritable: false },
        { pubkey: betPDA2, isSigner: false, isWritable: true },
      ],
      data: closeBetData,
    });

    const tx7 = new Transaction().add(closeBetIx);
    tx7.feePayer = authority.publicKey;
    tx7.recentBlockhash = (await connection.getLatestBlockhash()).blockhash;
    tx7.sign(authority);

    const sig7 = await connection.sendRawTransaction(tx7.serialize());
    await connection.confirmTransaction(sig7, "confirmed");

    console.log("✅ Losing bet account closed!");
    console.log("   Transaction:", sig7);
  } catch (error: any) {
    console.log("❌ Close bet failed:", error.message);
    if (error.logs) {
      console.log("   Logs:", error.logs);
    }
  }

  // ============================================
  // Summary
  // ============================================
  console.log("\n" + "=".repeat(60));
  console.log("TEST COMPLETE");
  console.log("=".repeat(60));

  const finalBalance = await connection.getBalance(authority.publicKey);
  const finalFeeVault = await connection.getBalance(feeVaultFundsPDA);
  console.log("Starting Balance:", balance / LAMPORTS_PER_SOL, "SOL");
  console.log("Final Balance:", finalBalance / LAMPORTS_PER_SOL, "SOL");
  console.log("Net Change:", (finalBalance - balance) / LAMPORTS_PER_SOL, "SOL");
  console.log("Fee Vault Balance:", finalFeeVault / LAMPORTS_PER_SOL, "SOL");
  console.log("\n📊 Expected: Won 0.1 SOL (loser's bet) minus 2.5% fee = +0.0975 SOL minus tx fees");
}

main().catch(console.error);