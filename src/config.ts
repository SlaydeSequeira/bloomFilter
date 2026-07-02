/** Process-level configuration, sourced from env vars. */
export const config = {
  port: Number(process.env.PORT || 3000),
  /**
   * Demo default: "test", matching what the public frontend sends, so the
   * service deploys with zero env setup. Set API_KEY to rotate it, or to ""
   * to run the API fully open.
   */
  apiKey: process.env.API_KEY ?? "test",
  /** Filter geometry. 512 bits / 4 hashes renders nicely as the demo grid. */
  bloomBits: Number(process.env.BLOOM_BITS || 512),
  bloomHashes: Number(process.env.BLOOM_HASHES || 4),
  /** Random usernames added at boot (0 = start empty). */
  seedOnBoot: Number(process.env.SEED_ON_BOOT || 0),
};
