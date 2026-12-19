import { Platform } from "react-native";

export function sessionKey() {
  if (Platform.OS !== "web") throw Error("Use Paseo Desktop");
  return globalThis.crypto.getRandomValues(new Uint8Array(16));
}
