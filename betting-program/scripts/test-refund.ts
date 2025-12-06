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
import { parse as uuidParse } from "uuid";

// Your deployed program ID
const PROGRAM_ID = new PublicKey("68NshzXWGC1X4Qa4eKzUHgqkHMXueAgo6RwsA1tu8G73");

// The game ID from the last test (d37708e8-d773-4716-9db5-4b955225e7cc)
const GAME_ID = "d37708e8-d773-4716-9db5-4b955225e7cc";
const BET_INDEX = 0;

const DISCRIMINATORS = {
  claimRefund: Buffer.from([15, 16, 30, 161, 255, 228, 97, 60]),
  closeBet: Buffer.from([185, 206, 13, 184, 176, 108, 140, 107]),
};

function uuidToBytes(uuid: string): Uint8Array {
  return Uint8Array.from(uuidParse(uuid));
}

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

function getBetPDA(gamePDA: PublicKey, betIndex: number): [PublicKey, number] {
  const betIndexBuffer = Buffer.alloc(4);
  betIndexBuffer.writeUInt32LE(betIndex);
  return PublicKey.findProgramAddressSync(
    [Buffer.from("bet"), gamePDA.toBuffer(), betIndexBuffer],
    PROGRAM_ID
  );
}

async function main() {
  const RPC_URL = "https://api.devnet.solana.com";
  const WALLET_PATH = path.join(os.homedir(), ".config", "solana", "id.json");

  const authority = Keypair.fromSecretKey(
    Uint8Array.from(JSON.parse(fs.readFileSync(WALLET_PATH, "utf-8")))
  );

  const connection = new Connection(RPC_URL, "confirmed");

  console.log("=".repeat(60));
  console.log("CLAIM REFUND TEST");
  console.log("=".repeat(60));
  console.log("Program ID:", PROGRAM_ID.toString());
  console.log("Authority:", authority.publicKey.toString());
  console.log("Game ID:", GAME_ID);
  console.log("Bet Index:", BET_INDEX);

  const startBalance = await connection.getBalance(authority.publicKey);
  console.log("Starting Balance:", startBalance / LAMPORTS_PER_SOL, "SOL");

  // Derive PDAs
  const gameIdBytes = uuidToBytes(GAME_ID);
  const [gamePDA] = getGamePDA(gameIdBytes);
  const [vaultPDA] = getVaultPDA(gamePDA);
  const [betPDA] = getBetPDA(gamePDA, BET_INDEX);

  console.log("\nGame PDA:", gamePDA.toString());
  console.log("Vault PDA:", vaultPDA.toString());
  console.log("Bet PDA:", betPDA.toString());

  // Check if bet account exists
  const betAccount = await connection.getAccountInfo(betPDA);
  if (!betAccount) {
    console.log("\n❌ Bet account not found - may have already been closed");
    return;
  }
  console.log("Bet account exists:", betAccount.data.length, "bytes");

  // Check vault balance
  const vaultBalance = await connection.getBalance(vaultPDA);
  console.log("Vault balance:", vaultBalance / LAMPORTS_PER_SOL, "SOL");

  // ============================================
  // Claim Refund
  // ============================================
  console.log("\n" + "=".repeat(60));
  console.log("Claiming Refund...");
  console.log("=".repeat(60));

  try {
    // Build claim_refund instruction data
    // discriminator (8) + bet_index (4) = 12 bytes
    const claimRefundData = Buffer.alloc(12);
    DISCRIMINATORS.claimRefund.copy(claimRefundData, 0);
    claimRefundData.writeUInt32LE(BET_INDEX, 8);

    const claimRefundIx = new TransactionInstruction({
      programId: PROGRAM_ID,
      keys: [
        { pubkey: authority.publicKey, isSigner: true, isWritable: true },  // bettor
        { pubkey: gamePDA, isSigner: false, isWritable: false },             // game
        { pubkey: betPDA, isSigner: false, isWritable: true },               // bet
        { pubkey: vaultPDA, isSigner: false, isWritable: true },             // vault
        { pubkey: SystemProgram.programId, isSigner: false, isWritable: false }, // system_program
      ],
      data: claimRefundData,
    });

    const tx = new Transaction().add(claimRefundIx);
    tx.feePayer = authority.publicKey;
    tx.recentBlockhash = (await connection.getLatestBlockhash()).blockhash;
    tx.sign(authority);

    const sig = await connection.sendRawTransaction(tx.serialize());
    await connection.confirmTransaction(sig, "confirmed");

    console.log("✅ Refund claimed successfully!");
    console.log("   Transaction:", sig);
    console.log("   Explorer: https://explorer.solana.com/tx/" + sig + "?cluster=devnet");
  } catch (error: any) {
    console.log("❌ Claim refund failed:", error.message);
    if (error.logs) {
      console.log("   Logs:", error.logs);
    }
  }

  // ============================================
  // Close Bet Account (reclaim rent)
  // ============================================
  console.log("\n" + "=".repeat(60));
  console.log("Closing Bet Account...");
  console.log("=".repeat(60));

  try {
    // Build close_bet instruction data
    // discriminator (8) + bet_index (4) = 12 bytes
    const closeBetData = Buffer.alloc(12);
    DISCRIMINATORS.closeBet.copy(closeBetData, 0);
    closeBetData.writeUInt32LE(BET_INDEX, 8);

    const closeBetIx = new TransactionInstruction({
      programId: PROGRAM_ID,
      keys: [
        { pubkey: authority.publicKey, isSigner: true, isWritable: true },  // bettor
        { pubkey: gamePDA, isSigner: false, isWritable: false },             // game
        { pubkey: betPDA, isSigner: false, isWritable: true },               // bet
      ],
      data: closeBetData,
    });

    const tx2 = new Transaction().add(closeBetIx);
    tx2.feePayer = authority.publicKey;
    tx2.recentBlockhash = (await connection.getLatestBlockhash()).blockhash;
    tx2.sign(authority);

    const sig2 = await connection.sendRawTransaction(tx2.serialize());
    await connection.confirmTransaction(sig2, "confirmed");

    console.log("✅ Bet account closed successfully!");
    console.log("   Transaction:", sig2);
    console.log("   Explorer: https://explorer.solana.com/tx/" + sig2 + "?cluster=devnet");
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
  console.log("REFUND COMPLETE");
  console.log("=".repeat(60));

  const finalBalance = await connection.getBalance(authority.publicKey);
  console.log("Final Balance:", finalBalance / LAMPORTS_PER_SOL, "SOL");
  console.log("SOL Recovered:", (finalBalance - startBalance) / LAMPORTS_PER_SOL, "SOL");
}

main().catch(console.error);
