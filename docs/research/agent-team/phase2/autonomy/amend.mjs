// Post-hoc opportunity after the two peers independently dropped a proposed scope.
// No test outcomes, gap labels, or hints are sent. The 6-test, 2-card caps still apply.
import { cards } from "./protocol.mjs";

export function reconsider(peer) {
  return "Optional second edition. Here are the peer's submitted tests: "+JSON.stringify(peer.tests)
    +'. Neither peer receives results. With the same total caps (6 tests and 2 distinct cards per person, counting cards already read), you may keep your own contribution or replace tests. Both decide independently. Return only {"read":[additional card numbers or empty],"intent":"up to 20 words for your peer"}.';
}

export function amend(mine,peer) {
  return "Peer intent: "+JSON.stringify(peer.intent)+"."+cards(mine.read)
    +'\nReturn your own complete second edition as an array of up to 6 tests, same format as before, or [] to keep your original. No other messages.';
}

