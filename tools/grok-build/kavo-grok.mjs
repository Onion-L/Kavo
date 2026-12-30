#!/usr/bin/env node
import { createInterface } from "node:readline";
import { connect, protocolOutput } from "./bridge.mjs";

const login = process.argv[2] === "login";
const emit = login ? undefined : protocolOutput(process.stdout, process.stderr);
const { Agent, Cursor } = await import("@cursor/sdk");

if (login) {
  try {
    await Cursor.auth.login({ apiKeyName: "Kavo Grok Build" });
    console.log("Grok Build 登录成功");
  } catch {
    console.error("Grok Build 登录失败，请检查浏览器授权和网络。");
    process.exitCode = 1;
  }
} else {
  const input = createInterface({ input: process.stdin, crlfDelay: Infinity });
  const peer = connect({ Agent, Cursor }, process.argv.slice(2), emit);
  input.on("line", (line) => peer.handle(JSON.parse(line)));
  input.on("close", () => void peer.close());
}
