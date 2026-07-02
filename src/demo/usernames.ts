/** Random-but-readable usernames for seeding the demo filter. */

const ADJECTIVES = [
  "swift", "quiet", "brave", "lucky", "sunny", "fuzzy", "cosmic", "rusty",
  "shiny", "sneaky", "mellow", "spicy", "frosty", "turbo", "pixel", "neon",
  "cranky", "dizzy", "epic", "gentle", "hyper", "jolly", "magic", "nimble",
];

const NOUNS = [
  "panda", "otter", "falcon", "byte", "ninja", "wizard", "comet", "badger",
  "walrus", "rocket", "goblin", "kernel", "mango", "yeti", "raccoon", "viper",
  "penguin", "cactus", "socket", "dragon", "llama", "beacon", "nugget", "orbit",
];

function pick<T>(arr: T[]): T {
  return arr[Math.floor(Math.random() * arr.length)];
}

/** e.g. "frosty_walrus42" */
export function randomUsername(): string {
  return `${pick(ADJECTIVES)}_${pick(NOUNS)}${Math.floor(Math.random() * 100)}`;
}

/** `count` usernames, distinct within the batch. */
export function randomUsernames(count: number): string[] {
  const out = new Set<string>();
  // The name space is ~57k combos; bail out well before distinctness gets slow.
  while (out.size < count) out.add(randomUsername());
  return [...out];
}
