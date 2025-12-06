import { Connection, Keypair, PublicKey, SystemProgram, Transaction, TransactionInstruction } from "@solana/web3.js";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";

// Your deployed program ID - update this after deployment
const PROGRAM_ID = new PublicKey("68NshzXWGC1X4Qa4eKzUHgqkHMXueAgo6RwsA1tu8G73");

// Instruction discriminator for initialize_fee_vault
// This is the first 8 bytes of sha256("global:initialize_fee_vault")
const INIT_FEE_VAULT_DISCRIMINATOR = Buffer.from([0xb9, 0x8c, 0xe4, 0xea, 0x4f, 0xcb, 0xfc, 0x32]);

async function main() {
  // Configuration
  const RPC_URL = "https://api.devnet.solana.com";
  const WALLET_PATH = path.join(os.homedir(), ".config", "solana", "id.json");

  // Load wallet keypair
  const walletKeypair = Keypair.fromSecretKey(
    Uint8Array.from(JSON.parse(fs.readFileSync(WALLET_PATH, "utf-8")))
  );

  console.log("Program ID:", PROGRAM_ID.toString());
  console.log("Authority:", walletKeypair.publicKey.toString());

  // Create connection
  const connection = new Connection(RPC_URL, "confirmed");

  // Check balance
  const balance = await connection.getBalance(walletKeypair.publicKey);
  console.log("Wallet balance:", balance / 1e9, "SOL");

  // Derive fee vault PDA
  const [feeVaultPda, bump] = PublicKey.findProgramAddressSync(
    [Buffer.from("fee_vault")],
    PROGRAM_ID
  );

  console.log("Fee Vault PDA:", feeVaultPda.toString());
  console.log("Fee Vault Bump:", bump);

  // Check if already initialized
  const accountInfo = await connection.getAccountInfo(feeVaultPda);
  if (accountInfo !== null) {
    console.log("✅ Fee vault already initialized!");
    console.log("   Account size:", accountInfo.data.length, "bytes");
    return;
  }

  console.log("Initializing fee vault...");

  // Build the instruction
  const ix = new TransactionInstruction({
    programId: PROGRAM_ID,
    keys: [
      { pubkey: walletKeypair.publicKey, isSigner: true, isWritable: true },  // authority
      { pubkey: feeVaultPda, isSigner: false, isWritable: true },              // fee_vault
      { pubkey: SystemProgram.programId, isSigner: false, isWritable: false }, // system_program
    ],
    data: INIT_FEE_VAULT_DISCRIMINATOR,
  });

  // Build and send transaction
  const tx = new Transaction().add(ix);
  tx.feePayer = walletKeypair.publicKey;
  tx.recentBlockhash = (await connection.getLatestBlockhash()).blockhash;
  tx.sign(walletKeypair);

  const sig = await connection.sendRawTransaction(tx.serialize());
  await connection.confirmTransaction(sig, "confirmed");

  console.log("✅ Fee vault initialized!");
  console.log("   Transaction:", sig);
  console.log("   View on explorer: https://explorer.solana.com/tx/" + sig + "?cluster=devnet");
}

main().catch(console.error);