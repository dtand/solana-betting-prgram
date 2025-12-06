import {
  Connection,
  PublicKey,
} from "@solana/web3.js";
import { parse as uuidParse } from "uuid";

const PROGRAM_ID = new PublicKey("68NshzXWGC1X4Qa4eKzUHgqkHMXueAgo6RwsA1tu8G73");
const GAME_ID = "2340704f-e24b-4b89-9a16-3e1941829e3b"; // From the test

function uuidToBytes(uuid: string): Uint8Array {
  return Uint8Array.from(uuidParse(uuid));
}

function getGamePDA(gameId: Uint8Array): [PublicKey, number] {
  return PublicKey.findProgramAddressSync(
    [Buffer.from("game"), Buffer.from(gameId)],
    PROGRAM_ID
  );
}

async function main() {
  const connection = new Connection("https://api.devnet.solana.com", "confirmed");
  
  const gameIdBytes = uuidToBytes(GAME_ID);
  const [gamePDA] = getGamePDA(gameIdBytes);
  
  console.log("Game PDA:", gamePDA.toString());
  
  const gameAccount = await connection.getAccountInfo(gamePDA);
  if (!gameAccount) {
    console.log("Game account not found!");
    return;
  }
  
  console.log("Game account data length:", gameAccount.data.length);
  
  // Parse the game data according to state.rs Game struct:
  // discriminator: 8 bytes
  // authority: 32 bytes (Pubkey)
  // game_id: 16 bytes ([u8; 16])
  // status: 1 byte (enum)
  // player1_pool: 8 bytes (u64)
  // player2_pool: 8 bytes (u64)
  // player3_pool: 8 bytes (u64)
  // player4_pool: 8 bytes (u64)
  // player1_bet_count: 4 bytes (u32)
  // player2_bet_count: 4 bytes (u32)
  // player3_bet_count: 4 bytes (u32)
  // player4_bet_count: 4 bytes (u32)
  // player1_odds: 2 bytes (u16)
  // player2_odds: 2 bytes (u16)
  // player3_odds: 2 bytes (u16)
  // player4_odds: 2 bytes (u16)
  // winner: 1 byte (u8)
  // created_at: 8 bytes (i64)
  // locked_at: 8 bytes (i64)
  // resolved_at: 8 bytes (i64)
  // total_bets: 4 bytes (u32)
  // fee_collected: 8 bytes (u64)
  // bump: 1 byte (u8)
  // vault_bump: 1 byte (u8)
  
  const data = gameAccount.data;
  
  let offset = 8; // Skip discriminator
  
  const authority = new PublicKey(data.slice(offset, offset + 32));
  offset += 32;
  
  const gameIdFromAccount = data.slice(offset, offset + 16);
  offset += 16;
  
  const status = data[offset];
  offset += 1;
  
  const player1Pool = data.readBigUInt64LE(offset);
  offset += 8;
  
  const player2Pool = data.readBigUInt64LE(offset);
  offset += 8;
  
  const player3Pool = data.readBigUInt64LE(offset);
  offset += 8;
  
  const player4Pool = data.readBigUInt64LE(offset);
  offset += 8;
  
  const player1BetCount = data.readUInt32LE(offset);
  offset += 4;
  
  const player2BetCount = data.readUInt32LE(offset);
  offset += 4;
  
  const player3BetCount = data.readUInt32LE(offset);
  offset += 4;
  
  const player4BetCount = data.readUInt32LE(offset);
  offset += 4;
  
  // Skip odds (8 bytes total)
  offset += 8;
  
  const winner = data[offset];
  offset += 1;
  
  const createdAt = Number(data.readBigInt64LE(offset));
  offset += 8;
  
  const lockedAt = Number(data.readBigInt64LE(offset));
  offset += 8;
  
  const resolvedAt = Number(data.readBigInt64LE(offset));
  offset += 8;
  
  const totalBets = data.readUInt32LE(offset);
  offset += 4;
  
  const feeCollected = data.readBigUInt64LE(offset);
  offset += 8;
  
  const bump = data[offset];
  offset += 1;
  
  const vaultBump = data[offset];
  
  const statusNames = ["BettingOpen", "BettingLocked", "Resolved", "Cancelled"];
  
  console.log("\n=== Game State ===");
  console.log("Authority:", authority.toString());
  console.log("Status:", status, `(${statusNames[status] || "Unknown"})`);
  console.log("Player 1 Pool:", Number(player1Pool) / 1e9, "SOL");
  console.log("Player 2 Pool:", Number(player2Pool) / 1e9, "SOL");
  console.log("Player 3 Pool:", Number(player3Pool) / 1e9, "SOL");
  console.log("Player 4 Pool:", Number(player4Pool) / 1e9, "SOL");
  console.log("Player 1 Bet Count:", player1BetCount);
  console.log("Player 2 Bet Count:", player2BetCount);
  console.log("Winner:", winner);
  console.log("Total Bets:", totalBets);
  console.log("Fee Collected:", Number(feeCollected) / 1e9, "SOL");
  console.log("Created At:", new Date(createdAt * 1000).toISOString());
  console.log("Locked At:", lockedAt ? new Date(lockedAt * 1000).toISOString() : "Not locked");
  console.log("Resolved At:", resolvedAt ? new Date(resolvedAt * 1000).toISOString() : "Not resolved");
  console.log("Bump:", bump);
  console.log("Vault Bump:", vaultBump);
}

main().catch(console.error);
