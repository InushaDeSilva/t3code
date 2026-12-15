import * as Schema from "effect/Schema";
import { useLocalStorage } from "./useLocalStorage";

export function useSpaceRail() {
  return useLocalStorage("t3code.spaceRail", false, Schema.Boolean);
}
