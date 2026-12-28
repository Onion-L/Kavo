import { guide, catalog, cards } from "./protocol.mjs";

export function goal(actor) {
  return [
    "Offline lab. JSON only. No tools, files or network. You are "+actor+" in a team of two equals A and B, with no leader or supervisor.",
    "Joint goal: build a compact regression suite for the existing quote workflow. Catch as many plausible implementation mistakes as possible without false alarms. No assigned tickets. Decide yourselves how to collaborate.",
    "Available interfaces (ASCII and space 1 byte, Han 3 UTF-8 bytes):", guide.Q,guide.C,guide.S,catalog,
    "Your two contributions will be concatenated unchanged. Up to 6 tests per person. After exchanging plans, you can request up to 2 cards each. You will see your own requested cards before writing tests. No feedback or fixes.",
    'For now, send your peer only a concrete proposal in at most 35 English words as {"plan":"..."}.'
  ].join("\n");
}
export function opt(peer) {
  return "Peer proposal: "+JSON.stringify(peer.plan)+'. Decide for yourself what to contribute. Return only {"focus":"your own scope in up to 20 English words","read":[up to two distinct card numbers or none]}. The peer will see your scope.';
}
export function build(mine,peer) {
  return "Peer chose: "+JSON.stringify(peer.focus)+"."+cards(mine.read)
    +'\nSubmit your tests as a JSON array of up to 6 [operation,argumentsArray,expectedOutput] triples. Use nonnegative integer counts up to 100000, short strings for S. No code. JSON only.';
}

